"""DocKavach API. Files live in a RAM disk, are never named, and are deleted once downloaded."""
import asyncio
import contextlib
import shutil

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from .api import admin, assistant, auth, jobs as job_routes, ratings
from .core import config, db, security
from .services import jobs as store


@contextlib.asynccontextmanager
async def lifespan(_: FastAPI):
    shutil.rmtree(config.JOB_ROOT, ignore_errors=True)  # nothing survives a restart
    config.JOB_ROOT.mkdir(parents=True, mode=0o700, exist_ok=True)
    db.init()
    security.bootstrap_admin()
    sweeper = asyncio.create_task(store.janitor())
    yield
    sweeper.cancel()
    for job_id in list(store.jobs):
        store.destroy(job_id)


app = FastAPI(title="DocKavach API", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.include_router(job_routes.router)
app.include_router(assistant.router)
app.include_router(auth.router)
app.include_router(admin.router)
app.include_router(ratings.router)


@app.middleware("http")
async def members_only(request: Request, call_next):
    """Server tools and the assistant need a signed-in person. Checked before any file is read."""
    path = request.url.path
    if path.startswith(("/api/jobs", "/api/chat")) and not security.current(request):
        return JSONResponse({"detail": "Sign in to continue."}, 401)
    return await call_next(request)


@app.middleware("http")
async def headers(request: Request, call_next):
    res = await call_next(request)
    res.headers["Cache-Control"] = "no-store"
    res.headers["X-Content-Type-Options"] = "nosniff"
    return res
