# Speech service (`tts`)

Speaks Hungarian text with [Piper](https://github.com/OHF-Voice/piper1-gpl) on the CPU. Used for AI replies only; course audio is pre-generated.

## Interface

- `GET /health`
- `POST /speak` with `{ "text": "...", "voice": "anna" | "berta" | "imre" }` returns mono MP3, encoded as `app/scripts/generate-audio.mjs` does (300 ms lead-in, 200 ms tail). Text over 400 characters: 413. Unknown voice or nothing to say: 422.

Control characters (line breaks included) get 422. Square brackets are replaced by spaces, so Piper's `[[ phoneme ]]` markup is read as plain text.

Results are cached on disk (`TTS_CACHE_DIR`) by voice and text, up to `TTS_CACHE_MAX_BYTES` (default 500 MB); the least recently used clips are deleted first. The `X-Cache` header says `hit` or `miss`.

## Run

```bash
docker compose --profile tts up -d tts      # http://127.0.0.1:8010 (TTS_PORT to change)
scripts/dev-setup.sh --with-tts             # a port of this worktree's own
```

## Test

Needs `uv` and ffmpeg.

```bash
cd services/tts
uv sync && uv run python fetch_voices.py voices && uv run pytest
```

## Voices

Downloaded at image build time by `fetch_voices.py` and checked against `voices.sha256`, from revision `6992629d6fdfcf57cbf19cae34e747a532a390f6` of <https://huggingface.co/rhasspy/piper-voices>:

- `hu/hu_HU/anna/medium/hu_HU-anna-medium.onnx` and `.onnx.json`
- `hu/hu_HU/berta/medium/hu_HU-berta-medium.onnx` and `.onnx.json`
- `hu/hu_HU/imre/medium/hu_HU-imre-medium.onnx` and `.onnx.json`

Each model card gives the dataset licence as CC0 and requires Piper 1.5 or higher; `piper-tts` is pinned to 1.9.2 (GPL-3.0-or-later).
