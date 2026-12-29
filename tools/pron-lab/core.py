"""The pure parts of the lab that the site's pronunciation service does not need. The rest is the service's own code."""

import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services/pron"))
from judge import *  # noqa: E402, F403
from judge import PARTNER, PHONES, VOWEL_PAIRS, viterbi  # noqa: E402

PALATAL = ["gy", "ty", "ny", "g", "d", "t", "n", "j", "ly", "cs"]
SIBILANT = ["s", "sz", "zs", "cs"]
CONTRASTS = [*VOWEL_PAIRS, ("gy",), ("ty",), ("ny",), ("s", "sz")]


def candidates(sound):
    """The sounds whose likelihood is measured where `sound` stands."""
    for group in (*VOWEL_PAIRS, PALATAL, SIBILANT):
        if sound in group:
            return list(group)
    return []


def durations(logp, words, vocab, kind, loud):
    """Seconds of each sound, per word. A CTC model marks a sound with a spike and leaves the rest of it blank, so the
    blank is taken out and every loud frame goes to the likeliest sound in order. A vowel also gets the frames that look like
    its short or long partner: otherwise a vowel said wrong would lose its frames and always seem short.
    `loud`: whether each frame has speech."""
    others = logp.copy()
    others[:, :5] = -np.inf  # blank, <s>, </s>, <unk> and |  (n in the phoneme model, put back below)
    if kind == "phones":
        others[:, 4] = logp[:, 4]
    others -= np.logaddexp.reduce(others, axis=1, keepdims=True)
    emit, optional = [], []
    quiet = np.where(loud, -20.0, 0.0)
    for word in words:
        emit.append(quiet)
        optional.append(True)
        for s, _ in word:
            either = [s, PARTNER[s]] if s in PARTNER else [s]
            ids = [vocab[PHONES[x]] for x in either] if kind == "phones" else [vocab[c.upper()] for x in either for c in x]
            emit.append(np.logaddexp.reduce(others[:, ids], axis=1) - np.where(loud, 0.0, 2.0))
            optional.append(False)
    emit.append(quiet)
    optional.append(True)
    path = viterbi(np.stack(emit, 1), np.array(optional))
    count = np.bincount(path, minlength=len(emit)) * 0.02
    out, k = [], 0
    for word in words:
        out.append(count[k + 1 : k + 1 + len(word)])
        k += 1 + len(word)
    return out


def loud_frames(audio, frames):
    """Whether each 20 ms frame is within 35 dB of the loudest one."""
    padded = np.pad(audio, (0, max(0, frames * 320 + 80 - len(audio))))
    level = np.array([np.sqrt(np.mean(padded[k * 320 : k * 320 + 400] ** 2)) for k in range(frames)])
    return 20 * np.log10(level + 1e-9) > 20 * np.log10(level.max() + 1e-9) - 35
