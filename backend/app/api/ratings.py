"""Per-tool 1-5 star ratings stored in SQLite."""
import time

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from ..core import db, security

router = APIRouter(prefix="/api/ratings")


class RatingBody(BaseModel):
    stars: int = Field(ge=1, le=5)


def _summary(con, user_id: int | None) -> dict:
    rows = con.execute(
        "SELECT tool, ROUND(AVG(stars), 2) AS avg, COUNT(*) AS count FROM ratings GROUP BY tool"
    ).fetchall()
    tools = {r["tool"]: {"avg": float(r["avg"]), "count": int(r["count"])} for r in rows}
    mine: dict[str, int] = {}
    if user_id is not None:
        my_rows = con.execute("SELECT tool, stars FROM ratings WHERE user_id = ?", (user_id,)).fetchall()
        mine = {r["tool"]: int(r["stars"]) for r in my_rows}
    return {"tools": tools, "mine": mine}


@router.get("")
def get_ratings(request: Request):
    me = security.current(request)
    with db.connect() as con:
        return _summary(con, me["id"] if me else None)


@router.post("/{tool}")
def rate_tool(tool: str, body: RatingBody, request: Request):
    me = security.current(request)
    if not me:
        raise HTTPException(401, "Sign in to rate tools.")
    clean = tool.strip()
    if not clean or len(clean) > 40:
        raise HTTPException(400, "Invalid tool name.")
    now = time.time()
    with db.connect() as con:
        con.execute(
            """
            INSERT INTO ratings (user_id, tool, stars, at) VALUES (?, ?, ?, ?)
            ON CONFLICT(user_id, tool) DO UPDATE SET stars = excluded.stars, at = excluded.at
            """,
            (me["id"], clean, body.stars, now),
        )
        row = con.execute(
            "SELECT ROUND(AVG(stars), 2) AS avg, COUNT(*) AS count FROM ratings WHERE tool = ?",
            (clean,),
        ).fetchone()
    return {"tool": clean, "avg": float(row["avg"]), "count": int(row["count"]), "stars": body.stars}
