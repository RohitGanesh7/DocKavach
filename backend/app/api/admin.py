"""What the administrator sees: who has an account, who signed in, and which tools get used."""
import csv
import io
import time

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel

from ..core import db
from ..core.security import admin

router = APIRouter(prefix="/api/admin")
DAY = 86400
TZ = 19800  # days are counted in Indian time


class State(BaseModel):
    disabled: bool


@router.get("/overview")
def overview(_: dict = Depends(admin)):
    now = time.time()
    today = (now + TZ) // DAY * DAY - TZ
    first = today - 13 * DAY
    with db.connect() as con:
        one = lambda sql, *a: con.execute(sql, a).fetchone()[0]
        days = [{"at": first + i * DAY,
                 "logins": one("SELECT COUNT(*) FROM events WHERE kind IN ('login','signup') AND at >= ? AND at < ?", first + i * DAY, first + (i + 1) * DAY),
                 "failed": one("SELECT COUNT(*) FROM events WHERE kind = 'failed' AND at >= ? AND at < ?", first + i * DAY, first + (i + 1) * DAY)}
                for i in range(14)]
        users = [dict(r) for r in con.execute(
            "SELECT u.id, u.name, u.email, u.role, u.disabled, u.created, "
            "(SELECT MAX(at) FROM events e WHERE e.user_id = u.id AND e.kind IN ('login','signup')) AS last_login, "
            "(SELECT MAX(seen) FROM sessions s WHERE s.user_id = u.id) AS seen, "
            "(SELECT COUNT(*) FROM uses t WHERE t.user_id = u.id) AS tasks "
            "FROM users u ORDER BY u.created DESC LIMIT 500")]
        events = [dict(r) for r in con.execute(
            "SELECT e.id, e.kind, e.email, u.name, e.ip, e.agent, e.at FROM events e LEFT JOIN users u ON u.id = e.user_id "
            "ORDER BY e.at DESC LIMIT 300")]
        tools = [dict(r) for r in con.execute(
            "SELECT tool, COUNT(*) AS n FROM uses WHERE at > ? GROUP BY tool ORDER BY n DESC LIMIT 8", (now - 30 * DAY,))]
        ratings = [dict(r) for r in con.execute(
            "SELECT tool, ROUND(AVG(stars), 2) AS avg, COUNT(*) AS n FROM ratings GROUP BY tool ORDER BY avg DESC, n DESC LIMIT 8")]
        totals = {"users": one("SELECT COUNT(*) FROM users"),
                  "online": one("SELECT COUNT(DISTINCT user_id) FROM sessions WHERE seen > ?", now - 15 * 60),
                  "logins": days[-1]["logins"], "failed": days[-1]["failed"],
                  "tasks": one("SELECT COUNT(*) FROM uses WHERE at > ?", now - 30 * DAY)}
    return {"totals": totals, "days": days, "users": users, "events": events, "tools": tools, "ratings": ratings}


@router.post("/users/{user_id}", status_code=204)
def state(user_id: int, body: State, me: dict = Depends(admin)):
    if user_id == me["id"]:
        raise HTTPException(409, "You can't block your own account.")
    with db.connect() as con:
        if not con.execute("UPDATE users SET disabled = ? WHERE id = ?", (body.disabled, user_id)).rowcount:
            raise HTTPException(404, "No such account.")
        if body.disabled:
            con.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))


def safe(value) -> str:
    text = str(value)
    return "'" + text if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text  # not a spreadsheet formula


@router.get("/signins.csv")
def export(_: dict = Depends(admin)):
    out = io.StringIO()
    write = csv.writer(out)
    write.writerow(["time (UTC)", "what", "name", "email", "address", "browser"])
    with db.connect() as con:
        for r in con.execute("SELECT e.at, e.kind, u.name, e.email, e.ip, e.agent FROM events e "
                             "LEFT JOIN users u ON u.id = e.user_id ORDER BY e.at DESC LIMIT 10000"):
            write.writerow([time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime(r["at"])),
                            *(safe(r[k] or "") for k in ("kind", "name", "email", "ip", "agent"))])
    return Response(out.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": "attachment; filename=sign-ins.csv"})
