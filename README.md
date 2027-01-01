# DocKavach

Private PDF and document tools. Before launch, check that the domain and the name "DocKavach" (kavach: shield) are free, including in the Indian trademark register. The name is set in `frontend/src/lib/brand.ts` and `frontend/index.html`.

| Where it runs | Tools |
|---|---|
| In the browser, no upload | Merge, sort pages, images to PDF, PDF to images, add password, remove password, watermark, page numbers, shrink images, split PDF, scan to PDF, HEIC to JPG, resize to a file size, edit and sign, crop and resize, flatten, bulk certificates, GST invoice, delete and rotate pages, annotate, cover and replace text, fill forms, PDF to text, compare, privacy check, share safely, batch |
| On your server | OCR for scans, Office to PDF and PDF/A, compress, PDF to Word, Excel and PowerPoint, HTML to PDF |
| AI on your server | Chat with PDF, summarise, translate, invoice and resume data |

## Folder structure

```
backend/
  app/
    main.py          app start-up, middleware, routers
    api/             HTTP routes: jobs (upload, status, download), assistant (chat)
    services/        job store, worker process, converters, AI
    core/            settings and file checks
  tests/
frontend/
  src/
    app/             routing
    pages/           Landing, Dashboard, ToolPage, ChatPage
    layout/          sidebar shell, brand
    components/      drop area, how-it-works, editor, file list, results, icons
    engine/          tool registry, on-device processing, server and assistant calls
    lib/             small helpers, categories, activity history
    styles/          one stylesheet per area
    assets/how/      screenshots shown in "How it works"
```

Screens: `#/login`, `#/signup`, `#/account`, `#/admin`, `#/` landing, `#/dashboard`, `#/chat`, `#/<tool-id>`.
The dashboard's activity and pins are saved in the browser only (tool name and time, never file names).
The "How it works" images are screenshots; retake them if the screens change.

## Accounts

The dashboard, tools and chat need a sign-in. Server tools and the assistant also check it on the server; the in-browser tools are only gated by the page, so treat that as a front door, not a lock.

Make yourself administrator (also resets a forgotten password):

    docker compose exec api python -m app.admin you@example.com      # with Docker
    cd backend && python -m app.admin you@example.com                # without

Then open `#/admin`: accounts, sign-ins, wrong passwords, most used tools, CSV download, and block or unblock.

- Data is one SQLite file: the `data` volume in Docker, `backend/data/dockavach.db` otherwise. **Back it up and never share it or commit it.** To copy it while running, use `sqlite3 dockavach.db ".backup copy.db"`.
- Stored: name, email, password hash (scrypt), sign-in events with internet address and browser, tool names with times. Never documents or file names. Events and counts are deleted after `LOG_DAYS` (180), checked at start-up.
- `ALLOW_SIGNUP=0` stops new sign-ups. **Set `COOKIE_SECURE=1` once you're on HTTPS**, and don't put the site online without HTTPS.
- Five wrong passwords from one address lock that email out from there for 15 minutes.
- No email is sent, so there is no email verification or self-service password reset.
- SQLite suits one server. Move to PostgreSQL if you run several.

## IDs, applications and letters

- **Safe ID copy** masks the areas you mark and paints "Shared with ... only" into the page itself. A determined person could still edit a picture, so it discourages reuse rather than preventing it.
- **Application kit** (`frontend/src/engine/kit.ts`) sizes the photo and signature and joins certificates into one PDF under your limit. The default limits are only examples.
- **Explain this letter** needs the AI model and a PDF with readable text. Scans need "Make scans searchable" first.

## Redaction and hidden details

- **Redact and mask** (`frontend/src/engine/redact.ts`) rebuilds every page of a PDF as a picture with the marked areas painted in, so no text or attachments from the original remain. The text is no longer selectable.
- Automatic finding reads the PDF's text only. It does not read scans or photos; mark those by hand, including QR codes. It can miss things, so the person must check every page.
- **Remove hidden details** strips document properties, XMP data, comment authors, attachments and scripts from PDFs, and camera and location data from images. It also removes camera and location data from JPEG photos inside a PDF. It does not change what is visible. It breaks digital signatures.

## Editing, comparing and checking

- **Cover and replace text** paints over a line and writes the new one on top. The old words stay inside the file, so use Redact and mask for anything private. The font is the closest standard one, not the original.
- **Compare PDFs** compares words, and flags pages whose words match but look different. It does not read scans.
- **Privacy check** reports the hidden details it knows how to find. An empty report is not a guarantee.

## Run it

With Docker:

    docker compose up --build

Open http://localhost:8080. The first build downloads LibreOffice, so it takes a while.

