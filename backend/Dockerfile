FROM python:3.13-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends \
      libreoffice-writer libreoffice-calc libreoffice-impress \
      fonts-noto-core libpango-1.0-0 libpangoft2-1.0-0 libharfbuzz-subset0 fonts-liberation fonts-crosextra-carlito fonts-crosextra-caladea \
      tesseract-ocr tesseract-ocr-eng tesseract-ocr-hin tesseract-ocr-tel tesseract-ocr-tam \
      tesseract-ocr-kan tesseract-ocr-mal tesseract-ocr-mar tesseract-ocr-ben tesseract-ocr-guj \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app app
RUN useradd --uid 10001 --no-create-home dockavach && mkdir -p /data /jobs && chown 10001 /data /jobs && chmod 700 /data /jobs
USER 10001
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 JOB_ROOT=/jobs/work DB_PATH=/data/dockavach.db
EXPOSE 8000
# One process only: jobs are tracked in memory. Access logs are off on purpose.
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --no-access-log"]
