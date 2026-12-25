"""Make someone an administrator, or reset a password, from the server's command line.

    python -m app.admin you@example.com
"""
import getpass
import sys
import time

from .core import db
from .core.security import hash_password


def main() -> None:
    if len(sys.argv) != 2 or "@" not in sys.argv[1]:
        sys.exit("Usage: python -m app.admin you@example.com")
    email = sys.argv[1].strip().lower()
    db.init()
    password = getpass.getpass("New password (at least 8 characters): ")
    if len(password) < 8 or password != getpass.getpass("Type it again: "):
        sys.exit("The passwords were too short or didn't match. Nothing changed.")
    with db.connect() as con:
        con.execute("INSERT INTO users (email, name, password, role, created) VALUES (?,?,?,'admin',?) "
                    "ON CONFLICT(email) DO UPDATE SET password = excluded.password, role = 'admin', disabled = 0",
                    (email, email.split("@")[0], hash_password(password), time.time()))
        con.execute("DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = ?)", (email,))
    print(f"{email} is now an administrator.")


if __name__ == "__main__":
    main()
