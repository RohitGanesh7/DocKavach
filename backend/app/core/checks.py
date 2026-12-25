"""Check what a file really is before any parser touches it."""
import zipfile
from pathlib import Path

OFFICE = {
    "docx": "word/document.xml", "xlsx": "xl/workbook.xml", "pptx": "ppt/presentation.xml",
    "odt": "content.xml", "ods": "content.xml", "odp": "content.xml",
}
MAX_UNPACKED = 500 * 1024 * 1024
MAX_ENTRIES = 10_000


class UserError(Exception):
    """A problem whose message is safe and useful to show to the user."""


def check_pdf(path: Path) -> None:
    with path.open("rb") as f:
        if b"%PDF-" not in f.read(1024):
            raise UserError("This file isn't a PDF.")


def check_office(path: Path, ext: str) -> None:
    try:
        with zipfile.ZipFile(path) as z:
            items = z.infolist()
    except zipfile.BadZipFile:
        raise UserError(f"This file isn't a readable .{ext} document. If it has a password, remove it first.")
    names = {i.filename for i in items}
    if OFFICE[ext] not in names:
        raise UserError(f"This file isn't a .{ext} document.")
    if len(items) > MAX_ENTRIES or sum(i.file_size for i in items) > MAX_UNPACKED:
        raise UserError("This document unpacks to more data than the server allows.")
    if any(n.lower().endswith("vbaproject.bin") or n.startswith("Basic/") for n in names):
        raise UserError("This document contains macros. Save a copy without macros and try again.")
