FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir uv==0.10.*
WORKDIR /srv
# Voices first: 190 MB that rarely changes stays cached.
COPY fetch_voices.py voices.sha256 ./
RUN python fetch_voices.py /srv/voices
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev
COPY app.py ./
RUN mkdir /cache && chmod 1777 /cache
ENV TTS_VOICE_DIR=/srv/voices TTS_CACHE_DIR=/cache ORT_DISABLE_TELEMETRY=1
USER 1000:1000
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health')"]
CMD ["/srv/.venv/bin/uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000"]
