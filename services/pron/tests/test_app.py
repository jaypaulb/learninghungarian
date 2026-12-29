"""Without the models: what they hear is written by hand. tools/pron-lab measures the real ones."""

import importlib
import io
import json
import logging
import threading
import wave

import numpy as np
import pytest
import torch
from fastapi.testclient import TestClient

import app as service
import judge

VOCAB = {c: k for k, c in enumerate("|AÁBCDEÉFGHIÍJKLMNOÓÖŐPRSTUÚÜŰVYZ", 4)}
PHONE_VOCAB = {p: k for k, p in enumerate(sorted(set(judge.PHONES.values())), 4)}
MEASURED = [("a", "á"), ("e", "é"), ("gy",), ("ny",), ("s", "sz")]
# One pair of every contrast that is not in the default lists: the six without limits, and the three that miss the bar.
OUTSIDE = [("kin", "kín"), ("kor", "kór"), ("tör", "tőr"), ("zug", "zúg"), ("tüzünk", "tűzünk"), ("atya", "ata"), ("bal", "bál"), ("agy", "ad"), ("zuhany", "zuhan")]


def hears(text, kind="letters", size=60):
    """What a model gives that hears `text` clearly: five frames a token."""
    vocab = VOCAB if kind == "letters" else PHONE_VOCAB
    ids = [x for t in judge.tokens(judge.sounds(text), vocab, kind) for x in (0, 0, t, t, 0)] if text else [0] * 40
    logits = torch.zeros(1, len(ids), size)
    logits[0, range(len(ids)), ids] = 9.0
    return logits


@pytest.fixture
def say(monkeypatch):
    """say(what the models hear) gives a client whose service heard that."""

    def start(text):
        def model(kind):
            return lambda _audio: type("Out", (), {"logits": hears(text, kind)})()

        monkeypatch.setattr(service, "load", lambda kind: (model(kind), VOCAB if kind == "letters" else PHONE_VOCAB))
        clients.append(TestClient(service.app).__enter__())
        return clients[-1]

    clients = []
    yield start
    for client in clients:
        client.__exit__(None, None, None)


@pytest.fixture
def all_measured(monkeypatch):
    """The lists with every contrast that has limits, as a setting could make them."""
    monkeypatch.setattr(service, "WORDS", MEASURED)
    monkeypatch.setattr(service, "SENTENCES", MEASURED)
    monkeypatch.setattr(service, "IN_WORDS", {s for c in MEASURED for s in c})


def recording(seconds=1.0, rate=16_000, channels=1, loud=True):
    samples = np.sin(np.arange(int(seconds * rate) * channels) / 5) * (9000 if loud else 0)
    out = io.BytesIO()
    with wave.open(out, "wb") as wav:
        wav.setparams((channels, 2, rate, 0, "NONE", ""))
        wav.writeframes(samples.astype("<i2").tobytes())
    return out.getvalue()


def body(audio=None, **words):
    return json.dumps(words).encode() + b"\n" + (audio or recording())


def word(client, expected, other, audio=None):
    return client.post("/word", content=body(audio, expected=expected, other=other))


def sentence(client, text):
    return client.post("/sentence", content=body(text=text)).json()["remark"]


@pytest.mark.parametrize("expected,other", [("bal", "bál"), ("bál", "bal"), ("fel", "fél"), ("fél", "fel"), ("agya", "anya"), ("anya", "agya"), ("hegy", "hely"), ("kés", "kész"), ("kész", "kés")])
def test_the_other_word_of_a_pair_is_heard(all_measured, say, expected, other):
    assert word(say(other), expected, other).json() == {"other": True}
    assert word(say(expected), expected, other).json() == {"other": False}


def test_a_third_sound_is_not_called_the_other_word(all_measured, say):
    assert word(say("adja"), "agya", "anya").json() == {"other": False}


@pytest.mark.parametrize("said", ["", "köszönöm", "szombaton"])
def test_silence_or_another_word_gets_no_remark(all_measured, say, said):
    client = say(said)
    assert word(client, "bal", "bál").json() == {"other": False}
    assert word(client, "kés", "kész").json() == {"other": False}


