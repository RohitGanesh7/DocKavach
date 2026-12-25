"""One SQLite file holds accounts, sessions, the sign-in log and tool counts. Never documents or file names."""
import contextlib
import sqlite3
import time

from . import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user', disabled INTEGER NOT NULL DEFAULT 0, created REAL NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created REAL NOT NULL, seen REAL NOT NULL, ip TEXT NOT NULL, agent TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL, kind TEXT NOT NULL, ip TEXT NOT NULL, agent TEXT NOT NULL, at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS uses (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, tool TEXT NOT NULL, at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS ratings (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, tool TEXT NOT NULL,
  stars INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 5), at REAL NOT NULL,
  PRIMARY KEY (user_id, tool));
CREATE INDEX IF NOT EXISTS events_at ON events(at);
CREATE INDEX IF NOT EXISTS events_email ON events(email, at);
CREATE INDEX IF NOT EXISTS uses_at ON uses(at);
CREATE INDEX IF NOT EXISTS ratings_tool ON ratings(tool);
"""


@contextlib.contextmanager
def connect():
    """A short-lived connection. Commits on success, rolls back on an error."""
    db = sqlite3.connect(config.DB_PATH, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    try:
        with db:
            yield db
    finally:
        db.close()


def init() -> None:
    config.DB_PATH.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with connect() as db:
        db.execute("PRAGMA journal_mode = WAL")
        db.executescript(SCHEMA)
        old = time.time() - config.LOG_DAYS * 86400
        db.execute("DELETE FROM events WHERE at < ?", (old,))
        db.execute("DELETE FROM uses WHERE at < ?", (old,))
        db.execute("DELETE FROM sessions WHERE created < ?", (time.time() - config.SESSION_DAYS * 86400,))
    config.DB_PATH.chmod(0o600)
