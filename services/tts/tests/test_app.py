import json
import os
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    import app

    app.CACHE_DIR = tmp_path_factory.mktemp("cache")
    return TestClient(app.app)


def seconds(audio: bytes, tmp_path) -> float:
    f = tmp_path / "clip.mp3"
    f.write_bytes(audio)
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(f)],
        capture_output=True, text=True, check=True,
    )
    return float(out.stdout)


def test_health(client):
    assert client.get("/health").json() == {"status": "ok", "voices": ["anna", "berta", "imre"]}


@pytest.mark.parametrize("voice", ["anna", "berta", "imre"])
def test_speaks_then_hits_cache(client, tmp_path, voice):
    body = {"text": "Jó napot kívánok!", "voice": voice}
    first = client.post("/speak", json=body)
    assert first.status_code == 200
    assert first.headers["content-type"] == "audio/mpeg"
    assert first.headers["x-cache"] == "miss"
    assert seconds(first.content, tmp_path) > 0.5 + 0.5  # more than the 0.5 s of added padding
    second = client.post("/speak", json=body)
    assert second.headers["x-cache"] == "hit"
    assert second.content == first.content


def test_over_long_text_gets_413(client):
    assert client.post("/speak", json={"text": "a" * 401, "voice": "anna"}).status_code == 413


@pytest.mark.parametrize("body", [{"text": "  ", "voice": "anna"}, {"text": "?!", "voice": "anna"}, {"text": "szia", "voice": "zoe"}])
def test_bad_requests_get_422(client, body):
    assert client.post("/speak", json=body).status_code == 422


@pytest.mark.parametrize("bad", ["\x00", "\x01", "\n", "\x7f", "\u2028", "\ud800"])
def test_control_characters_get_422(client, bad):
    # Written as raw JSON: a lone surrogate cannot be encoded by the client.
    body = json.dumps({"text": f"szia{bad}szia", "voice": "anna"})
    assert client.post("/speak", content=body, headers={"content-type": "application/json"}).status_code == 422


def test_phoneme_markup_is_spoken_as_plain_text(client):
    import app

    # Piper would take this block as phonemes rather than as the word.
    assert app.models["anna"].phonemize("[[szia]]") != app.models["anna"].phonemize("szia")
    client.post("/speak", json={"text": "szia", "voice": "anna"})
    marked = client.post("/speak", json={"text": "[[szia]]", "voice": "anna"})
    assert marked.headers["x-cache"] == "hit"  # same text reached the synthesiser
    assert client.post("/speak", json={"text": "[[ ]]", "voice": "anna"}).status_code == 422


def fake_synthesis(monkeypatch, tmp_path, calls, delay=0.0):
    import app

    def fake(text, voice, target):
        calls.append(text)
        time.sleep(delay)
        target.write_bytes(b"x" * 100)

    monkeypatch.setattr(app, "synthesize", fake)
    monkeypatch.setattr(app, "CACHE_DIR", tmp_path)
    return app


def test_cache_evicts_the_least_recently_used(client, monkeypatch, tmp_path):
    calls = []
    app = fake_synthesis(monkeypatch, tmp_path, calls)
    monkeypatch.setattr(app, "MAX_CACHE_BYTES", 250)  # room for two clips

    def say(text):
        return client.post("/speak", json={"text": text, "voice": "anna"}).headers["x-cache"]

    def age():  # push every file into the past, so that the order does not depend on the clock
        for f in tmp_path.glob("*.mp3"):
            os.utime(f, (f.stat().st_atime, f.stat().st_mtime - 10))

    say("egy")
    age()
    say("kettő")
    age()
    assert say("egy") == "hit"  # now the more recently used of the two
    age()
    say("három")
    assert len(list(tmp_path.glob("*.mp3"))) == 2
    assert say("egy") == "hit"
    assert say("kettő") == "miss"


def test_identical_requests_are_synthesised_once(client, monkeypatch, tmp_path):
    calls = []
    fake_synthesis(monkeypatch, tmp_path, calls, delay=0.3)
    body = {"text": "egyszerre", "voice": "anna"}
    with ThreadPoolExecutor(2) as pool:
        codes = list(pool.map(lambda _: client.post("/speak", json=body).status_code, range(2)))
    assert codes == [200, 200]
    assert calls == ["egyszerre"]
