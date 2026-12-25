"""Runs one job in its own process: python -m app.worker <tool> <in> <out> <option>

The parent process sets a time limit, and this one caps its own CPU and memory,
so a hostile or broken file can't take the API down with it.
"""
import io
import json
import os
import resource
import subprocess
import sys
from pathlib import Path

from ..core import config
from ..core.checks import UserError
from . import ai, convert

GB = 1024 ** 3
MAX_RENDER_PIXELS = 25_000_000


def open_pdf(path: Path):
    import pikepdf
    try:
        pdf = pikepdf.open(path)
    except pikepdf.PasswordError:
        raise UserError("This PDF has a password. Unlock it first, then try again.")
    except pikepdf.PdfError:
        raise UserError("This PDF is damaged and couldn't be opened.")
    if len(pdf.pages) > config.MAX_PAGES:
        raise UserError(f"This PDF has {len(pdf.pages)} pages. The limit is {config.MAX_PAGES}.")
    return pdf


def ocr(src: Path, out: Path, lang: str) -> dict:
    """Add an invisible text layer. The original page content isn't altered."""
    import pikepdf
    import pypdfium2 as pdfium

    pdf = open_pdf(src)
    doc = pdfium.PdfDocument(src)
    done = 0
    for i, page in enumerate(doc):
        if len(page.get_textpage().get_text_bounded().strip()) > 20:
            continue  # already searchable
        w, h = page.get_size()
        scale = min(300 / 72, (MAX_RENDER_PIXELS / max(w * h, 1)) ** 0.5)
        png = src.parent / "page.png"
        page.render(scale=scale, grayscale=True).to_pil().save(png, dpi=(scale * 72, scale * 72))
        subprocess.run(
            ["tesseract", str(png), str(src.parent / "text"), "-l", lang, "-c", "textonly_pdf=1", "pdf"],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        with pikepdf.open(src.parent / "text.pdf") as layer:
            pdf.pages[i].add_overlay(layer.pages[0])
        done += 1
    if not done:
        raise UserError("Every page in this PDF already has selectable text, so there is nothing to recognise.")
    pdf.save(out)
    return {"note": f"Text added to {done} of {len(pdf.pages)} pages."}


def compress(src: Path, out: Path, level: str) -> dict:
    """Downsample and re-encode large photos and scans. Text and vectors stay sharp."""
    import pikepdf
    from PIL import Image

    longest, quality = {"light": (2400, 82), "balanced": (1700, 72), "small": (1200, 55)}[level]
    Image.MAX_IMAGE_PIXELS = 100_000_000
    pdf = open_pdf(src)
    changed = 0
    for obj in pdf.objects:
        if not isinstance(obj, pikepdf.Stream) or obj.get("/Subtype") != "/Image":
            continue
        # Masks and 1-bit scans are already compact, and JPEG would damage them.
        if obj.get("/ImageMask") or obj.get("/Mask") is not None or obj.get("/Decode") is not None:
            continue
        if obj.get("/BitsPerComponent") != 8 or int(obj.Width) * int(obj.Height) < 40_000:
            continue
        try:
            img = pikepdf.PdfImage(obj).as_pil_image()
        except Exception:
            continue  # an unusual encoding: leave this image as it is
        if img.mode == "P":
            img = img.convert("RGB")
        if img.mode not in ("RGB", "L"):
            continue
        img.thumbnail((longest, longest), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=quality, optimize=True)
        if buf.tell() >= len(obj.read_raw_bytes()):
            continue
        obj.write(buf.getvalue(), filter=pikepdf.Name.DCTDecode)
        obj.Width, obj.Height = img.size
        obj.ColorSpace = pikepdf.Name.DeviceRGB if img.mode == "RGB" else pikepdf.Name.DeviceGray
        changed += 1
    pdf.remove_unreferenced_resources()
    pdf.save(out, compress_streams=True, object_stream_mode=pikepdf.ObjectStreamMode.generate)
    if out.stat().st_size >= src.stat().st_size:
        raise UserError("This PDF is already as small as it can get at this setting.")
    return {"note": f"{changed} image{'' if changed == 1 else 's'} reduced."}


# PDF/A-2b through LibreOffice's own export filters.
PDFA = {(("pdfa"), ext): f'pdf:{name}:{{"SelectPdfVersion":{{"type":"long","value":"2"}}}}'
        for name, exts in {"writer_pdf_Export": ("docx", "odt"), "calc_pdf_Export": ("xlsx", "ods"),
                           "impress_pdf_Export": ("pptx", "odp")}.items() for ext in exts}


def office(src: Path, out: Path, option: str) -> dict:
    home = src.parent
    subprocess.run(
        ["soffice", f"-env:UserInstallation=file://{home}/profile", "--headless", "--norestore",
         "--convert-to", PDFA.get((option, src.suffix[1:]), "pdf"), "--outdir", str(home / "converted"), str(src)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    made = home / "converted" / (src.stem + ".pdf")
    if not made.exists():
        raise UserError("This document couldn't be converted. If it has a password, remove it first.")
    made.replace(out)
    return {}


TOOLS = {"ocr": ocr, "compress": compress, "office": office,
         "to-word": convert.to_word, "to-excel": convert.to_excel, "to-slides": convert.to_slides, "html": convert.html,
         "ai-chat": ai.chat, "ai-explain": ai.explain, "ai-summary": ai.summary, "ai-translate": ai.translate, "ai-extract": ai.extract}

if __name__ == "__main__":
    sys.modules["app.services.worker"] = sys.modules[__name__]
    tool, src, out = sys.argv[1:4]
    option = os.environ.get("JOB_OPTION", "")  # not in argv: a question shouldn't show in the process list
    resource.setrlimit(resource.RLIMIT_CPU, (config.JOB_TIMEOUT_SECONDS,) * 2)
    resource.setrlimit(resource.RLIMIT_FSIZE, (GB // 2,) * 2)
    resource.setrlimit(resource.RLIMIT_AS, ((8 if tool == "office" else 3) * GB,) * 2)
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))  # a crash dump would contain the document
    try:
        print(json.dumps({"ok": True, **TOOLS[tool](Path(src), Path(out), option)}))
    except UserError as e:
        print(json.dumps({"ok": False, "error": str(e)}))
    except Exception as e:  # report the type only: messages can quote the document
        print(json.dumps({"ok": False, "type": type(e).__name__}))
