"""PDF to Office, and HTML to PDF. Only permissively licensed libraries."""
import io
from pathlib import Path

from ..core.checks import UserError


def clean(s: str) -> str:
    """Office files are XML, which can't hold most control characters."""
    return "".join(c for c in s if c in "\t\n" or (c >= " " and not "\ud800" <= c <= "\udfff" and c not in "\ufffe\uffff"))


def pages_of(path: Path):
    """Each page as (width, height, lines, tables). Lines inside tables are left out of lines."""
    import pdfplumber

    from .worker import open_pdf

    open_pdf(path).close()  # password, damage and page limit, with friendly messages
    out = []
    with pdfplumber.open(path) as pdf:
        for page in pdf.pages:
            tables = [(t.bbox, [[clean(c or "") for c in row] for row in t.extract()]) for t in page.find_tables()]
            inside = lambda o: any(b[0] <= (o["x0"] + o["x1"]) / 2 <= b[2] and b[1] <= (o["top"] + o["bottom"]) / 2 <= b[3]
                                   for b, _ in tables)
            body = page.filter(lambda o: o.get("object_type") != "char" or not inside(o))
            lines = [{**ln, "text": clean(ln["text"])} for ln in body.extract_text_lines()]
            out.append((float(page.width), float(page.height), lines, tables))
            page.close()
    if not any(lines or tables for _, _, lines, tables in out):
        raise UserError('No text was found. If this is a scan, run "Make scans searchable" first.')
    return out


def size_of(line) -> float:
    sizes = sorted(c["size"] for c in line["chars"])
    return sizes[len(sizes) // 2]


def to_word(src: Path, out: Path, _: str) -> dict:
    from docx import Document
    from docx.enum.text import WD_BREAK
    from docx.shared import Pt

    pages = pages_of(src)
    doc = Document()
    for n, (width, _h, lines, tables) in enumerate(pages):
        if n:
            doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
        items = [(ln["top"], "line", ln) for ln in lines] + [(b[1], "table", rows) for b, rows in tables]
        para, last = None, None
        for top, kind, item in sorted(items, key=lambda i: i[0]):
            if kind == "table":
                if item and item[0]:
                    table = doc.add_table(rows=len(item), cols=max(map(len, item)), style="Table Grid")
                    for r, row in enumerate(item):
                        for c, value in enumerate(row):
                            table.cell(r, c).text = value
                para = None
                continue
            size = size_of(item)
            # Join wrapped lines: same size, close below, and the line above ran most of the way across.
            joined = (para is not None and abs(size - last[1]) < 0.6 and top - last[0]["bottom"] < size * 0.7
                      and last[0]["x1"] > width * 0.72)
            if joined:
                para.add_run(" " + item["text"]).font.size = Pt(round(size * 2) / 2)
            else:
                para = doc.add_paragraph()
                para.add_run(item["text"]).font.size = Pt(round(size * 2) / 2)
            last = (item, size)
    doc.save(out)
    return {"ext": "docx", "note": "Check the layout: fonts, columns and pictures aren't carried over."}


def to_excel(src: Path, out: Path, _: str) -> dict:
    from openpyxl import Workbook

    pages = pages_of(src)
    book = Workbook()
    book.remove(book.active)

    def fill(sheet, rows):
        for row in rows:
            sheet.append(row)
        for row in sheet.iter_rows():
            for cell in row:
                if isinstance(cell.value, str):
                    cell.data_type = "s"  # never let document text run as a formula

    count = 0
    for n, (_w, _h, _lines, tables) in enumerate(pages, 1):
        for t, (_b, rows) in enumerate(tables, 1):
            fill(book.create_sheet(f"Page {n} table {t}"), rows)
            count += 1
    if not count:
        raise UserError("No ruled tables were found. Tables without borders aren't detected yet.")
    book.save(out)
    return {"ext": "xlsx", "note": f"{count} table{'' if count == 1 else 's'} found."}


def to_slides(src: Path, out: Path, _: str) -> dict:
    """One slide per page: the page as a picture underneath, its text in the speaker notes."""
    import pypdfium2 as pdfium
    from pptx import Presentation
    from pptx.util import Emu

    from .worker import open_pdf

    open_pdf(src).close()
    doc = pdfium.PdfDocument(src)
    deck = Presentation()
    w, h = doc[0].get_size()
    deck.slide_width, deck.slide_height = Emu(int(w * 12700)), Emu(int(h * 12700))
    for page in doc:
        pw, ph = page.get_size()
        image = io.BytesIO()
        page.render(scale=min(2.0, (8_000_000 / max(pw * ph, 1)) ** 0.5)).to_pil().convert("RGB").save(image, "JPEG", quality=88)
        image.seek(0)
        k = min(deck.slide_width / pw, deck.slide_height / ph)
        slide = deck.slides.add_slide(deck.slide_layouts[6])
        slide.shapes.add_picture(image, int((deck.slide_width - pw * k) / 2), int((deck.slide_height - ph * k) / 2),
                                 int(pw * k), int(ph * k))
        text = clean(page.get_textpage().get_text_bounded().replace("\r", ""))
        if text.strip():
            slide.notes_slide.notes_text_frame.text = text
    deck.save(out)
    return {"ext": "pptx", "note": "Slides are pictures of the pages. The text is in the speaker notes."}


def html(src: Path, out: Path, _: str) -> dict:
    from weasyprint import HTML
    from weasyprint.urls import URLFetcher

    class Offline(URLFetcher):
        """Only data: links. Nothing from the network or this server's disk."""
        def fetch(self, url, headers=None):
            if not url.lower().startswith("data:"):
                raise ValueError("blocked")
            return super().fetch(url, headers)

    text = src.read_bytes()
    HTML(file_obj=io.BytesIO(text), url_fetcher=Offline(), base_url=None).write_pdf(out)
    return {"note": "Linked images and stylesheets aren't fetched. Embed them in the file."}
