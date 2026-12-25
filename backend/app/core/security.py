"""Password hashing, sessions and the checks that guard a request."""
import hashlib
import hmac
import secrets
import time

from fastapi import HTTPException, Request, Response

from . import config, db

COOKIE = "dockavach_session"
_N, _R, _P = 2**15, 8, 1


def _scrypt(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=_N, r=_R, p=_P, maxmem=64 * 1024 * 1024)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f"{salt.hex()}:{_scrypt(password, salt).hex()}"


def bootstrap_admin() -> None:
    """Create or promote an admin from ADMIN_EMAIL / ADMIN_PASSWORD env vars if set."""
    import os
    email = os.getenv("ADMIN_EMAIL", "").strip().lower()
    password = os.getenv("ADMIN_PASSWORD", "")
    if not email or "@" not in email or len(password) < 8:
        return
    with db.connect() as con:
        con.execute(
            "INSERT INTO users (email, name, password, role, created) VALUES (?,?,?,'admin',?) "
            "ON CONFLICT(email) DO UPDATE SET password = excluded.password, role = 'admin', disabled = 0",
            (email, email.split("@")[0], hash_password(password), time.time()),
        )


def check_password(password: str, stored: str) -> bool:
    salt, key = stored.split(":")
    return hmac.compare_digest(_scrypt(password, bytes.fromhex(salt)), bytes.fromhex(key))


# Checked when the email is unknown, so the reply takes as long as for a real account.
DUMMY = hash_password(secrets.token_hex(16))


def client(request: Request) -> tuple[str, str]:
    """Address and browser. X-Real-IP is set by nginx, the only way in to the API in production."""
    ip = request.headers.get("x-real-ip") or (request.client.host if request.client else "")
    return ip[:60], request.headers.get("user-agent", "")[:200]


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()  # a stolen database holds no usable cookies


def start_session(response: Response, request: Request, user_id: int) -> None:
    token, now = secrets.token_urlsafe(32), time.time()
    with db.connect() as con:
        con.execute("INSERT INTO sessions VALUES (?,?,?,?,?,?)", (_digest(token), user_id, now, now, *client(request)))
    response.set_cookie(COOKIE, token, max_age=config.SESSION_DAYS * 86400, httponly=True, samesite="strict",
                        secure=config.COOKIE_SECURE, path="/")


def current(request: Request) -> dict | None:
    token = request.cookies.get(COOKIE)
    if not token:
        return None
    now = time.time()
    with db.connect() as con:
        row = con.execute(
            "SELECT u.id, u.email, u.name, u.role, u.created, s.token AS session FROM sessions s JOIN users u ON u.id = s.user_id "
            "WHERE s.token = ? AND s.created > ? AND u.disabled = 0",
            (_digest(token), now - config.SESSION_DAYS * 86400)).fetchone()
        if row:
            con.execute("UPDATE sessions SET seen = ? WHERE token = ? AND seen < ?", (now, row["session"], now - 60))
    return dict(row) if row else None


def signed_in(request: Request) -> dict:
    user = current(request)
    if not user:
        raise HTTPException(401, "Sign in to continue.")
    return user


def admin(request: Request) -> dict:
    user = signed_in(request)
    if user["role"] != "admin":
        raise HTTPException(403, "Only an administrator can see this.")
    return user