# The rule for a default, for both sounds of a contrast: the upper end of the 95% interval of wrong remarks on correct
# speech is under 5%, and at least 80% of wrong clips are caught. Measure again before you change a list
# (docs/pron-lab/findings-2026-12-29.md, "The bar, as the service really behaves").
def test_the_default_list_of_single_words():
    assert service.WORDS == [("e", "é"), ("s", "sz")]


def test_the_default_list_of_sentences():
    assert service.SENTENCES == [("e", "é")]


@pytest.mark.parametrize("pair", OUTSIDE)
def test_no_contrast_outside_the_list_is_judged_in_words(say, pair):
    for expected, other in (pair, pair[::-1]):
        assert word(say(other), expected, other).status_code == 422


@pytest.mark.parametrize("pair", [("bal", "balra"), ("bal", "bal"), ("hal", "hall"), ("sír", "zsír"), ("x1", "x2"), ("meggy", "megy")])
def test_what_is_no_pair_of_one_measured_sound_is_refused(say, pair):
    got = word(say(pair[1]), *pair)
    assert got.status_code == 422 or got.json() == {"other": False}


def test_a_sentence_gets_a_remark_on_the_chosen_sound(say):
    text = "Ez az a váza."
    words, w, i = judge.place_in_sentence(text, [("a", "á")])
    assert (words[w][i][0], w) == ("á", 3)
    assert judge.place_in_sentence(text, service.SENTENCES) == judge.place_in_sentence(text, service.SENTENCES)
    assert sentence(say("Itt fel volt."), "Itt fél volt.") == {"word": "fél", "sound": "é", "heard": "e"}
    assert sentence(say("Itt fél volt."), "Itt fél volt.") is None


@pytest.mark.parametrize("text,said", [("Itt a ház.", "Itt a haz."), ("Gyönyörű nyúl.", "Dönörű núl."), ("Tíz kör, kór, őr.", "Tiz kőr, kor, ör."), ("Jó tyúk.", "Jó túk."), ("Húsz kis kos.", "Hús kisz kosz."), ("3 500", "")])
def test_a_sentence_with_only_other_contrasts_gets_nothing(say, text, said):
    assert judge.place_in_sentence(text, service.SENTENCES) is None
    assert say(said).post("/sentence", content=body(text=text)).json() == {"judged": None, "remark": None}


def test_in_a_sentence_no_sound_outside_the_list_is_ever_chosen():
    texts = ["Gyönyörű nyáron tyúkot látni.", "A nagy anya gyúrta a tésztát.", "Őrült kör, tűz, úr, óra, ír, este.", "Három kávét kérek.", "Szép kis ház, és nagyon szeretem."]
    chosen = {p[0][p[1]][p[2]][0] for t in texts for k in range(20) if (p := judge.place_in_sentence(t + "!" * k, service.SENTENCES))}
    assert chosen == {"e", "é"}


def test_the_contrasts_of_a_sentence_share_the_choice():
    both = [("e", "é"), ("s", "sz")]
    chosen = [judge.place_in_sentence("Szép kis ház, és nagyon szeretem" + "!" * k, both) for k in range(60)]
    sounds = [words[w][i][0] for words, w, i in chosen]
    assert min(sum(s in c for s in sounds) for c in both) > 5


def test_names_are_not_judged():
    assert judge.place_in_sentence("Itt volt Szása.", [("s", "sz")]) is None


def test_health_says_what_is_judged(say):
    got = say("bal").get("/health").json()
    assert got["models"] == ["letters", "phones"]
    assert got["judged"] == {"e": ["é"], "é": ["e"], "s": ["sz"], "sz": ["s"]}
    assert (got["words"], got["sentences"]) == (["e/é", "s/sz"], ["e/é"])


def test_health_calls_ly_what_it_is(all_measured, say):
    judged = say("bal").get("/health").json()["judged"]["gy"]
    assert "j" in judged and "ly" not in judged


