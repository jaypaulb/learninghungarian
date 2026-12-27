FROM python:3.12-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends hunspell hunspell-hu \
  && rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/astral-sh/uv:0.10.2 /uv /usr/local/bin/uv

WORKDIR /app
ENV UV_PYTHON_DOWNLOADS=never
# Dependencies first, so that a code change does not download the model again.
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-cache
COPY app.py ./

RUN useradd --system --uid 10001 nlp
USER nlp

EXPOSE 8001
HEALTHCHECK --interval=10s --timeout=5s --start-period=60s \
  CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8001/health', timeout=4)"]
CMD [".venv/bin/uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8001"]
