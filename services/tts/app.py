"""Speech service: Hungarian text in, MP3 out, spoken by Piper."""
import hashlib
import os
import subprocess
import tempfile
import threading
import wave
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

# ONNX Runtime reports to Microsoft unless told not to; this has to be set before it loads.
os.environ.setdefault("ORT_DISABLE_TELEMETRY", "1")
from piper_tts import PiperVoice  # noqa: E402

VOICES = ("anna", "berta", "imre")
MAX_CHARS = 400
VOICE_DIR = Path(os.environ.get("TTS_VOICE_DIR", "voices"))
CACHE_DIR = Path(os.environ.get("TTS_CACHE_DIR", "cache"))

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
        with lock, wave.open(str(raw), "wb") as wav:
            models[voice].synthesize_wav(text, wav)
        # Same filter and encoder settings as app/scripts/generate-audio.mjs.
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", str(raw), "-ac", "1",
             "-af", "adelay=300:all=1,apad=pad_dur=0.2",
             "-codec:a", "libmp3lame", "-qscale:a", "5", str(mp3)],
            check=True, timeout=60,
        )
        mp3.replace(target)  # atomic: a reader never sees half a file


@app.get("/health")
def health():
    return {"status": "ok", "voices": list(VOICES)}


@app.post("/speak")
def speak(req: SpeakRequest):
    text = req.text.strip()
    if len(text) > MAX_CHARS:
        raise HTTPException(413, f"text is longer than {MAX_CHARS} characters")
    if not any(c.isalnum() for c in text):
        raise HTTPException(422, "text has nothing to say")
    # shortcut: the cache has no size limit; add eviction if it ever matters on disk.
    path = CACHE_DIR / f"{hashlib.sha256(f'{req.voice}\n{text}'.encode()).hexdigest()}.mp3"
    hit = path.exists()
    if not hit:
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        synthesize(text, req.voice, path)
    return FileResponse(path, media_type="audio/mpeg", headers={"X-Cache": "hit" if hit else "miss"})
