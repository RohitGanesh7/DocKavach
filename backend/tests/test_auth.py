import pytest
from fastapi.testclient import TestClient

from tests.test_api import client  # noqa: F401  (sets the test environment)
from app import main
from app.core import config, db

PW = "test-only-password"


@pytest.fixture
def anon(client):  # noqa: F811  (a second browser; the app is already started)
    return TestClient(main.app)


def join(c, email, name="Asha"):
    return c.post("/api/auth/signup", json={"email": email, "password": PW, "name": name})


def test_server_tools_need_sign_in(anon):
    assert anon.post("/api/jobs/compress", content=b"x").status_code == 401
    assert anon.post("/api/chat", json={}).status_code == 401
    assert anon.get("/api/account").status_code == 401
    assert anon.get("/api/admin/overview").status_code == 401
    assert anon.get("/api/health").status_code == 200


def test_sign_up_in_out(anon):
    r = join(anon, "Asha@Example.com ")
    assert r.status_code == 200 and r.json()["email"] == "asha@example.com" and "password" not in r.json()
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie
    token = anon.cookies["dockavach_session"]
    with db.connect() as con:
        assert PW not in con.execute("SELECT password FROM users WHERE email='asha@example.com'").fetchone()[0]
        assert not con.execute("SELECT 1 FROM sessions WHERE token=?", (token,)).fetchone()  # only a hash is stored
    assert join(anon, "asha@example.com").status_code == 409
    assert anon.post("/api/auth/logout").status_code == 204
    anon.cookies.set("dockavach_session", token)
    assert anon.get("/api/me").json()["user"] is None  # the old cookie is dead
    anon.cookies.clear()
    assert anon.post("/api/auth/login", json={"email": "asha@example.com", "password": PW}).status_code == 200


def test_wrong_password_and_lockout(anon):
    join(anon, "lock@example.com")
    anon.cookies.clear()
    bad = {"email": "lock@example.com", "password": "wrong-password"}
    assert [anon.post("/api/auth/login", json=bad).status_code for _ in range(6)] == [401] * 5 + [429]
    assert anon.post("/api/auth/login", json={**bad, "password": PW}).status_code == 429


def test_admin_sees_who_signed_in_and_can_block(anon):
    other = TestClient(main.app)
    uid = join(other, "ravi@example.com", "=Ravi").json()["id"]
    assert other.get("/api/admin/overview").status_code == 403
    assert other.post("/api/activity", json={"tool": "merge"}).status_code == 204
    me = join(anon, "boss@example.com").json()
    with db.connect() as con:
        con.execute("UPDATE users SET role='admin' WHERE id=?", (me["id"],))
    data = anon.get("/api/admin/overview").json()
    ravi = next(u for u in data["users"] if u["id"] == uid)
    assert ravi["tasks"] == 1 and ravi["last_login"] and "password" not in ravi
    assert any(e["email"] == "ravi@example.com" and e["kind"] == "signup" for e in data["events"])
    assert "'=Ravi" in anon.get("/api/admin/signins.csv").text
    assert anon.post(f"/api/admin/users/{me['id']}", json={"disabled": True}).status_code == 409
    assert anon.post(f"/api/admin/users/{uid}", json={"disabled": True}).status_code == 204
    assert other.get("/api/account").status_code == 401
    assert other.post("/api/auth/login", json={"email": "ravi@example.com", "password": PW}).status_code == 401


def test_change_password_and_delete(anon):
    join(anon, "del@example.com")
    assert anon.post("/api/account/password", json={"old": "nope", "new": "another-password"}).status_code == 403
    assert anon.post("/api/account/password", json={"old": PW, "new": "another-password"}).status_code == 204
    assert anon.post("/api/account/delete", json={"password": "another-password"}).status_code == 204
    with db.connect() as con:
        assert not con.execute("SELECT 1 FROM events WHERE email='del@example.com'").fetchone()


def test_sign_up_can_be_closed(anon, monkeypatch):
    monkeypatch.setattr(config, "ALLOW_SIGNUP", False)
    assert join(anon, "late@example.com").status_code == 403
