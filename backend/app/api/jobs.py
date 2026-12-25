"""Upload, status, download and delete."""
import asyncio
import secrets
import subprocess
from urllib.parse import unquote

from fastapi import APIRouter, Header, HTTPException, Request
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from ..core import config
from ..core.checks import OFFICE, UserError, check_office, check_pdf
from ..services import ai
from ..services import jobs as store

router = APIRouter()
LEVELS = ("light", "balanced", "small")
TYPES = {"pdf": "application/pdf", "txt": "text/plain; charset=utf-8", "csv": "text/csv; charset=utf-8",
         "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
         "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
         "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation"}


def languages() -> list[str]:
    try:
        res = subprocess.run(["tesseract", "--list-langs"], capture_output=True, text=True, timeout=10)
    except (OSError, subprocess.TimeoutExpired):
        return []
    return [x for x in res.stdout.splitlines()[1:] if x and x != "osd"]


LANGS = languages()
PDF_ONLY = {"to-word": ("",), "to-excel": ("",), "to-slides": ("",), "ai-summary": ("short", "detailed"),
            "ai-translate": tuple(ai.LANGUAGES), "ai-explain": tuple(ai.LANGUAGES), "ai-extract": tuple(ai.FIELDS), "compress": LEVELS}

def find(job_id: str, authorization: str) -> store.Job:
    job = store.jobs.get(job_id)
    if not job or not secrets.compare_digest(authorization.encode(), f"Bearer {job.token}".encode()):
        raise HTTPException(404, "This job has expired or doesn't exist.")
    return job


@router.get("/api/health")
async def health():
    return {"ok": True, "maxMb": config.MAX_MB, "languages": LANGS, "ai": config.AI,
            "keepMinutes": max(1, config.JOB_TTL_SECONDS // 60)}


@router.post("/api/jobs/{tool}", status_code=202)
async def create(tool: str, request: Request, ext: str = "pdf", option: str = "",
                 x_option: str = Header("")):
    """The body is the raw file. Its name is deliberately never sent.

    Anything a person typed comes in the X-Option header, so it never appears in a URL."""
    option = unquote(x_option) or option
    if tool.startswith("ai-") and not config.AI:
        raise HTTPException(503, "AI tools aren't switched on for this server.")
    if tool == "ocr":
        ok = ext == "pdf" and option and len(option.split("+")) <= 3 and set(option.split("+")) <= set(LANGS)
    elif tool in PDF_ONLY:
        ok = ext == "pdf" and option in PDF_ONLY[tool]
    elif tool == "ai-chat":
        ok = ext == "pdf" and 2 <= len(option) <= 500 and option.isprintable()
    elif tool == "html":
        ok = ext in ("html", "htm") and not option
    elif tool == "office":
        ok = ext in OFFICE and option in ("", "pdfa")
    else:
        raise HTTPException(404, "Unknown tool.")
    if not ok:
        raise HTTPException(422, "That file type or option isn't supported.")
    if len(store.jobs) >= config.MAX_ACTIVE_JOBS:
        raise HTTPException(503, "The server is busy. Try again in a minute.")

    job_id = secrets.token_hex(16)
    job = store.jobs[job_id] = store.Job(tool, config.JOB_ROOT / secrets.token_hex(16))
    try:
        job.dir.mkdir(mode=0o700)
        src, size = job.dir / f"in.{ext}", 0
        with src.open("wb") as f:
            async for chunk in request.stream():
                size += len(chunk)
                if size > config.MAX_MB * 1024 * 1024:
                    raise HTTPException(413, f"This file is larger than {config.MAX_MB} MB.")
                f.write(chunk)
        if tool == "office":
            await asyncio.to_thread(check_office, src, ext)
        elif tool == "html":
            if size > 5 * 1024 * 1024:
                raise UserError("HTML files are limited to 5 MB.")
        else:
            check_pdf(src)
    except UserError as e:
        store.destroy(job_id)
        raise HTTPException(422, str(e))
    except BaseException:  # includes a client that disconnects part-way
        store.destroy(job_id)
        raise
    job.status = "queued"
    job.task = asyncio.create_task(store.run(job, src, option))
    return {"id": job_id, "token": job.token}


@router.get("/api/jobs/{job_id}")
async def status(job_id: str, authorization: str = Header("")):
    job = find(job_id, authorization)
    return {"status": job.status, "error": job.error, "note": job.note, "ext": job.ext}


@router.get("/api/jobs/{job_id}/result")
async def result(job_id: str, authorization: str = Header("")):
    job = find(job_id, authorization)
    if job.status != "done":
        raise HTTPException(409, "This file isn't ready yet.")
    return FileResponse(job.dir / "out", media_type=TYPES[job.ext], background=BackgroundTask(store.destroy, job_id))


@router.delete("/api/jobs/{job_id}", status_code=204)
async def remove(job_id: str, authorization: str = Header("")):
    find(job_id, authorization)
    store.destroy(job_id)