Without Docker (Linux or macOS; use WSL on Windows). You need Node 22, Python 3.11+, LibreOffice and Tesseract.

    cd backend
    python3 -m venv .venv && . .venv/bin/activate
    pip install -r requirements.txt
    uvicorn app.main:app --port 8000 --no-access-log

    # in a second terminal
    cd frontend
    npm ci
    npm run dev

Open http://localhost:5173. In this mode job files go to `/tmp/dockavach-jobs`, which is normally on disk. Only the Docker setup keeps them in memory.

Run the backend tests with `pip install -r requirements-dev.txt && python -m pytest`.

## Switching on AI

The AI tools need a model you host, served by Ollama or vLLM. A GPU is strongly recommended. With Docker and Ollama:

    docker compose --profile download run --rm model-download   # once, needs internet
    LLM_URL=http://ollama:11434/v1 docker compose --profile ai up --build

Without Docker, set `LLM_URL` and `LLM_MODEL` before starting uvicorn. Don't point `LLM_URL` at an outside service unless your privacy notice says so.

The AI tools were tested against a stand-in, not a real model. Check answer quality, especially for Indian languages, with your own documents.

## Chat assistant

`backend/app/api/assistant.py` answers questions with the same self-hosted model. It keeps no history. With AI off, it only suggests tools, inside the browser. If you add or rename a tool, update the list in that file and the search words in `frontend/src/engine/assistant.ts`. It has no web access, so it can't answer about current events.

## Known limits

- PDF to Word keeps text order, sizes and ruled tables, not fonts, columns or pictures.
- PDF to Excel finds only tables with ruled borders.
- PDF to PowerPoint makes picture slides with text in the notes.
- PDF/A is offered for Office files only, and isn't validated (use veraPDF).
- GST invoices take English text only. Have an accountant check the format.
- Signatures added by Edit and sign are pictures, not certificate-based digital signatures.

## Find your way around

- `frontend/src/engine/registry.ts`: the list of tools. Add an entry here and it appears everywhere.
- `frontend/src/local.ts`: all on-device processing.
- `frontend/src/server.ts`: the only code that contacts the server.
- `backend/app/main.py`: uploads, job queue and deletion.
- `backend/app/services/worker.py`: OCR, compression and conversion, each in its own process.
- `backend/app/checks.py`: file checks made before any parser runs.

## How privacy is enforced

- The Content-Security-Policy in `frontend/nginx.conf` lets the page contact only its own server.
- File names are never sent. Access logs are off. Errors log a type, not a message.
- Documents are kept in a RAM disk and swap is off for that container.
- A job needs a random secret to read, and is deleted after download, on cancel, or after 15 minutes.
- Each job runs in a separate process with time, CPU and memory limits, in a container with no internet access.
- Files with macros, oversized archives and wrong file types are refused.

The server has to read a document to process it, so don't describe the three server tools as end-to-end encrypted.

## Before you go public

1. Put HTTPS in front of port 8080 (Caddy, Cloudflare or your cloud load balancer). If you use a proxy, set nginx's `real_ip` so rate limits apply per visitor.
2. Add malware scanning, such as ClamAV, if you pass files between people.
3. All jobs share one container. For higher risk, give each job its own (gVisor or Firecracker).
4. Get a penetration test, and a lawyer's review of your privacy notice and DPDP duties.
5. Job state is in one process's memory. To run several API servers, move it to Redis.

## Licences

The app avoids AGPL components: it uses qpdf, pikepdf, PDFium, Tesseract, LibreOffice, pdf-lib and PDF.js. HEIC to JPG uses libheif through libheif-js, which is LGPL-3.0: keep its licence notice, and have a lawyer check it and HEVC patent exposure before commercial use. Have your licences checked before selling it.

## Visitor counts (off by default)

Self-hosted [Umami](https://umami.is), with no cookies and no third-party script. The site sends only the screen opened, the tool finished, the site the visitor came from (its address without the page), `utm_` tags, language and screen size. Never file names or contents. Browsers with Do Not Track on are skipped.

1. Create `.env` next to `docker-compose.yml`, each value from `openssl rand -hex 24`:

       STATS_SECRET=...
       STATS_DB_PASSWORD=...

2. `docker compose --profile stats up -d`
3. Open http://localhost:3001 on the server (from your computer: `ssh -L 3001:localhost:3001 user@server`). Sign in as `admin` / `umami` and **change that password at once**.
4. Add your website there, copy its Website ID into `.env` as `STATS_ID=...`, then `docker compose --profile stats up -d --build web`.

Tag the links you share, for example `https://your-site/?utm_source=whatsapp`. For Google search words, add the site to Google Search Console.
Behind a hosting proxy, pass the visitor's real address through to nginx, or everyone looks like one visitor.
Say on your site that visits are counted, and have your privacy notice checked.
