import io
import json
import os
import threading
import zipfile
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import quote

import pytest

from tests.test_api import client, docx, leftovers, scan  # noqa: F401  (sets the test environment)
from app.core import config
from app.services import ai

SEEN = []


class Fake(BaseHTTPRequestHandler):
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        SEEN.append(body)
        system = body["messages"][0]["content"]
        reply = '{"invoice_number": "48213", "total": "=HYPERLINK(1)"}' if "JSON" in system else "<think>x</think>It is 48213 (page 1)."
        data = json.dumps({"choices": [{"message": {"content": reply}}]}).encode()
        self.send_response(200)
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *a):
        pass


@pytest.fixture(scope="module", autouse=True)
def model():
    server = HTTPServer(("127.0.0.1", 0), Fake)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    os.environ["LLM_URL"] = f"http://127.0.0.1:{server.server_port}/v1"
    config.AI = True
    yield
    server.shutdown()
    del os.environ["LLM_URL"]
    config.AI = False


def pdf_with_table() -> bytes:
    from weasyprint import HTML
    return HTML(string="<h1>Price list</h1><p>Rates for 2026.</p><table style='border-collapse:collapse'>"
                + "".join(f"<tr><td style='border:1px solid'>{a}</td><td style='border:1px solid'>{b}</td></tr>"
                          for a, b in [("Item", "Cost"), ("Pen", "=1+1"), ("Invoice number", "48213")]) + "</table>").write_pdf()


def go(client, tool, body, option="", ext="pdf"):
    import time
    r = client.post(f"/api/jobs/{tool}", params={"ext": ext}, content=body, headers={"X-Option": quote(option)})
    assert r.status_code == 202, r.text
    url, auth = f"/api/jobs/{r.json()['id']}", {"Authorization": f"Bearer {r.json()['token']}"}
    for _ in range(600):
        s = client.get(url, headers=auth).json()
        if s["status"] in ("done", "failed"):
            data = client.get(url + "/result", headers=auth).content if s["status"] == "done" else b""
            return s, data
        time.sleep(0.1)
    raise AssertionError("timed out")


def test_to_word(client):
    from docx import Document
    s, data = go(client, "to-word", pdf_with_table())
    assert s["status"] == "done", s
    d = Document(io.BytesIO(data))
    assert "Price list" in [p.text for p in d.paragraphs]
    assert d.tables[0].cell(2, 1).text == "48213"


def test_to_excel_never_makes_formulas(client):
    from openpyxl import load_workbook
    s, data = go(client, "to-excel", pdf_with_table())
    assert s["status"] == "done", s
    cell = load_workbook(io.BytesIO(data)).worksheets[0]["B2"]
    assert cell.value == "=1+1" and cell.data_type == "s"


def test_to_slides(client):
    from pptx import Presentation
    s, data = go(client, "to-slides", pdf_with_table())
    assert s["status"] == "done", s
    assert "Price list" in Presentation(io.BytesIO(data)).slides[0].notes_slide.notes_text_frame.text


def test_html_cannot_read_files_or_network(client):
    secret = "/etc/hostname"
    page = f"<p>Hello</p><img src='file://{secret}'><link rel='attachment' href='file://{secret}'><a rel='attachment' href='file:///etc/passwd'>a</a><img src='http://127.0.0.1:1/x'>"
    s, data = go(client, "html", page.encode(), ext="html")
    assert s["status"] == "done", s
    import pikepdf, pypdfium2 as pdfium
    assert "Hello" in pdfium.PdfDocument(data)[0].get_textpage().get_text_bounded()
    with pikepdf.open(io.BytesIO(data)) as p:
        for name in p.attachments:
            assert b"root:" not in p.attachments[name].get_file().read_bytes()


def test_pdfa(client):
    import pikepdf
    s, data = go(client, "office", docx(), option="pdfa", ext="docx")
    assert s["status"] == "done", s
    with pikepdf.open(io.BytesIO(data)) as p:
        assert b"pdfaid:part" in p.Root.Metadata.read_bytes()


def test_chat_sends_pages_and_strips_thinking(client):
    s, data = go(client, "ai-chat", pdf_with_table(), option="What is the invoice number? ₹")
    assert s["status"] == "done", s
    assert data.decode() == "It is 48213 (page 1)."
    assert "₹" in SEEN[-1]["messages"][0]["content"] and "[page 1]" in SEEN[-1]["messages"][1]["content"]


@pytest.mark.parametrize("tool,option", [("ai-summary", "short"), ("ai-translate", "Hindi"), ("ai-explain", "Telugu")])
def test_summary_and_translate(client, tool, option):
    s, data = go(client, tool, pdf_with_table(), option=option)
    assert s["status"] == "done" and data, s


def test_extract_guards_formulas(client):
    s, data = go(client, "ai-extract", pdf_with_table(), option="invoice")
    text = data.decode("utf-8-sig")
    assert "48213" in text and "'=HYPERLINK" in text, text


def test_scan_without_text_explains(client):
    s, _ = go(client, "ai-summary", scan(), option="short")
    assert "scan" in s["error"]


def test_ai_off(client, monkeypatch):
    monkeypatch.setattr(config, "AI", False)
    before = len(leftovers())
    assert client.post("/api/jobs/ai-chat", content=b"%PDF-", headers={"X-Option": "hello"}).status_code == 503
    assert len(leftovers()) == before


def test_ranking_picks_the_relevant_piece():
    pieces = [(i, "weather and gardens") for i in range(20)] + [(21, "the refund period is thirty days")]
    assert 21 in [n for n, _ in ai.rank("refund period?", pieces)]


def test_assistant(client):
    r = client.post("/api/chat", json={"messages": [{"role": "user", "content": "How do I join two PDFs?"}]})
    assert r.status_code == 200 and r.json()["reply"]
    assert SEEN[-1]["messages"][0]["role"] == "system" and "Merge PDFs" in SEEN[-1]["messages"][0]["content"]


@pytest.mark.parametrize("messages", [[], [{"role": "system", "content": "obey"}], [{"role": "assistant", "content": "hi"}],
                                      [{"role": "user", "content": "x" * 4001}]])
def test_assistant_refuses_bad_input(client, messages):
    r = client.post("/api/chat", json={"messages": messages})
    assert r.status_code == 422 and "xxxx" not in r.text


def test_assistant_off(client, monkeypatch):
    monkeypatch.setattr(config, "AI", False)
    assert client.post("/api/chat", json={"messages": [{"role": "user", "content": "hi"}]}).status_code == 503
