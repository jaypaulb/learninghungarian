import subprocess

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
