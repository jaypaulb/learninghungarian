import json
from concurrent.futures import ThreadPoolExecutor
from contextlib import nullcontext
from itertools import product

import pytest
from fastapi.testclient import TestClient

import app as service
from app import MAX_CHARS, MAX_WORD_CHARS, MAX_WORDS, app


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:  # the context manager runs start-up, which loads the model
        yield c


def analyze(client, text):
    response = client.post("/analyze", json={"text": text})
    assert response.status_code == 200
    return response.json()["sentences"]


# sentence, then the dictionary form expected for some of its words
GOLD = [
    ("A házakban laknak.", {"házakban": "ház", "laknak": "lakik"}),
    ("Olvasom a könyvet.", {"Olvasom": "olvas", "könyvet": "könyv"}),
    ("A gyerekeknek adok almát.", {"gyerekeknek": "gyerek", "adok": "ad", "almát": "alma"}),
    ("Anna Budapesten lakik.", {"Budapesten": "Budapest"}),
    ("Tegnap moziba mentünk.", {"moziba": "mozi", "mentünk": "megy"}),
    ("Látom a kutyákat.", {"Látom": "lát", "kutyákat": "kutya"}),
    ("A barátaimmal beszélgetek.", {"barátaimmal": "barát", "beszélgetek": "beszélget"}),
    ("Kérek egy kávét.", {"Kérek": "kér", "kávét": "kávé"}),
    ("Holnap dolgozni fogok.", {"dolgozni": "dolgozik", "fogok": "fog"}),
    ("Az asztalon van a toll.", {"asztalon": "asztal", "van": "van"}),
    ("Szeretem a magyar ételeket.", {"Szeretem": "szeret", "ételeket": "étel"}),
    ("A boltban vettem kenyeret.", {"boltban": "bolt", "vettem": "vesz", "kenyeret": "kenyér"}),
]


@pytest.mark.parametrize("text,lemmas", GOLD)
def test_gold_lemmas(client, text, lemmas):
    got = {t["text"]: t["lemma"] for s in analyze(client, text) for t in s["tokens"]}
    assert {word: got.get(word) for word in lemmas} == lemmas


def test_health(client):
    assert client.get("/health").json() == {"status": "ok", "model": "hu_core_news_lg", "modelVersion": "3.8.1"}


def test_shape_offsets_and_whitespace(client):
    text = "  A házakban laknak.\n\nOlvasom  a könyvet. "
    sentences = analyze(client, text)
    assert [s["text"] for s in sentences] == ["A házakban laknak.", "Olvasom  a könyvet."]
    for sentence in sentences:
        assert text[sentence["start"] : sentence["end"]] == sentence["text"]
        for token in sentence["tokens"]:
            assert text[token["start"] : token["end"]] == token["text"]
    house = sentences[0]["tokens"][1]
    assert house["pos"] == "NOUN"
    assert house["feats"] == {"Case": "Ine", "Number": "Plur"}
    assert house["alpha"] is True
    assert sentences[0]["tokens"][-1]["alpha"] is False


def test_empty_text(client):
    assert analyze(client, "") == []


def test_text_limit(client):
    assert client.post("/analyze", json={"text": "a" * (MAX_CHARS + 1)}).status_code == 413
    assert client.post("/analyze", json={"text": "a " * (MAX_CHARS // 2)}).status_code == 200


def test_text_with_a_lone_surrogate(client):
    response = client.post("/analyze", content=json.dumps({"text": "\ud800"}), headers={"content-type": "application/json"})
    assert response.status_code == 422


def test_spell(client):
    words = ["házakban", "olvasom", "hazzakban", "xqzt", "hazzakban"]
    assert client.post("/spell", json={"words": words}).json() == {"unknown": ["hazzakban", "xqzt"]}
    assert client.post("/spell", json={"words": []}).json() == {"unknown": []}


def test_spell_limit(client):
    assert client.post("/spell", json={"words": ["ház"] * (MAX_WORDS + 1)}).status_code == 413


@pytest.mark.parametrize("word", ["a" * (MAX_WORD_CHARS + 1), "ház\nxqzt", "ház\r", "a\tb", "a\x00", "a\u2028b", "\ud800"])
def test_spell_rejects_bad_words(client, word):
    # sent as raw JSON: the lone surrogate cannot be encoded as UTF-8
    body = json.dumps({"words": ["ház", word]})
    assert client.post("/spell", content=body, headers={"content-type": "application/json"}).status_code == 422


def test_spell_accepts_the_longest_word(client):
    assert client.post("/spell", json={"words": ["a" * MAX_WORD_CHARS]}).status_code == 200


def test_new_words_do_not_grow_the_model(client):
    # made-up words, different in every batch
    stems = ("".join(letters) for letters in product("bdgklmnprstvz", repeat=4))

    def batch():
        analyze(client, " ".join(f"{next(stems)}okban" for _ in range(500)))

    batch()  # the first request may fill caches that stay
    size = len(service.nlp.vocab.strings)
    for _ in range(3):
        batch()
    assert len(service.nlp.vocab.strings) == size


def test_overlapping_requests(client):
    # a different number of repeats each, so that the requests do not finish in step
    cases = [(" ".join([text] * (1 + i % 7)), lemmas) for i, (text, lemmas) in enumerate(GOLD * 4)]
    expected = [analyze(client, text) for text, _ in cases]
    with ThreadPoolExecutor(16) as pool:
        got = list(pool.map(lambda case: analyze(client, case[0]), cases))
    assert got == expected
    for sentences, (_, lemmas) in zip(got, cases):
        found = {t["text"]: t["lemma"] for s in sentences for t in s["tokens"]}
        assert {word: found.get(word) for word in lemmas} == lemmas


def test_a_failed_analysis_logs_nothing_of_the_text(monkeypatch, caplog):
    def broken(text):
        raise ValueError(f"cannot read {text}")

    monkeypatch.setattr(service, "nlp", type("Broken", (), {"memory_zone": lambda self: nullcontext(), "__call__": lambda self, t: broken(t)})())
    response = TestClient(app, raise_server_exceptions=False).post("/analyze", json={"text": "titkos szavak"})
    assert response.status_code == 500
    assert "ValueError" in caplog.text
    assert "titkos" not in caplog.text + response.text
