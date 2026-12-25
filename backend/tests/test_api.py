import io
import os
import subprocess
import tempfile
import time
import zipfile

os.environ["JOB_ROOT"] = tempfile.mkdtemp() + "/jobs"
os.environ["MAX_MB"] = "8"
os.environ["DB_PATH"] = tempfile.mkdtemp() + "/test.db"

import pikepdf
import pypdfium2 as pdfium
import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont

from app import main
from app.core import config
from app.services import jobs as store


@pytest.fixture(scope="module")
def client():
    with TestClient(main.app) as c:
        who = {"email": "tests@example.com", "password": "test-only-password", "name": "Tests"}
        if c.post("/api/auth/signup", json=who).status_code == 409:
            assert c.post("/api/auth/login", json=who).status_code == 200
        yield c


def scan(rotate=0) -> bytes:
    img = Image.new("RGB", (1240, 1754), "white")
    ImageDraw.Draw(img).text((120, 200), "Invoice number 48213\nTotal amount due", fill="black",
                             font=ImageFont.load_default(60))
    if rotate:
        img = img.rotate(rotate, expand=True)  # stored sideways, shown upright through /Rotate
    buf = io.BytesIO()
    img.save(buf, "PDF", resolution=150)
    if not rotate:
        return buf.getvalue()
    out = io.BytesIO()
    with pikepdf.open(buf) as pdf:
        pdf.pages[0].Rotate = rotate
        pdf.save(out)
    return out.getvalue()


def docx() -> bytes:
    with tempfile.TemporaryDirectory() as d:
        open(f"{d}/a.txt", "w").write("Hello from Hyderabad")
        subprocess.run(["soffice", f"-env:UserInstallation=file://{d}/p", "--headless", "--convert-to", "docx",
                        "--outdir", d, f"{d}/a.txt"], check=True, capture_output=True)
        return open(f"{d}/a.docx", "rb").read()


def go(client, tool, body, **params):
    r = client.post(f"/api/jobs/{tool}", params=params, content=body)
    assert r.status_code == 202, r.text
    url, auth = f"/api/jobs/{r.json()['id']}", {"Authorization": f"Bearer {r.json()['token']}"}
    for _ in range(600):
        s = client.get(url, headers=auth).json()
        if s["status"] in ("done", "failed"):
            return url, auth, s
        time.sleep(0.1)
    raise AssertionError("timed out")


def text(data):
    page = pdfium.PdfDocument(data)[0]
    return page.get_textpage()


def leftovers():
    return list(config.JOB_ROOT.iterdir())


@pytest.mark.parametrize("rotate", [0, 90, 270])
def test_ocr_makes_text_searchable_in_place_and_deletes(client, rotate):
    url, auth, s = go(client, "ocr", scan(rotate), option="eng")
    assert s["status"] == "done", s
    data = client.get(url + "/result", headers=auth).content
    tp = text(data)
    assert "48213" in tp.get_text_bounded()
    # The text must sit over the printed words: near the top of the displayed page.
    doc = pdfium.PdfDocument(data)
    pw, ph = doc[0].get_size()
    l, b, r, t = tp.get_charbox(tp.get_text_bounded().index("48213"))
    x, y = (l + r) / 2, (b + t) / 2
    top = {0: y / ph, 90: 1 - x / ph, 270: x / ph}[rotate]
    assert top > 0.8, (rotate, l, b, r, t, pw, ph)
    assert client.get(url, headers=auth).status_code == 404
    assert leftovers() == []


def test_compress(client):
    img = Image.effect_noise((2600, 1800), 40).convert("RGB")
    buf = io.BytesIO()
    img.save(buf, "PDF", quality=95)
    src = buf.getvalue()
    url, auth, s = go(client, "compress", src, option="small")
    out = client.get(url + "/result", headers=auth).content
    assert len(out) < len(src) / 2
    pdfium.PdfDocument(out)[0].render()


def test_office(client):
    url, auth, s = go(client, "office", docx(), ext="docx")
    assert s["status"] == "done", s
    assert "Hyderabad" in text(client.get(url + "/result", headers=auth).content).get_text_bounded()


def test_needs_the_right_token(client):
    url, auth, _ = go(client, "compress", scan(), option="light")
    for h in ({}, {"Authorization": "Bearer wrong"}):
        assert client.get(url, headers=h).status_code == 404
        assert client.get(url + "/result", headers=h).status_code == 404
        assert client.delete(url, headers=h).status_code == 404
    assert client.delete(url, headers=auth).status_code == 204
    assert leftovers() == []


def test_locked_pdf_explains_itself(client):
    buf = io.BytesIO()
    with pikepdf.open(io.BytesIO(scan())) as p:
        p.save(buf, encryption=pikepdf.Encryption(user="x", owner="x"))
    _, _, s = go(client, "ocr", buf.getvalue(), option="eng")
    assert s["status"] == "failed" and "password" in s["error"]


def test_damaged_pdf_fails_cleanly(client):
    _, _, s = go(client, "ocr", b"%PDF-1.7\nrubbish", option="eng")
    assert s["status"] == "failed" and s["error"]


def zipped(files):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for n, d in files.items():
            z.writestr(n, d)
    return buf.getvalue()


@pytest.mark.parametrize("tool,params,body,code", [
    ("ocr", {"option": "eng"}, b"MZ not a pdf", 422),
    ("ocr", {"option": "eng;rm"}, b"%PDF-", 422),
    ("ocr", {"option": "--psm"}, b"%PDF-", 422),
    ("compress", {"option": "huge"}, b"%PDF-", 422),
    ("office", {"ext": "../x"}, b"", 422),
    ("office", {"ext": "docx"}, b"plain", 422),
    ("office", {"ext": "docx"}, zipped({"word/document.xml": "a", "word/vbaProject.bin": "b"}), 422),
    ("office", {"ext": "docx"}, zipped({"word/document.xml": b"0" * (501 * 1024 * 1024)}), 422),
    ("compress", {"option": "light"}, b"%PDF-" + b"0" * (9 * 1024 * 1024), 413),
    ("nope", {}, b"", 404),
])
def test_bad_uploads_are_refused_and_removed(client, tool, params, body, code):
    before = len(leftovers())
    assert client.post(f"/api/jobs/{tool}", params=params, content=body).status_code == code
    assert len(leftovers()) == before


def test_expired_jobs_are_swept(client):
    url, auth, _ = go(client, "compress", scan(), option="light")
    store.sweep()
    assert client.get(url, headers=auth).status_code == 200  # still fresh
    for j in store.jobs.values():
        j.created -= config.JOB_TTL_SECONDS + 1
    store.sweep()
    assert client.get(url, headers=auth).status_code == 404
    assert leftovers() == []
