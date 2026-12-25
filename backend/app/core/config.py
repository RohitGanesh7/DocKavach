"""Settings, all overridable with environment variables."""
import os
import tempfile
from pathlib import Path

JOB_ROOT = Path(os.getenv("JOB_ROOT", os.path.join(tempfile.gettempdir(), "dockavach-jobs")))  # a RAM disk in docker-compose.yml
MAX_MB = int(os.getenv("MAX_MB", "50"))
MAX_ACTIVE_JOBS = int(os.getenv("MAX_ACTIVE_JOBS", "10"))   # stored at once, any state
WORKERS = int(os.getenv("WORKERS", "2"))                    # running at once
JOB_TTL_SECONDS = int(os.getenv("JOB_TTL_SECONDS", "900"))
JOB_TIMEOUT_SECONDS = int(os.getenv("JOB_TIMEOUT_SECONDS", "300"))
MAX_PAGES = int(os.getenv("MAX_PAGES", "200"))
AI = bool(os.getenv("LLM_URL"))  # AI tools are on only when a model is configured

# Accounts
DB_PATH = Path(os.getenv("DB_PATH", str(Path(__file__).resolve().parents[2] / "data" / "dockavach.db")))
ALLOW_SIGNUP = os.getenv("ALLOW_SIGNUP", "1") == "1"
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "0") == "1"   # set to 1 once the site is on HTTPS
SESSION_DAYS = int(os.getenv("SESSION_DAYS", "7"))
LOG_DAYS = int(os.getenv("LOG_DAYS", "180"))             # sign-in log and tool counts are deleted after this
