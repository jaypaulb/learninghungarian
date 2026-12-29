"""Whether one sound of a Hungarian recording was said as another: spelling to sounds, CTC scores, alignment, and the
decision. No files, no network. tools/pron-lab measures this very code (docs/pron-lab/findings-2026-12-29.md)."""

import hashlib
import re
import unicodedata

import numpy as np
import torch

VOWEL_PAIRS = [("a", "á"), ("e", "é"), ("i", "í"), ("o", "ó"), ("ö", "ő"), ("u", "ú"), ("ü", "ű")]
VOWELS = {v for pair in VOWEL_PAIRS for v in pair}
PARTNER = {a: b for pair in VOWEL_PAIRS for a, b in (pair, pair[::-1])}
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
# espeak's names for the sounds of Hungarian, one token each (the model has none for dz, which is rare)
PHONES = dict(zip("aábcdeéfghiíjklmnoóöőprstuúüűvz", "ɔ aː b ts d ɛ eː f ɡ h i iː j k l m n o oː ø øː p r ʃ t u uː y yː v z".split())) | {
    "dzs": "dʒ", "dz": "z", "cs": "tʃ", "gy": "ɟ", "ly": "j", "ny": "ɲ", "sz": "s", "ty": "c", "zs": "ʒ"}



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


def read_back(logp):
    """The tokens the model reads off the recording by itself, without the blank and the marks (0 to 3)."""
    best = logp.argmax(1)
    return [int(b) for a, b in zip([-1, *best[:-1]], best) if b != a and b > 3]


def distance(a, b):
    """Edits between two token lists, as a share of the second."""
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        corner, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            corner, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, corner + (x != y))
    return row[-1] / len(b)


def unlike(logp, targets):
    """How far what was said is from the closest of `targets`: near 0 for the text itself, 1 for silence."""
    heard = read_back(logp)
    return min(distance(heard, t) for t in targets)


def heard_instead(logp, vocab, kind, words, w, i, limit, closeness):
    """The sound that was said where words[w][i] was expected, or None: as expected, not sure enough, or another text."""
    expected = words[w][i][0]
    options = [expected, *RIVALS[expected]]
    targets = [tokens(swap(words, w, i, s), vocab, kind) for s in options]
    if len(logp) < 2 * max(map(len, targets)) + 1:
        return None  # too short to hold the words
    if kind == "letters":
        scores = ctc_scores(logp, targets)
    else:
        at = sum(map(len, words[:w])) + i
        scores = logp[confidence_frames(logp, targets[0])[at]].mean(0)[[vocab[PHONES[s]] for s in options]]
    best = 1 + int(np.argmax(scores[1:]))
    if not scores[0] - scores[best] < limit or unlike(logp, targets) > closeness:
        return None
    return options[best]


def place_in_word(expected, other):
    """Where two words differ, as (words, position, other sound), or None unless it is in exactly one sound that can be judged."""
    a, b = sounds(expected), sounds(other)
    if not a or not b or len(a) != 1 or len(b) != 1 or len(a[0]) != len(b[0]):
        return None
    apart = [i for i, (x, y) in enumerate(zip(a[0], b[0])) if x != y]
    if len(apart) != 1 or (0, apart[0]) not in scorable(a):
        return None
    return a, apart[0], b[0][apart[0]][0]


def place_in_sentence(text, contrasts):
    """The one sound to judge in a sentence, as (words, word, position), or None. Chosen by the text alone, so the same
    exercise always asks the same: the text's hash picks among the contrasts it has, so that s/sz is not crowded out by the
    vowels; then the first such sound of the longest word that has one, as it was measured. Words with a capital inside
    the sentence are left out: names are not read by the rules of spelling."""
    words = sounds(text)
    if not words:
        return None
    written = re.sub(r"[^\w\s]|_", " ", text).split()
    places = [(w, i) for w, i in scorable(words) if not (w and written[w][0].isupper())]
    found = [c for c in contrasts if any(words[w][i][0] in c for w, i in places)]
    if not found:
        return None
    contrast = found[int(hashlib.sha1(text.encode()).hexdigest(), 16) % len(found)]
    longest = max((p for p in places if words[p[0]][p[1]][0] in contrast), key=lambda p: len("".join(s for s, _ in words[p[0]])))
    return words, *longest
