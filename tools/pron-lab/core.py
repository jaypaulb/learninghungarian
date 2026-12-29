"""The pure parts of the lab: Hungarian spelling to sounds, CTC scores and alignment. No files, no network."""

import re
import unicodedata

import numpy as np
import torch

VOWEL_PAIRS = [("a", "á"), ("e", "é"), ("i", "í"), ("o", "ó"), ("ö", "ő"), ("u", "ú"), ("ü", "ű")]
VOWELS = {v for pair in VOWEL_PAIRS for v in pair}
PARTNER = {a: b for pair in VOWEL_PAIRS for a, b in (pair, pair[::-1])}
PALATAL = ["gy", "ty", "ny", "g", "d", "t", "n", "j", "ly", "cs"]
SIBILANT = ["s", "sz", "zs", "cs"]
LETTERS = ["dzs", "dz", "cs", "gy", "ly", "ny", "sz", "ty", "zs", *"aábcdeéfghiíjklmnoóöőprstuúüűvz"]
DOUBLED = {c[0] + c: c for c in LETTERS if len(c) > 1} | {c * 2: c for c in LETTERS if len(c) == 1 and c not in VOWELS}
SPLIT = re.compile("|".join(sorted([*LETTERS, *DOUBLED], key=len, reverse=True)))

# What a learner may say instead. The judge does not know which one it will meet, so it weighs them all.
RIVALS = {a: [b] for a, b in PARTNER.items()} | {
    "gy": ["g", "d", "ty", "ny", "j", "ly"],
    "ty": ["t", "gy", "ny", "cs"],
    "ny": ["n", "gy", "ty", "j", "ly"],
    "s": ["sz"],
    "sz": ["s"],
}
CONTRASTS = [*VOWEL_PAIRS, ("gy",), ("ty",), ("ny",), ("s", "sz")]

# espeak's names for the sounds of Hungarian, one token each (the model has none for dz, which is rare)
PHONES = dict(zip("aábcdeéfghiíjklmnoóöőprstuúüűvz", "ɔ aː b ts d ɛ eː f ɡ h i iː j k l m n o oː ø øː p r ʃ t u uː y yː v z".split())) | {
    "dzs": "dʒ", "dz": "z", "cs": "tʃ", "gy": "ɟ", "ly": "j", "ny": "ɲ", "sz": "s", "ty": "c", "zs": "ʒ"}


def candidates(sound):
    """The sounds whose likelihood is measured where `sound` stands."""
    for group in (*VOWEL_PAIRS, PALATAL, SIBILANT):
        if sound in group:
            return list(group)
    return []


def sounds(text):
    """The words of `text`, each a list of (sound, doubled). None if it cannot be read off the letters (digits, x, w ...)."""
    words = re.sub(r"[^\w\s]|_", " ", unicodedata.normalize("NFC", text).lower()).split()
    out = []
    for word in words:
        parts = SPLIT.findall(word)
        if "".join(parts) != word:
            return None
        out.append([(DOUBLED.get(p, p), p in DOUBLED) for p in parts])
    return out or None


CLEAR = VOWELS | {"m", "n", "ny", "r", "l", "v"}


def scorable(words):
    """(word, position) of each sound that is said as it is spelled: vowels, and gy ty ny s sz g d t n that are not
    doubled and stand between vowels, m n r l v or the ends of the text (elsewhere neighbours change them)."""
    flat = [(w, i, *s) for w, word in enumerate(words) for i, s in enumerate(word)]
    for k, (w, i, sound, doubled) in enumerate(flat):
        if sound in VOWELS:
            yield w, i
        elif sound in ("gy", "ty", "ny", "s", "sz", "g", "d", "t", "n") and not doubled:
            around = [flat[j][2] for j in (k - 1, k + 1) if 0 <= j < len(flat)]
            if all(s in CLEAR for s in around):
                yield w, i


def swap(words, w, i, sound):
    out = [list(word) for word in words]
    out[w][i] = (sound, out[w][i][1])
    return out


def tokens(words, vocab, kind):
    """The model's token ids for `words`: letters with | between words, or phonemes."""
    if kind == "phones":
        return [vocab[PHONES[s]] for word in words for s, _ in word]
    text = "|".join("".join(s[0] + s if d else s for s, d in word) for word in words)
    return [vocab[c.upper()] for c in text]


def ctc_scores(logp, targets):
    """log P(target | audio) of each target, over every alignment. The blank is token 0."""
    used = sorted({0, *(t for target in targets for t in target)})
    column = {t: k for k, t in enumerate(used)}
    x = torch.as_tensor(np.asarray(logp[:, used], np.float32))[:, None].expand(-1, len(targets), -1)
    lengths = torch.tensor([len(t) for t in targets])
    flat = torch.tensor([column[t] for target in targets for t in target])
    loss = torch.nn.functional.ctc_loss(x, flat, torch.full((len(targets),), len(logp)), lengths, blank=0, reduction="none")
    return -loss.numpy()


def viterbi(emit, optional):
    """The state of each frame on the best left-to-right path through all states, where `optional` ones may be skipped."""
    T, S = emit.shape
    score = np.full(S, -np.inf)
    score[0] = emit[0, 0]
    if optional[0]:
        score[1] = emit[0, 1]
    back = np.zeros((T, S), int)
    can_skip = np.concatenate([[False, False], optional[1:-1]]) if S > 1 else np.zeros(S, bool)
    for t in range(1, T):
        one = np.concatenate([[-np.inf], score[:-1]])
        two = np.where(can_skip, np.concatenate([[-np.inf, -np.inf], score[:-2]])[:S], -np.inf)
        options = np.stack([score, one, two])
        back[t] = options.argmax(0)
        score = options.max(0) + emit[t]
    last = S - 2 if optional[-1] and score[-2] > score[-1] else S - 1
    path = [last]
    for t in range(T - 1, 0, -1):
        path.append(path[-1] - back[t, path[-1]])
    return np.array(path[::-1])


def confidence_frames(logp, target):
    """Forced alignment as the model was trained, with blanks: the frames given to each token of `target`."""
    states = [0]
    for t in target:
        states += [t, 0]
    optional = np.array([k % 2 == 0 for k in range(len(states))])
    for k in range(2, len(states) - 1, 2):
        optional[k] = states[k - 1] != states[k + 1]  # a blank is needed between two of the same
    path = viterbi(logp[:, states], optional)
    return [np.flatnonzero(path == 2 * k + 1) for k in range(len(target))]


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
