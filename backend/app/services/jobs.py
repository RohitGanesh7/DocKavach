"""The job store: what is running, how long it lives, and the subprocess that does the work."""
import asyncio
import contextlib
import json
import logging
import os
import secrets
import shutil
import signal
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path

from ..core import config

log = logging.getLogger("uvicorn.error")
GENERIC = "This file couldn't be processed. It may be damaged or too complex."


@dataclass
class Job:
    tool: str
    dir: Path
    token: str = field(default_factory=lambda: secrets.token_urlsafe(32))
    created: float = field(default_factory=time.monotonic)
    status: str = "uploading"  # then queued, working, done or failed
    error: str | None = None
    note: str | None = None
    ext: str = "pdf"
    task: asyncio.Task | None = None


jobs: dict[str, Job] = {}
slots = asyncio.Semaphore(config.WORKERS)


def destroy(job_id: str) -> None:
    job = jobs.pop(job_id, None)
    if job:
        if job.task and not job.task.done():
            job.task.cancel()
        shutil.rmtree(job.dir, ignore_errors=True)


def sweep() -> None:
    now = time.monotonic()
    for job_id in [k for k, j in jobs.items() if now - j.created > config.JOB_TTL_SECONDS]:
        destroy(job_id)


async def janitor() -> None:
    while True:
        await asyncio.sleep(min(30, config.JOB_TTL_SECONDS))
        sweep()


def kill(proc: asyncio.subprocess.Process) -> None:
    with contextlib.suppress(ProcessLookupError):
        os.killpg(proc.pid, signal.SIGKILL)  # the worker and anything it started


async def run(job: Job, src: Path, option: str) -> None:
    async with slots:
        job.status = "working"
        env = {k: os.environ[k] for k in ("PATH", "LANG", "TESSDATA_PREFIX", "MAX_PAGES", "JOB_TIMEOUT_SECONDS") if k in os.environ}
        env |= {"HOME": str(job.dir), "TMPDIR": str(job.dir), "OMP_THREAD_LIMIT": "1",
                "PYTHONPATH": str(Path(__file__).parents[2]), "JOB_OPTION": option}
        if job.tool.startswith("ai-"):
            env |= {k: os.environ[k] for k in ("LLM_URL", "LLM_MODEL", "LLM_KEY") if k in os.environ}
        proc = await asyncio.create_subprocess_exec(
            sys.executable, "-m", "app.services.worker", job.tool, str(src), str(job.dir / "out"),
            cwd=job.dir, env=env, start_new_session=True,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
        )
        try:
            out, _ = await asyncio.wait_for(proc.communicate(), config.JOB_TIMEOUT_SECONDS)
            result = json.loads(out)
        except asyncio.TimeoutError:
            result = {"ok": False, "error": "This file took too long to process. Try a smaller one."}
        except ValueError:
            result = {"ok": False, "type": f"exit {proc.returncode}"}
        finally:
            kill(proc)
        src.unlink(missing_ok=True)  # the original isn't needed any more
        if result["ok"]:
            job.ext = result.get("ext", "pdf")
            job.note, job.status = result.get("note"), "done"
        else:
            if "type" in result:
                log.warning("%s job failed: %s", job.tool, result["type"])
            job.error, job.status = result.get("error", GENERIC), "failed"


