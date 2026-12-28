"""Speech service: Hungarian text in, MP3 out, spoken by Piper."""
import hashlib
import os
import subprocess
import tempfile
import threading
import unicodedata
import wave
from contextlib import suppress
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel

# ONNX Runtime reports to Microsoft unless told not to; this has to be set before it loads.
os.environ.setdefault("ORT_DISABLE_TELEMETRY", "1")
from piper_tts import PiperVoice  # noqa: E402

VOICES = ("anna", "berta", "imre")
MAX_CHARS = 400
VOICE_DIR = Path(os.environ.get("TTS_VOICE_DIR", "voices"))
CACHE_DIR = Path(os.environ.get("TTS_CACHE_DIR", "cache"))
MAX_CACHE_BYTES = int(os.environ.get("TTS_CACHE_MAX_BYTES", 500 * 1024 * 1024))
# Piper reads [[ ... ]] as raw phonemes; without brackets every text is plain text.
NO_MARKUP = str.maketrans("[]", "  ")

app = FastAPI(title="nyolc-tts")
models = {v: PiperVoice.load(VOICE_DIR / f"hu_HU-{v}-medium.onnx") for v in VOICES}
# The espeak phonemizer inside Piper is not thread-safe.
lock = threading.Lock()


class SpeakRequest(BaseModel):
    text: str
    voice: Literal["anna", "berta", "imre"]


def synthesize(text: str, voice: str, target: Path) -> None:
    with tempfile.TemporaryDirectory(dir=CACHE_DIR) as tmp:
        raw, mp3 = Path(tmp, "raw.wav"), Path(tmp, "out.mp3")
        with wave.open(str(raw), "wb") as wav:
            models[voice].synthesize_wav(text, wav)
        # Same filter and encoder settings as app/scripts/generate-audio.mjs.
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", str(raw), "-ac", "1",
             "-af", "adelay=300:all=1,apad=pad_dur=0.2",
             "-codec:a", "libmp3lame", "-qscale:a", "5", str(mp3)],
            check=True, timeout=60,
        )
        mp3.replace(target)  # atomic: a reader never sees half a file


def cached(path: Path) -> bytes | None:
    try:
        audio = path.read_bytes()
    except FileNotFoundError:
        return None
    with suppress(FileNotFoundError):  # evicted just now: we already have the bytes
        os.utime(path)  # the modification time is the "last used" time
    return audio


def evict() -> None:
    """Delete the least recently used clips until the cache fits. Call with the lock held."""
    files = sorted(((f.stat(), f) for f in CACHE_DIR.glob("*.mp3")), key=lambda x: x[0].st_mtime_ns)
    total = sum(stat.st_size for stat, _ in files)
    for stat, file in files:
        if total <= MAX_CACHE_BYTES:
            break
        file.unlink(missing_ok=True)
        total -= stat.st_size


# `async`, so that requests queued on the lock cannot use up the threads /health would need.
@app.get("/health")
async def health():
    return {"status": "ok", "voices": list(VOICES)}


@app.post("/speak")
def speak(req: SpeakRequest):
    if any(unicodedata.category(c) in ("Cc", "Cs", "Zl", "Zp") for c in req.text):
        raise HTTPException(422, "text has control characters")
    text = req.text.translate(NO_MARKUP).strip()
    if len(req.text.strip()) > MAX_CHARS:
        raise HTTPException(413, f"text is longer than {MAX_CHARS} characters")
    if not any(c.isalnum() for c in text):
        raise HTTPException(422, "text has nothing to say")
    path = CACHE_DIR / f"{hashlib.sha256(f'{req.voice}\n{text}'.encode()).hexdigest()}.mp3"
    audio, hit = cached(path), True
    if audio is None:
        with lock:
            audio = cached(path)  # an identical request may have made it while we waited
            if audio is None:
                hit = False
                CACHE_DIR.mkdir(parents=True, exist_ok=True)
                synthesize(text, req.voice, path)
                audio = path.read_bytes()
                evict()
    return Response(audio, media_type="audio/mpeg", headers={"X-Cache": "hit" if hit else "miss"})
