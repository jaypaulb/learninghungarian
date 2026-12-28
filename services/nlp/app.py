"""Hungarian language service: lemmas and grammatical tags (HuSpaCy), spell check (hunspell)."""

import logging
import subprocess
import threading
from contextlib import asynccontextmanager
from typing import Annotated

import spacy
from fastapi import FastAPI, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, StringConstraints

MODEL = "hu_core_news_lg"
# Not needed for lemma, tags and morphology. Sentences come from the `senter` component.
EXCLUDED = ["parser", "ner"]
MAX_CHARS = 20_000
MAX_WORDS = 5_000
MAX_WORD_CHARS = 100
# No control characters or line separators: hunspell reads one input per line.
Word = Annotated[str, StringConstraints(max_length=MAX_WORD_CHARS, pattern=r"^[^\p{Cc}\p{Zl}\p{Zp}]*$")]

nlp = None
# Memory zones on one shared model must not overlap, and requests run in threads.
nlp_lock = threading.Lock()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global nlp
    nlp = spacy.load(MODEL, exclude=EXCLUDED)
    yield


app = FastAPI(lifespan=lifespan)


# FastAPI's own handler echoes the input back, which crashes (500) on a lone surrogate.
@app.exception_handler(RequestValidationError)
def invalid_body(_request, error: RequestValidationError):
    return JSONResponse({"detail": [{k: e[k] for k in ("type", "loc", "msg")} for e in error.errors()]}, 422)


class AnalyzeBody(BaseModel):
    # Any constraint makes pydantic refuse lone surrogates, which crash spaCy.
    text: Annotated[str, StringConstraints(min_length=0)]


class SpellBody(BaseModel):
    words: list[Word]


# `async`, so that analyses queued on the lock cannot use up the threads /health would need.
@app.get("/health")
async def health():
    return {"status": "ok", "model": MODEL, "modelVersion": nlp.meta["version"]}


def token_json(token):
    return {
        "text": token.text,
        "lemma": token.lemma_,
        "pos": token.pos_,
        "feats": token.morph.to_dict(),
        "start": token.idx,
        "end": token.idx + len(token),
        "alpha": token.is_alpha,
    }


# Plain `def`: FastAPI runs these in a thread pool, so /health answers during a long analysis.
@app.post("/analyze")
def analyze(body: AnalyzeBody):
    if len(body.text) > MAX_CHARS:
        raise HTTPException(413, f"text is longer than {MAX_CHARS} characters")
    sentences = []
    # The zone frees the strings this text added to the model. spaCy objects die with it,
    # so only plain Python values may leave this block.
    try:
        with nlp_lock, nlp.memory_zone():
            for sentence in nlp(body.text).sents:
                tokens = [token_json(t) for t in sentence if not t.is_space]
                if not tokens:
                    continue
                start, end = tokens[0]["start"], tokens[-1]["end"]
                sentences.append({"text": body.text[start:end], "start": start, "end": end, "tokens": tokens})
    # The server would log the traceback, and an error's message can quote the text, which may be a learner's own.
    except Exception as error:
        logging.getLogger("uvicorn.error").error("analysis failed: %s", type(error).__name__)
        raise HTTPException(500, "analysis failed") from None
    return {"sentences": sentences}


@app.post("/spell")
def spell(body: SpellBody):
    if len(body.words) > MAX_WORDS:
        raise HTTPException(413, f"more than {MAX_WORDS} words")
    run = subprocess.run(
        ["hunspell", "-d", "hu_HU", "-i", "utf-8", "-l"],
        input="\n".join(body.words),
        encoding="utf-8",
        capture_output=True,
        check=True,
        timeout=15,
    )
    return {"unknown": list(dict.fromkeys(run.stdout.splitlines()))}
