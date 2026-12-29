"""Turns scores.jsonl into the numbers per sound and per contrast."""

import collections
import hashlib

import numpy as np

import core

BAR_FALSE, BAR_CAUGHT = 0.05, 0.80
AIM = 0.04  # correct human speech flagged, at most, among the speakers that set the threshold
LONG = {b for _, b in core.VOWEL_PAIRS}
RECOMMENDED = ["a", "á", "e", "é", "gy", "ny", "s", "sz"]  # first considered; what became of each is in the findings
METHODS = {
    "letters": "Confidence per sound, Hungarian letter model",
    "confidence": "Confidence per sound, multilingual phoneme model",
    "length_letters": "Vowel length, letter model's alignment",
    "length_phones": "Vowel length, phoneme model's alignment",
}


def value(row, method, expected=None):
    """How well the recording fits the expected sound: low is suspicious."""
    expected = expected or row["sound"]
    if method.startswith("length"):
        return row[method] if expected in LONG else -row[method]
    table = row[method]
    return table[expected] - max(table[r] for r in core.RIVALS[expected])


def half(row):
    """Speakers are split in two, so no voice both sets a threshold and tests it. The one speaker of the single words is
    split by clip."""
    key = row["file"] if row["set"] == "commons" else row["speaker"]
    return int(hashlib.sha1(f"half {key}".encode()).hexdigest(), 16) % 2


def threshold(values, method):
    """Flag when a rival fits better (below 0). Where that would flag too much correct speech, ask for more than that.
    A length has no such natural zero, so there only the share of correct speech counts."""
    limit = float(np.quantile(values, AIM))
    return limit if method.startswith("length") else min(0.0, limit)


def show(hits_n, digits=0):
    """Rate, count and 95% Wilson interval."""
    hits, n = hits_n
    if not n:
        return "none"
    z, p = 1.96, hits / n
    middle, spread = p + z * z / (2 * n), z * np.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    low, high = (max(0, (middle + side * spread) / (1 + z * z / n)) for side in (-1, 1))
    return f"{100 * p:.1f}% of {n} ({100 * low:.{digits}f}-{100 * high:.{digits}f})"


def rate(hits_n):
    return hits_n[0] / hits_n[1] if hits_n[1] else None


def groups(rows, sound):
    """The recordings that test `sound`. Wrong ones count only if what was said is a rival of the sound: `s` for `sz`,
    but not `z` for `sz`, which is another contrast."""
    here = [r for r in rows if r["sound"] == sound]
    right = [r for r in here if r["kind"] == "right"]
    wrong = [r for r in here if r["kind"] != "right" and r["actual"] in core.RIVALS[sound]]
    return {
        "sentences": [r for r in right if r["set"] in ("cv", "fleurs")],
        "words": [r for r in right if r["set"] == "commons"],
        "voices": [r for r in right if r["set"] == "tts"],
        "wrong": [r for r in wrong if r["set"] == "tts" and r["kind"] == "wrong"],
        "slips": [r for r in wrong if r["kind"] == "slip"],
        "wrong_human": [r for r in wrong if r["set"] == "commons"],
        # correct human speech judged against a wrong spelling: the text is wrong instead of the voice
        "swapped": [r for r in rows if r["kind"] == "right" and r["set"] != "tts" and r["sound"] in core.RIVALS[sound] and sound in r["letters"]],
    }


def measure(rows, sound, method):
    """Counts (flagged, all) for each group. Human speech is judged with the threshold of the other half of the speakers;
    the bought clips, which set nothing, with both, and counted as the mean of the two."""
    g = groups(rows, sound)
    human = g["sentences"] + g["words"]
    limits = [threshold([value(r, method) for r in human if half(r) != side], method) for side in (0, 1)]
    out = {"limits": limits}
    for name, chosen in g.items():
        v = [value(r, method, sound) for r in chosen]
        if name in ("voices", "wrong", "slips"):
            out[name] = (sum(x < t for x in v for t in limits) / 2, len(v))
        else:
            out[name] = (sum(x < limits[half(r)] for x, r in zip(v, chosen)), len(v))
    out["human"] = tuple(a + b for a, b in zip(out["sentences"], out["words"]))
    # with hindsight: the threshold that flags exactly 5% of all the correct human speech
    best = float(np.quantile([value(r, method) for r in human], BAR_FALSE))
    out["best"] = (sum(value(r, method) < best for r in g["wrong"]), len(g["wrong"]))
    out["passes"] = rate(out["human"]) < BAR_FALSE and rate(out["wrong"]) >= BAR_CAUGHT
    return out


COLUMNS = {
    "human": "Correct human speech flagged",
    "sentences": "... in sentences",
    "words": "... in single words",
    "wrong": "Wrong clips caught",
    "slips": "Slips that are no word, caught",
    "wrong_human": "Wrong human words caught",
    "swapped": "Human speech against a wrong text, caught",
    "voices": "Correct bought clips flagged",
    "best": "Wrong clips caught at exactly 5% false",
}


