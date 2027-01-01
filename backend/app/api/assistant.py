"""The site's chat assistant. Stateless: the browser sends the recent turns, and nothing is stored or logged."""
import asyncio
import json
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, ValidationError

from ..core import config
from ..core.checks import UserError
from ..services import ai

router = APIRouter()
slots = asyncio.Semaphore(2)

SYSTEM = """You are the assistant on DocKavach, a private document tools website. Answer any question helpfully and briefly, \
in the language the person writes in. Say so when you aren't sure. You can't see their files, browse the web or run tools.
When a tool on this site fits, name it exactly as written here.
On the person's device: Merge PDFs, Sort pages, Split PDF, Images to PDF, Scan to PDF, PDF to images, HEIC to JPG, \
Resize to a file size, Shrink images, Edit and sign, Crop and resize, Flatten PDF, Watermark, Page numbers, Add password, \
Remove password, Safe ID copy, Application kit (photo, signature and certificates within portal limits), Redact and mask (hides Aadhaar, PAN and other details), Remove hidden details, Bulk certificates, GST invoice, Delete pages, Rotate PDF, Annotate PDF, Cover and replace text, Fill PDF form, PDF to text, \
Compare PDFs, Privacy check, Share safely, Batch PDF tool.
On the server: Make scans searchable, Compress PDF, Office to PDF, HTML to PDF, PDF to Word, PDF to Excel, \
PDF to PowerPoint, Explain this letter, Chat with PDF, Summarise PDF, Translate PDF, Invoice and resume data.
Not available yet: checking digital signatures.
Never ask for passwords, one-time codes, card numbers or government ID numbers."""


class Turn(BaseModel):
    role: Literal["user", "assistant"]  # a visitor can't supply a "system" turn
    content: str = Field(min_length=1, max_length=4000)


class Chat(BaseModel):
    messages: list[Turn] = Field(min_length=1, max_length=12)


@router.post("/api/chat")
async def chat(request: Request):
    if not config.AI:
        raise HTTPException(503, "The AI assistant isn't switched on for this server.")
    raw = b""
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > 100_000:
            raise HTTPException(413, "That message is too long.")
    try:
        body = Chat.model_validate(json.loads(raw))
    except (ValueError, ValidationError):  # don't echo what was typed back in an error
        raise HTTPException(422, "That message couldn't be read. Keep it under 4000 characters.")
    if body.messages[-1].role != "user":
        raise HTTPException(422, "Send a question.")
    if slots.locked():
        raise HTTPException(503, "The assistant is busy. Try again in a moment.")
    async with slots:
        try:
            reply = await asyncio.to_thread(ai.complete, [{"role": "system", "content": SYSTEM},
                                                          *[m.model_dump() for m in body.messages]])
        except UserError as e:
            raise HTTPException(502, str(e))
    return {"reply": reply}