def test_the_lists_are_settings(monkeypatch):
    try:
        monkeypatch.setenv("PRON_WORDS", "a-á gy")
        monkeypatch.setenv("PRON_SENTENCES", "a-á")
        importlib.reload(service)
        loaded = []
        monkeypatch.setattr(service, "load", lambda kind: (loaded.append(kind), VOCAB))
        with TestClient(service.app) as client:
            assert set(client.get("/health").json()["judged"]) == {"a", "á", "gy"}
            assert word(client, "kés", "kész").status_code == 422
        assert loaded == ["letters"]  # s-sz is in neither list: the phoneme model stays out of memory
        monkeypatch.setenv("PRON_SENTENCES", "none")
        importlib.reload(service)
        assert service.SENTENCES == [] and judge.place_in_sentence("Szép ház.", service.SENTENCES) is None
        monkeypatch.setenv("PRON_WORDS", "i-í")
        with pytest.raises(RuntimeError, match="no measured limit"):
            importlib.reload(service)
    finally:
        monkeypatch.undo()
        importlib.reload(service)


def test_only_the_recordings_the_app_makes(say):
    client = say("fél")
    for bad in (b"nothing", recording(rate=8000), recording(channels=2)):
        assert word(client, "fel", "fél", bad).status_code == 415
    assert word(client, "fel", "fél", recording(23)).status_code == 413
    for quiet in (recording(0.1), recording(loud=False)):
        assert word(client, "fel", "fél", quiet).json() == {"other": None}
        assert client.post("/sentence", content=body(quiet, text="Itt fél volt.")).json() == {"judged": False, "remark": None}


@pytest.mark.parametrize("sent", [b"", recording(), b'{"expected": "fel"}\n' + recording(), b'{"expected": "titkos", "other": 1}\n' + recording(), body(expected="titkos" * 60, other="b")])
def test_a_body_without_its_words_is_refused_and_not_quoted(say, sent):
    got = say("fel").post("/word", content=sent)
    assert got.status_code == 422 and "titkos" not in got.text


def test_the_server_keeps_no_access_log():
    assert '"--no-access-log"' in (service.HERE / "Dockerfile").read_text().splitlines()[-1]


def test_a_failure_logs_nothing_of_the_text(say, monkeypatch, caplog):
    client = say("fél")

    def broken(*_):
        raise ValueError("titkos szavak")

    monkeypatch.setattr(judge, "heard_instead", broken)
    with caplog.at_level(logging.ERROR):
        response = word(client, "fel", "fél")
    assert response.status_code == 500 and "ValueError" in caplog.text
    assert "titkos" not in caplog.text + response.text
    monkeypatch.undo()
    assert word(client, "fel", "fél").json() == {"other": True}  # and the next one is judged


def test_judging_that_takes_too_long_is_told_as_busy(say, monkeypatch):
    client = say("fél")
    go_on = threading.Event()
    monkeypatch.setattr(service, "WORD_SECONDS", 0.05)
    monkeypatch.setattr(service, "SENTENCE_SECONDS", 0.05)
    monkeypatch.setattr(judge, "heard_instead", lambda *_: go_on.wait(10) and None)
    try:
        assert word(client, "fel", "fél").status_code == 503  # is being judged
        assert client.post("/sentence", content=body(text="Itt fél volt.")).status_code == 503  # waits behind it
        # The one that waited gave its place back. The one that is still being judged keeps its own.
        assert service.in_hand._value == service.MOST_IN_HAND - 1
    finally:
        go_on.set()
    service.one_at_a_time.submit(int).result(5)
    monkeypatch.undo()
    assert service.in_hand._value == service.MOST_IN_HAND


def test_the_site_waits_longer_than_the_service():
    client = (service.HERE.parents[1] / "app/src/lib/server/pron/client.ts").read_text()
    assert f"WORD_MS = {service.WORD_SECONDS + 1}_000" in client and f"SENTENCE_MS = {service.SENTENCE_SECONDS + 2}_000" in client


def test_one_recording_too_many_is_told_at_once(say):
    client = say("fél")
    for _ in range(service.MOST_IN_HAND):
        assert service.in_hand.acquire(blocking=False)
    try:
        assert word(client, "fel", "fél").status_code == 503
    finally:
        for _ in range(service.MOST_IN_HAND):
            service.in_hand.release()
    assert word(client, "fel", "fél").json() == {"other": True}


def test_the_limits_name_their_findings():
    limits = json.loads((service.HERE / "limits.json").read_text())
    assert (service.HERE.parents[1] / limits["findings"]).exists()
    assert set(limits["limits"]) == {"a", "á", "e", "é", "gy", "ny", "s", "sz"}
