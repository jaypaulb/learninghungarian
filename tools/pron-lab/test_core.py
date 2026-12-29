import numpy as np
import torch

from core import PHONES, confidence_frames, ctc_scores, durations, scorable, sounds, swap, tokens

LETTERS = {c: i for i, c in enumerate(["<pad>", "<s>", "</s>", "<unk>", "|", "K", "O", "Ó", "R"])}  # the vowels need both partners


def spikes(path, size=9, high=0.9):
    """Log-probabilities of a model that is sure of one token in each frame."""
    p = np.full((len(path), size), (1 - high) / (size - 1))
    p[np.arange(len(path)), path] = high
    return np.log(p)


def test_spelling_to_sounds():
    assert sounds("Hosszú gyűrű!") == [[("h", False), ("o", False), ("sz", True), ("ú", False)], [("gy", False), ("ű", False), ("r", False), ("ű", False)]]
    assert sounds("20 xilofon") is None
    assert all(s in PHONES for s in "gy ty ny s sz cs zs á ű".split())


def test_only_sounds_said_as_spelled_are_scored():
    words = sounds("agya egyszer hattyú")
    found = [words[w][i][0] for w, i in scorable(words)]
    assert found == ["a", "gy", "a", "e", "e", "a", "ú"]  # not the gy before sz, not the doubled ty


def test_swap_and_letters():
    kor = sounds("kor")
    assert tokens(swap(kor, 0, 1, "ó"), LETTERS, "letters") == [5, 7, 8]
    assert kor == sounds("kor")


def test_likelihood_prefers_what_was_said():
    said = spikes([0, 5, 0, 0, 7, 0, 8, 0])
    short, long = ctc_scores(said, [[5, 6, 8], [5, 7, 8]])
    assert long > short + 3
    # the same number as summing over the alignments of a one-token target by hand
    p = np.exp(spikes([0, 5, 0]))
    by_hand = sum(np.prod([p[t, 5 if a <= t <= b else 0] for t in range(3)]) for a in range(3) for b in range(a, 3))
    assert np.isclose(ctc_scores(np.log(p), [[5]])[0], np.log(by_hand), atol=1e-4)


def test_alignment():
    frames = confidence_frames(spikes([0, 5, 0, 7, 7, 0, 8, 0]), [5, 7, 8])
    assert [list(f) for f in frames] == [[1], [3, 4], [6]]
    loud = np.array([False] * 3 + [True] * 9 + [False] * 3)
    logp = spikes([0] * 3 + [5, 5, 7, 7, 7, 7, 7, 8, 8] + [0] * 3)
    [found] = durations(logp, sounds("kór"), LETTERS, "letters", loud)
    assert np.allclose(found, [0.04, 0.1, 0.04])
    [found] = durations(logp, sounds("kor"), LETTERS, "letters", loud)  # the long vowel stays long when a short one was asked for
    assert np.allclose(found, [0.04, 0.1, 0.04])


def test_the_lab_never_sees_a_graphics_card():
    assert not torch.cuda.is_available()


def test_report_rules():
    import report

    row = {"set": "cv", "speaker": "x", "file": "f", "sound": "a", "letters": {"a": -10.0, "á": -13.0}, "length_letters": 0.5}
    assert report.value(row, "letters") == 3 and report.value(row, "letters", "á") == -3
    assert report.value(row, "length_letters") == -0.5  # a long vowel is suspicious where a short one is expected
    assert report.threshold([5.0] * 100, "letters") == 0 and report.threshold([-5.0] * 100, "letters") == -5
    assert report.show((1, 20)) == "5.0% of 20 (1-24)"
