"""Hungarian language service: lemmas and grammatical tags (HuSpaCy), spell check (hunspell)."""

import subprocess
from contextlib import asynccontextmanager

import spacy
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

MODEL = "hu_core_news_lg"
# Not needed for lemma, tags and morphology. Sentences come from the `senter` component.
EXCLUDED = ["parser", "ner"]
MAX_CHARS = 20_000
MAX_WORDS = 5_000

nlp = None


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global nlp
    nlp = spacy.load(MODEL, exclude=EXCLUDED)
    yield


app = FastAPI(lifespan=lifespan)


class AnalyzeBody(BaseModel):
    text: str


class SpellBody(BaseModel):
    words: list[str]


@app.get("/health")
def health():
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
    for sentence in nlp(body.text).sents:
        tokens = [token_json(t) for t in sentence if not t.is_space]
        if not tokens:
            continue
        start, end = tokens[0]["start"], tokens[-1]["end"]
        sentences.append({"text": body.text[start:end], "start": start, "end": end, "tokens": tokens})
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
