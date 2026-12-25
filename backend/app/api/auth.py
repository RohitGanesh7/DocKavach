"""Accounts: create, sign in, sign out, and what a person can see and change about their own."""
import re
import sqlite3
import time

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from ..core import config, db
from ..core.security import (COOKIE, DUMMY, check_password, client, current, hash_password, signed_in,
                             start_session)

router = APIRouter(prefix="/api")
EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
TRIES, WINDOW = 5, 15 * 60


class Login(BaseModel):
    email: str = Field(max_length=200)
    password: str = Field(max_length=200)


class Signup(Login):
    name: str = Field(max_length=80)


class Change(BaseModel):
    old: str = Field(max_length=200)
    new: str = Field(max_length=200)


class Password(BaseModel):
    password: str = Field(max_length=200)


class Use(BaseModel):
    tool: str = Field(pattern=r"^[a-z][a-z-]{1,30}$")


def public(user) -> dict:
    return {k: user[k] for k in ("id", "email", "name", "role", "created")}


def log(con, request: Request, kind: str, email: str, user_id: int | None) -> None:
    con.execute("INSERT INTO events (user_id, email, kind, ip, agent, at) VALUES (?,?,?,?,?,?)",
                (user_id, email, kind, *client(request), time.time()))


def strong(password: str) -> None:
    if len(password) < 8:
        raise HTTPException(422, "Use a password of at least 8 characters.")


@router.get("/me")
def me(request: Request):
    user = current(request)
    return {"user": public(user) if user else None, "signup": config.ALLOW_SIGNUP}


@router.post("/auth/signup")
def signup(body: Signup, request: Request, response: Response):
    if not config.ALLOW_SIGNUP:
        raise HTTPException(403, "New accounts are switched off. Ask the administrator for one.")
    email, name = body.email.strip().lower(), " ".join(body.name.split())
    if not EMAIL.match(email):
        raise HTTPException(422, "Enter a valid email address.")
    if not name or not name.isprintable():
        raise HTTPException(422, "Enter your name.")
    strong(body.password)
    hashed = hash_password(body.password)
    try:
        with db.connect() as con:
            cur = con.execute("INSERT INTO users (email, name, password, created) VALUES (?,?,?,?)",
                              (email, name, hashed, time.time()))
            user_id = cur.lastrowid
            log(con, request, "signup", email, user_id)
    except sqlite3.IntegrityError:
        raise HTTPException(409, "That email already has an account. Sign in instead.")
    start_session(response, request, user_id)
    with db.connect() as con:
        return public(con.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone())


@router.post("/auth/login")
def login(body: Login, request: Request, response: Response):
    email, ip = body.email.strip().lower(), client(request)[0]
    with db.connect() as con:
        since = time.time() - WINDOW
        failed = con.execute("SELECT COUNT(*) FROM events WHERE email = ? AND ip = ? AND kind = 'failed' AND at > ?",
                             (email, ip, since)).fetchone()[0]
        if failed >= TRIES:
            raise HTTPException(429, "Too many wrong tries. Wait 15 minutes and try again.")
        user = con.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
    ok = check_password(body.password, user["password"] if user else DUMMY) and user and not user["disabled"]
    with db.connect() as con:
        log(con, request, "login" if ok else "failed", email, user["id"] if user else None)
    if not ok:
        raise HTTPException(401, "That email and password don't match.")
    start_session(response, request, user["id"])
    return public(user)


@router.post("/auth/logout", status_code=204)
def logout(request: Request, response: Response):
    user = current(request)
    if user:
        with db.connect() as con:
            con.execute("DELETE FROM sessions WHERE token = ?", (user["session"],))
            log(con, request, "logout", user["email"], user["id"])
    response.delete_cookie(COOKIE, path="/")


@router.get("/account")
def account(user: dict = Depends(signed_in)):
    with db.connect() as con:
        history = [dict(r) for r in con.execute(
            "SELECT kind, ip, agent, at FROM events WHERE user_id = ? ORDER BY at DESC LIMIT 20", (user["id"],))]
        sessions = [{"agent": r["agent"], "ip": r["ip"], "seen": r["seen"], "here": r["token"] == user["session"]}
                    for r in con.execute("SELECT * FROM sessions WHERE user_id = ? ORDER BY seen DESC", (user["id"],))]
    return {"history": history, "sessions": sessions}


@router.post("/account/password", status_code=204)
def password(body: Change, request: Request, user: dict = Depends(signed_in)):
    strong(body.new)
    with db.connect() as con:
        stored = con.execute("SELECT password FROM users WHERE id = ?", (user["id"],)).fetchone()[0]
    if not check_password(body.old, stored):
        raise HTTPException(403, "Your current password is wrong.")
    hashed = hash_password(body.new)
    with db.connect() as con:
        con.execute("UPDATE users SET password = ? WHERE id = ?", (hashed, user["id"]))
        con.execute("DELETE FROM sessions WHERE user_id = ? AND token != ?", (user["id"], user["session"]))
        log(con, request, "password", user["email"], user["id"])


@router.post("/account/sign-out-others", status_code=204)
def others(user: dict = Depends(signed_in)):
    with db.connect() as con:
        con.execute("DELETE FROM sessions WHERE user_id = ? AND token != ?", (user["id"], user["session"]))


@router.post("/account/delete", status_code=204)
def delete(body: Password, response: Response, user: dict = Depends(signed_in)):
    with db.connect() as con:
        stored = con.execute("SELECT password FROM users WHERE id = ?", (user["id"],)).fetchone()[0]
    if not check_password(body.password, stored):
        raise HTTPException(403, "That password is wrong.")
    with db.connect() as con:
        if user["role"] == "admin" and con.execute("SELECT COUNT(*) FROM users WHERE role = 'admin' AND disabled = 0").fetchone()[0] < 2:
            raise HTTPException(409, "You're the only administrator, so this account can't be deleted.")
        con.execute("DELETE FROM events WHERE email = ?", (user["email"],))
        con.execute("DELETE FROM users WHERE id = ?", (user["id"],))  # sessions and counts go with it
    response.delete_cookie(COOKIE, path="/")


@router.post("/activity", status_code=204)
def activity(body: Use, user: dict = Depends(signed_in)):
    with db.connect() as con:
        con.execute("INSERT INTO uses VALUES (?,?,?)", (user["id"], body.tool, time.time()))
