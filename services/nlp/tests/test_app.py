import pytest
from fastapi.testclient import TestClient

from app import MAX_CHARS, MAX_WORDS, app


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


def test_spell(client):
    words = ["házakban", "olvasom", "hazzakban", "xqzt", "hazzakban"]
    assert client.post("/spell", json={"words": words}).json() == {"unknown": ["hazzakban", "xqzt"]}
    assert client.post("/spell", json={"words": []}).json() == {"unknown": []}


def test_spell_limit(client):
    assert client.post("/spell", json={"words": ["ház"] * (MAX_WORDS + 1)}).status_code == 413