def one_per_sentence(rows, contrast, method):
    """Sentences with ONE sound judged, picked from the text alone: the first sound of the contrast in the longest word
    that has one. Per sound: correct speech flagged, and correct speech caught when judged against a wrong text."""
    sentences = [r for r in rows if r["kind"] == "right" and r["set"] in ("cv", "fleurs")]

    def pick(sounds):
        best = {}  # rows of a sentence are in the order of its text
        for r in sentences:
            if r["sound"] in sounds and len(r["word"]) > len(best.get(r["file"], {"word": ""})["word"]):
                best[r["file"]] = r
        return list(best.values())

    out = {}
    for sound in contrast:
        limits = measure(rows, sound, method)["limits"]
        count = lambda chosen: (sum(value(r, method, sound) < limits[half(r)] for r in chosen), len(chosen))
        out[sound] = count([r for r in pick(contrast) if r["sound"] == sound]), count(pick(core.RIVALS[sound]))
    return out


def main(clips, rows):
    for kind, n in sorted(collections.Counter((r["set"], r["kind"]) for r in rows).items()):
        print(kind, n)
    print({s: (len([c for c in clips if c["set"] == s]), len({c["speaker"] for c in clips if c["set"] == s})) for s in ("fleurs", "cv", "commons", "tts")})
    results = {}
    for method, title in METHODS.items():
        print(f"\n### {title}\n\n| Expected | Meets the bar | " + " | ".join(COLUMNS.values()) + " | Thresholds |\n" + "|---" * (len(COLUMNS) + 3) + "|")
        for sound in [s for c in core.CONTRASTS for s in c]:
            if method.startswith("length") and sound not in core.VOWELS:
                continue
            m = results[method, sound] = measure(rows, sound, method)
            print(f"| `{sound}` | {'yes' if m['passes'] else 'no'} | " + " | ".join(show(m[k]) for k in COLUMNS) + f" | {m['limits'][0]:.1f}, {m['limits'][1]:.1f} |")

    print("\n### Per contrast\n")
    for contrast in core.CONTRASTS:
        marks = {method: all(results[method, s]["passes"] for s in contrast) for method in METHODS if (method, contrast[0]) in results}
        print("/".join(contrast), marks)

    print("\nMissed by the letter model: does the phoneme model hear the expected sound too?")
    for contrast in core.CONTRASTS:
        for sound in contrast:
            g = groups(rows, sound)
            missed = [r for r in g["wrong"] + g["slips"] if value(r, "letters") >= 0]
            if missed:
                print(f"{sound}: {sum(value(r, 'confidence') >= 0 for r in missed)} of {len(missed)}:", ", ".join(sorted({r["said"] for r in missed})))
    print("Pairs tested:", {s: len({(r["word"], r["said"]) for r in groups(rows, s)["wrong"]}) for c in core.CONTRASTS for s in c})

    print("\nOne sound per sentence\n\n| Expected | Model | Correct speech flagged | Correct speech against a wrong text, caught |\n|---|---|---|---|")
    for contrast in core.CONTRASTS:
        if contrast[0] in RECOMMENDED:
            method = "confidence" if contrast == ("s", "sz") else "letters"
            for sound, (wrong, caught) in one_per_sentence(rows, contrast, method).items():
                print(f"| `{sound}` | {'phoneme' if method == 'confidence' else 'letter'} | {show(wrong, 1)} | {show(caught, 1)} |")

    print("\nWrong clips caught, by what was said instead, with the threshold of each half (letter model)")
    for sound in ("gy", "ty", "ny"):
        limits = results["letters", sound]["limits"]
        wrong = groups(rows, sound)["wrong"]
        for name, some in (("another palatal sound or its like", [r for r in wrong if r["actual"] in ("gy", "ty", "ny", "j", "ly")]), ("a plain g, d, t or n", [r for r in wrong if r["actual"] in ("g", "d", "t", "n")])):
            print(f"{sound}, {name}:", ", ".join(f"{sum(value(r, 'letters') < t for r in some)} of {len(some)} at {t:.1f}" for t in limits))

    print("\nCorrect human speech flagged without tuning (a wrong version fits better)")
    for sound in RECOMMENDED:
        method = "confidence" if sound in ("s", "sz") else "letters"
        g = groups(rows, sound)
        print(f"{sound}:", show((sum(value(r, method) < 0 for r in g["sentences"] + g["words"]), len(g["sentences"] + g["words"]))))

    # What a learner would see: one wrong flag anywhere spoils the feedback on a whole recording
    for title, phonemes in (("the letter model for every sound", ()), ("the phoneme model for s and sz", ("s", "sz"))):
        flagged = collections.defaultdict(list)
        for r in rows:
            if r["kind"] == "right" and r["set"] != "tts" and r["sound"] in RECOMMENDED:
                method = "confidence" if r["sound"] in phonemes else "letters"
                flagged[r["set"] == "commons", r["file"]].append(value(r, method) < results[method, r["sound"]]["limits"][half(r)])
        for words in (False, True):
            some = [any(v) for (w, _), v in flagged.items() if w == words]
            print(f"With {title}, correct human", "words" if words else "sentences", "with at least one wrong flag, recommended sounds only:", sum(some), "=", show((sum(some), len(some))))
