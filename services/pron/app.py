"""Pronunciation service: whether one sound of a recording was said as another. A recording is never stored or logged."""

import io
import json
import logging
import os
import threading
import wave
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated

os.environ["CUDA_VISIBLE_DEVICES"] = ""  # before torch: this runs on the processor only
import numpy as np
import torch
from fastapi import Depends, FastAPI, HTTPException, Request
from pydantic import BaseModel, StringConstraints, ValidationError

import judge

HERE = Path(__file__).parent
MODELS = Path(os.environ.get("PRON_MODELS", HERE / "models"))
LIMITS = json.loads((HERE / "limits.json").read_text())  # from tools/pron-lab: lab.py limits
MAX_SECONDS = 22
# For the wait and the judging together. The site gives up after 5 and 10 seconds (app/src/lib/server/pron/client.ts).
WORD_SECONDS = 4
SENTENCE_SECONDS = 8
MOST_IN_HAND = 4  # the recording being judged and those waiting for it; one more is told "busy" at once


def contrasts(name, default):
    """The contrasts that get a remark: the default below, or the setting (`none` for none at all). Only those with
    measured limits can be named."""
    listed = os.environ.get(name) or default
    chosen = [] if listed == "none" else [tuple(c.split("-")) for c in listed.split()]
    unknown = [s for c in chosen for s in c if s not in LIMITS["limits"]]
    if unknown:
        raise RuntimeError(f"{name}: no measured limit for {', '.join(unknown)} (services/pron/limits.json)")
    return chosen


# The bar, for both sounds of a contrast, as this service really behaves: the 95% interval of wrong remarks on correct
# speech stays under 5%, and at least 80% of wrong clips are caught. a-á, gy and ny have limits but miss it. So does s-sz
# in sentences, where the text picks between it and e-é (LIMITS["findings"]).
WORDS = contrasts("PRON_WORDS", "e-é s-sz")  # in single words
SENTENCES = contrasts("PRON_SENTENCES", "e-é")  # in whole sentences
IN_WORDS = {s for c in WORDS for s in c}

heard_by = {}
one_at_a_time = ThreadPoolExecutor(1)
in_hand = threading.BoundedSemaphore(MOST_IN_HAND)


def kind_of(sound):
    return "phones" if sound in ("s", "sz") else "letters"


def load(kind):
    from transformers import Wav2Vec2ForCTC

    return Wav2Vec2ForCTC.from_pretrained(MODELS / kind).eval(), json.loads((MODELS / kind / "vocab.json").read_text())


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # A list without s/sz does not need the phoneme model, which saves a third of the memory.
    for kind in sorted({kind_of(s) for c in WORDS + SENTENCES for s in c}):
        heard_by[kind] = load(kind)
    yield
    heard_by.clear()


app = FastAPI(lifespan=lifespan)


# `async`, so that recordings queued on the lock cannot use up the threads /health would need.
@app.get("/health")
async def health():
    """`judged`: each sound that is judged in single words, with what it can be mistaken for (`ly` is `j`).
    `words` and `sentences`: the contrasts, to tell the learner."""
    return {
        "status": "ok",
        "models": sorted(heard_by),
        "judged": {s: [r for r in judge.RIVALS[s] if r != "ly"] for s in sorted(IN_WORDS)},
        "words": ["/".join(c) for c in WORDS],
        "sentences": ["/".join(c) for c in SENTENCES],
    }


Text = Annotated[str, StringConstraints(min_length=1, max_length=300)]


class Pair(BaseModel):
    expected: Text
    other: Text


class Sentence(BaseModel):
    text: Text


def upload(shape):
    """The body: a line of JSON with the words, then the recording. In the address, the words would end up in logs."""

    async def read(request: Request):
        body = b""
        async for part in request.stream():
            body += part
            if len(body) > MAX_SECONDS * 32_000 + 4000:
                raise HTTPException(413, "the recording is too long")
        line, _, wav = body.partition(b"\n")
        try:
            words = shape.model_validate_json(line)
        except ValidationError:  # its message quotes the words
            raise HTTPException(422, "expected a line of JSON, then a WAV") from None
        return words, samples(wav)

    return read


def samples(wav):
    """Of a WAV of 16 kHz, 16 bit, one channel, which is what the app makes of every upload."""
    try:
        with wave.open(io.BytesIO(wav)) as wav:
            if (wav.getframerate(), wav.getsampwidth(), wav.getnchannels()) != (16_000, 2, 1):
                raise ValueError
            return np.frombuffer(wav.readframes(wav.getnframes()), "<i2").astype(np.float32) / 32768
    except (wave.Error, EOFError, ValueError):
        raise HTTPException(415, "not a 16 kHz mono WAV") from None


def too_quiet(audio):
    return len(audio) < 3200 or audio.std() < 1e-4  # under 0.2 s, or nothing on the microphone


def listen(seconds, *what):
    """The sound said instead of words[w][i], or None. "Busy" when too many recordings are waiting, or time is up."""
    if not in_hand.acquire(blocking=False):
        raise HTTPException(503, "busy")
    job = one_at_a_time.submit(heard, *what)
    # Judging cannot be stopped half way. Its place is taken until it has really ended.
    job.add_done_callback(lambda _: in_hand.release())
    try:
        return job.result(timeout=seconds)
    except TimeoutError:
        job.cancel()  # if it has not begun
        raise HTTPException(503, "busy") from None


def heard(audio, words, w, i):
    sound = words[w][i][0]
    kind = kind_of(sound)
    # The server would log the traceback, and an error's message can quote the text.
    try:
        model, vocab = heard_by[kind]
        x = torch.from_numpy((audio - audio.mean()) / np.sqrt(audio.var() + 1e-7))[None]
        with torch.inference_mode():
            logp = torch.log_softmax(model(x).logits[0], -1).numpy()
        return judge.heard_instead(logp, vocab, kind, words, w, i, LIMITS["limits"][sound], LIMITS["closeness"][kind])
    except Exception as error:
        logging.getLogger("uvicorn.error").error("judging failed: %s", type(error).__name__)
        raise HTTPException(500, "judging failed") from None


# Plain `def`: FastAPI runs these in a thread pool.
@app.post("/word")
def word(sent: Annotated[tuple, Depends(upload(Pair))]):
    """Whether `other`, which differs from `expected` in one sound, was said instead. Null: there was nothing to hear."""
    pair, audio = sent
    place = judge.place_in_word(pair.expected, pair.other)
    if not place or place[0][0][place[1]][0] not in IN_WORDS:
        raise HTTPException(422, "not a pair this service judges")
    words, i, wanted = place
    if too_quiet(audio):
        return {"other": None}
    said = listen(WORD_SECONDS, audio, words, 0, i)
    return {"other": said is not None and said.replace("ly", "j") == wanted.replace("ly", "j")}


@app.post("/sentence")
def sentence(sent: Annotated[tuple, Depends(upload(Sentence))]):
    """The remark on the one sound that is judged in this sentence, or null. `judged`: whether that sound was judged, or
    null for a sentence that has none."""
    asked, audio = sent
    place = judge.place_in_sentence(asked.text, SENTENCES)
    if not place:
        return {"judged": None, "remark": None}
    if too_quiet(audio):
        return {"judged": False, "remark": None}
    said = listen(SENTENCE_SECONDS, audio, *place)
    if not said:
        return {"judged": True, "remark": None}
    words, w, i = place
    return {"judged": True, "remark": {"word": "".join(s[0] + s if doubled else s for s, doubled in words[w]), "sound": words[w][i][0], "heard": said}}
