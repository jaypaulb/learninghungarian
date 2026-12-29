"""Can a computer hear whether a Hungarian sound was said right? See README.md.

    python lab.py choose     pick the recordings, by their text only
    python lab.py listen     run both models over them (the slow part)
    python lab.py score      judge every sound of interest
    python lab.py report     the tables of docs/pron-lab/
    python lab.py limits     write services/pron/limits.json, what the site's service decides by
    python lab.py site       how often the site's own rule is right, from the saved output
    python lab.py time       seconds per clip, one clip at a time

Data is in $PRON_LAB (default ~/.cache/magyarul/z02), never in the repository.
"""

import collections
import glob
import hashlib
import json
import os
import random
import re
import subprocess
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

os.environ["CUDA_VISIBLE_DEVICES"] = ""  # before torch: the workstation's graphics card is not for this project
import numpy as np
import torch

import core

HERE = Path(__file__).parent
APP = HERE.parent.parent / "app"
LAB = Path(os.environ.get("PRON_LAB", Path.home() / ".cache/magyarul/z02"))
DATA, OUT = LAB / "data", LAB / "results"
MODELS = ["letters", "phones"]
WORKERS = 4
RARE = ["ty", "gy", "ny", "s", "sz", *sorted(core.VOWELS)]
NATIVE_ACCENTS = {"", "budapesti", "Normál", "Nincs", "Nincs akcentusom"}  # of what the speakers wrote about themselves


def read_json(path):
    return json.loads(Path(path).read_text())


def write_lines(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows))


def read_lines(path):
    return [json.loads(line) for line in path.read_text().splitlines()]


def audio_id(text):
    return hashlib.sha1(text.strip().encode()).hexdigest()[:20]


# --- which recordings ---------------------------------------------------------------------------------------------


def names(text):
    """Words with a capital inside a sentence: names, often foreign, not read by the rules of spelling."""
    words = re.sub(r"[^\w\s]|_", " ", text).split()
    return [k for k, w in enumerate(words) if w[0].isupper() and k > 0 or w[1:] != w[1:].lower()]


def cover(rows, target, fill, per_speaker):
    """Rows, in their (shuffled) order, until every rare sound has `target` places to judge; then on to `fill` rows."""
    have, by, out, later = collections.Counter(), collections.Counter(), [], []
    for r in rows:
        words = core.sounds(r["text"])
        if not words:
            continue
        found = collections.Counter(words[w][i][0] for w, i in core.scorable(words) if w not in r["names"])
        useful = any(have[s] < target and found[s] for s in RARE)
        if by[r["speaker"]] >= per_speaker or not useful:
            later.append(r)
            continue
        out.append(r)
        have += found
        by[r["speaker"]] += 1
    for r in later:
        if len(out) >= fill:
            break
        if by[r["speaker"]] < per_speaker:
            out.append(r)
            by[r["speaker"]] += 1
    print(r["set"], len(out), "clips,", len(by), "speakers;", dict(sorted(have.items())))
    return out


def pairs():
    listed = read_json(HERE / "pairs.json")
    for name in listed["drills"]:
        text = (APP / f"content/drills/{name}.yaml").read_text()
        for a, b in re.findall(r"\[\{ hu: (\w+),.*?\{ hu: (\w+),", text):
            yield a, b
    yield from map(tuple, listed["buy"])


def choose():
    import pyarrow.parquet as parquet

    shuffle = random.Random(188).shuffle
    clips = []

    # FLEURS, test and train splits: neither model has seen it. It names no speakers, so each clip counts as its own.
    rows = []
    for line in [x for split in ("test", "train") for x in (DATA / f"fleurs-{split}.tsv").read_text().splitlines()]:
        _, file, raw, *_ = line.split("\t")
        rows.append({"set": "fleurs", "file": f"fleurs/{file}", "speaker": file, "text": raw, "names": names(raw)})
    shuffle(rows)
    clips += cover(rows, 150, 300, 1)

    # Common Voice 17, test and train splits. Clips numbered above 26 million are newer than Common Voice 6.1
    # (December 2020), which trained the letter model.
    rows, files = [], sorted(glob.glob(str(DATA / "cv17/*.parquet")))
    for file in files:
        for r in parquet.read_table(file, columns=["client_id", "path", "sentence", "up_votes", "down_votes", "accent"]).to_pylist():
            name = Path(r["path"]).name
            if int(re.search(r"\d+", name)[0]) < 26_000_000 or r["down_votes"] or r["up_votes"] < 2 or (r["accent"] or "") not in NATIVE_ACCENTS:
                continue
            speaker = hashlib.sha1(r["client_id"].encode()).hexdigest()[:8]
            rows.append({"set": "cv", "file": f"cv/{name}", "speaker": speaker, "text": r["sentence"], "names": names(r["sentence"])})
    shuffle(rows)
    chosen = cover(rows, 150, 400, 4)
    clips += chosen
    wanted = {Path(r["file"]).name for r in chosen}
    (DATA / "cv").mkdir(exist_ok=True)
    for file in files:
        for r in parquet.read_table(file, columns=["path", "audio"]).to_pylist():
            if (name := Path(r["path"]).name) in wanted:
                (DATA / "cv" / name).write_bytes(r["audio"]["bytes"])

    manifest = read_json(APP / "audio-manifest.json")
    voices = {(entry["text"], f["voice"]): f for entry in manifest.values() for f in entry["files"]}
    # Wikimedia Commons: single words. One person recorded nearly all of them; the others are too few to count.
    rows = [{"set": "commons", "file": f"clips/commons/{audio_id(text)}.mp3", "speaker": f["author"], "text": text, "names": []}
            for (text, voice), f in sorted(voices.items()) if voice == "commons" and f["author"] == "Panda10" and " " not in text]
    rows = [r for r in rows if (DATA / r["file"]).exists()]
    shuffle(rows)
    in_pairs = {w for pair in pairs() for w in pair}
    word_clips = cover(rows, 150, 0, 10**9)
    have = {r["file"] for r in word_clips}
    clips += word_clips + [r for r in rows if r["text"] in in_pairs and r["file"] not in have]

    # ElevenLabs: the words of the pairs, in six voices. "listen": the course's own check doubts the clip.
    for word in sorted(in_pairs | {slip for _, slip in read_json(HERE / "pairs.json")["slips"]}):
        for voice in ["f", "m", "f2", "m2", "f3", "m3"]:
            for file in (f"bought/{voice}/{audio_id(word)}.mp3", f"clips/{voice}/{audio_id(word)}.mp3"):
                if (DATA / file).exists():
                    if file.startswith("clips") and voices[(word, voice)].get("qa") != "pass":
                        break
                    clips.append({"set": "tts", "file": file, "speaker": voice, "text": word, "names": []})
                    break
    print(collections.Counter(c["set"] for c in clips))
    write_lines(OUT / "clips.jsonl", clips)


# --- the models ----------------------------------------------------------------------------------------------------


def load_audio(file):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(file), "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32)


def load_model(name):
    from transformers import Wav2Vec2ForCTC

    return Wav2Vec2ForCTC.from_pretrained(LAB / "hf" / name).eval()


def hear(model, audio):
    x = torch.from_numpy((audio - audio.mean()) / np.sqrt(audio.var() + 1e-7))[None]
    with torch.inference_mode():
        return torch.log_softmax(model(x).logits[0], -1).numpy()


def heard_path(name, clip):
    return OUT / name / (clip["file"].replace("/", "_") + ".npy")


def listen_part(job):
    name, clips = job
    torch.set_num_threads(1)
    model = load_model(name)
    for clip in clips:
        path = heard_path(name, clip)
        if not path.exists():
            part = path.with_suffix(".part.npy")  # renamed when whole, so a stopped run can be carried on
            np.save(part, hear(model, load_audio(DATA / clip["file"])).astype(np.float16))
            part.replace(path)


def listen(names=MODELS):
    clips = read_lines(OUT / "clips.jsonl")
    for name in names:
        (OUT / name).mkdir(parents=True, exist_ok=True)
        start = time.time()
        with ProcessPoolExecutor(WORKERS) as pool:
            list(pool.map(listen_part, [(name, clips[k::WORKERS]) for k in range(WORKERS)]))
        print(name, len(clips), "clips", round(time.time() - start), "s", flush=True)


# --- judging -------------------------------------------------------------------------------------------------------


def judge(clip, expected, places, heard, vocab, loud):
    """What the models make of each (word, position) in `places` when `expected` should have been said."""
    rows = [{"sound": expected[w][i][0], "word": "".join(s for s, _ in expected[w])} for w, i in places]
    targets, where = [], []
    for k, (w, i) in enumerate(places):
        for c in core.candidates(expected[w][i][0]):
            targets.append(core.tokens(core.swap(expected, w, i, c), vocab["letters"], "letters"))
            where.append((k, c))
    for (k, c), score in zip(where, core.ctc_scores(heard["letters"], targets) if targets else []):
        rows[k].setdefault("letters", {})[c] = round(float(score), 3)
    for name in MODELS:
        lengths = core.durations(heard[name], expected, vocab[name], name, loud)
        flat = np.concatenate(lengths)
        for row, (w, i) in zip(rows, places):
            own = lengths[w][i]
            row[f"length_{name}"] = round(float(np.log(own / ((flat.sum() - own) / max(1, len(flat) - 1)))), 3)
    logp = heard["phones"]
    frames = core.confidence_frames(logp, core.tokens(expected, vocab["phones"], "phones"))
    start = np.cumsum([0, *map(len, expected)])
    for row, (w, i) in zip(rows, places):
        mean = logp[frames[start[w] + i]].mean(0)
        row["confidence"] = {c: round(float(mean[vocab["phones"][core.PHONES[c]]]), 3) for c in core.candidates(row["sound"])}
    return rows


def score_part(clips):
    torch.set_num_threads(1)
    vocab = {name: read_json(LAB / "hf" / name / "vocab.json") for name in MODELS}
    partners = collections.defaultdict(set)
    for a, b in pairs():
        partners[a].add(b)
        partners[b].add(a)
    slips = collections.defaultdict(set)
    for word, slip in read_json(HERE / "pairs.json")["slips"]:
        slips[slip].add(word)
    partners, slips = dict(partners), dict(slips)  # so that looking a word up does not add it
    out = []
    for clip in clips:
        heard = {name: np.load(heard_path(name, clip)).astype(np.float64) for name in MODELS}
        loud = core.loud_frames(load_audio(DATA / clip["file"]), len(heard["letters"]))
        said = core.sounds(clip["text"])
        if sum(map(len, said)) == 1:
            continue  # the name of a letter: nothing to compare its length with, and `s` is called "es"
        places = [p for p in core.scorable(said) if p[0] not in clip["names"]]
        plain = [p for p in places if said[p[0]][p[1]][0] in "gdtn"]
        places = [p for p in places if p not in plain] + random.Random(clip["file"]).sample(plain, min(2, len(plain)))
        base = {"set": clip["set"], "file": clip["file"], "speaker": clip["speaker"], "said": clip["text"]}
        for row, (w, i) in zip(judge(clip, said, places, heard, vocab, loud), places):
            if clip["text"] not in slips:
                out.append({**base, "kind": "right", "actual": said[w][i][0], **row})
        if clip["set"] in ("tts", "commons"):
            for other in sorted(partners.get(clip["text"], set()) | slips.get(clip["text"], set())):
                [expected] = core.sounds(other)
                differ = [i for i, (x, y) in enumerate(zip(expected, said[0])) if x != y]
                if len(expected) != len(said[0]) or len(differ) != 1:
                    continue
                [row] = judge(clip, [expected], [(0, differ[0])], heard, vocab, loud)
                out.append({**base, "kind": "slip" if other in slips.get(clip["text"], ()) else "wrong", "actual": said[0][differ[0]][0], **row})
    return out


def score():
    clips = read_lines(OUT / "clips.jsonl")
    with ProcessPoolExecutor(WORKERS) as pool:
        parts = pool.map(score_part, [clips[k :: WORKERS * 4] for k in range(WORKERS * 4)])
        rows = [r for part in parts for r in part]
    judged = {r["file"] for r in rows if r["kind"] == "right"}
    slips = {slip for _, slip in read_json(HERE / "pairs.json")["slips"]}
    lost = [c["file"] for c in clips if c["set"] == "tts" and c["text"] not in slips and c["file"] not in judged]
    assert not lost, f"correct clips that were not judged: {lost[:5]}"
    write_lines(OUT / "scores.jsonl", rows)
    print(len(rows), collections.Counter((r["set"], r["kind"]) for r in rows))


def seconds():
    clips = read_lines(OUT / "clips.jsonl")
    vocab = {name: read_json(LAB / "hf" / name / "vocab.json") for name in MODELS}
    for threads in (1, 4):
        torch.set_num_threads(threads)
        for name in MODELS:
            model = load_model(name)
            for kind in ("commons", "tts", "cv", "fleurs"):
                took, lengths = [], []
                for clip in [c for c in clips if c["set"] == kind][:11]:
                    start = time.perf_counter()
                    audio = load_audio(DATA / clip["file"])
                    logp = hear(model, audio)
                    said = core.sounds(clip["text"])
                    w, i = next(core.scorable(said))
                    core.ctc_scores(logp, [core.tokens(core.swap(said, w, i, c), vocab[name], name) for c in core.candidates(said[w][i][0])])
                    core.durations(logp, said, vocab[name], name, core.loud_frames(audio, len(logp)))
                    took.append(time.perf_counter() - start)
                    lengths.append(len(audio) / 16000)
                print(f"{name}, {threads} thread(s), {kind}: median {np.median(took[1:]):.2f} s for clips of {np.median(lengths[1:]):.1f} s", flush=True)


def limits():
    """From correct human speech only: the threshold of each recommended sound, and how far the models' own reading of a
    correct single word may be from the word (98% of the Commons recordings)."""
    import report

    rows = [r for r in read_lines(OUT / "scores.jsonl") if r["kind"] == "right" and r["set"] != "tts"]
    methods = {s: "confidence" if s in ("s", "sz") else "letters" for s in report.RECOMMENDED}
    out = {"findings": "docs/pron-lab/findings-2026-12-29.md", "limits": {}, "closeness": {}}
    for s, method in methods.items():
        out["limits"][s] = round(report.threshold([report.value(r, method) for r in rows if r["sound"] == s], method), 2) + 0.0
    for name in MODELS:
        vocab = read_json(LAB / "hf" / name / "vocab.json")
        far = []
        for clip in read_lines(OUT / "clips.jsonl"):
            words = core.sounds(clip["text"])
            if clip["set"] == "commons" and words and len(words[0]) > 1:
                far.append(core.unlike(np.load(heard_path(name, clip)), [core.tokens(words, vocab, name)]))
        out["closeness"][name] = round(float(np.quantile(far, 0.98)), 2)
    (HERE.parent.parent / "services/pron/limits.json").write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n")
    print(out)


def site():
    """The decision exactly as the site's service makes it (services/pron), on the saved output of the models."""
    from report import show

    rule = read_json(HERE.parent.parent / "services/pron/limits.json")
    vocab = {name: read_json(LAB / "hf" / name / "vocab.json") for name in MODELS}
    clips = read_lines(OUT / "clips.jsonl")

    def decide(clip, words, w, i):
        sound = words[w][i][0]
        kind = "phones" if sound in ("s", "sz") else "letters"
        return core.heard_instead(np.load(heard_path(kind, clip)).astype(np.float32), vocab[kind], kind, words, w, i, rule["limits"][sound], rule["closeness"][kind])

    print("Single words: a remark names the sound that was really said\n\n| Expected | Remark on correct human words | Remark on wrong clips | Remark on another word altogether |\n|---|---|---|---|")
    single = [(c, core.sounds(c["text"])) for c in clips if c["set"] in ("commons", "tts") and " " not in c["text"]]
    single = [(c, w) for c, w in single if w and len(w) == 1 and len(w[0]) > 1]
    human = [(c, w) for c, w in single if c["set"] == "commons"]
    shuffled = random.Random(189).sample(human, len(human))
    said = {(c["speaker"], c["text"]): c for c, _ in single}
    listed = {p for pair in pairs() for p in (pair, pair[::-1])}
    for sound in rule["limits"]:
        places = [(c, w, i) for c, w in human for _, i in core.scorable(w) if w[0][i][0] == sound]
        right = [decide(c, w, 0, i) is not None for c, w, i in places]
        # the clip of another word whose sound was not chosen by us: silence and nonsense are like this
        other = [decide(shuffled[k % len(shuffled)][0], w, 0, i) is not None for k, (c, w, i) in enumerate(places) if shuffled[k % len(shuffled)][0]["text"] != c["text"]]
        wrong = []
        for expected, actual in sorted(listed):
            place = core.place_in_word(expected, actual)
            if place and place[0][0][place[1]][0] == sound and place[2] in core.RIVALS[sound]:
                words, i, rival = place
                wrong += [decide(c, words, 0, i) == rival for (voice, text), c in said.items() if text == actual and voice != "Panda10"]
        print(f"| `{sound}` | {show((sum(right), len(right)), 1)} | {show((sum(wrong), len(wrong)), 1)} | {show((sum(other), len(other)), 1)} |")

    print("\nHuman recordings alone, default list\n\n| Expected | Remark on correct words | ... on correct sentences | Caught: the other word said | Caught: correct words against a wrong text | Caught: correct sentences against a wrong text |\n|---|---|---|---|---|---|")
    for contrast in (("e", "é"), ("s", "sz")):
        spoken = {"words": [(c, w, 0, i) for c, w in human for _, i in core.scorable(w) if w[0][i][0] in contrast], "sentences": []}
        for clip in clips:
            if clip["set"] in ("cv", "fleurs") and (place := core.place_in_sentence(clip["text"], [contrast])):
                spoken["sentences"].append((clip, *place))
        for sound, other in (contrast, contrast[::-1]):
            cells = []
            for places in spoken.values():
                mine = [decide(*p) is not None for p in places if p[1][p[2]][p[3]][0] == sound]
                cells.append(show((sum(mine), len(mine)), 1))
            pairs_said = []
            for expected, actual in sorted(listed):
                place = core.place_in_word(expected, actual)
                if place and place[0][0][place[1]][0] == sound and place[2] == other and ("Panda10", actual) in said:
                    pairs_said.append(decide(said["Panda10", actual], place[0], 0, place[1]) == other)
            cells.append(show((sum(pairs_said), len(pairs_said)), 1))
            for places in spoken.values():
                # the recording is right and the text is wrong: `sound` is asked for where `other` was said
                got = [decide(c, core.swap(words, w, i, sound), w, i) == other for c, words, w, i in places if words[w][i][0] == other]
                cells.append(show((sum(got), len(got)), 1))
            print(f"| `{sound}` | " + " | ".join(cells) + " |")

    print("\nCorrect bought clips, default list: remark, and on which words\n")
    for sound, other in (("e", "é"), ("é", "e"), ("s", "sz"), ("sz", "s")):
        words = {(expected, place[2]): place for expected, actual in listed if (place := core.place_in_word(expected, actual))}
        words = {expected: place for (expected, rival), place in words.items() if place[0][0][place[1]][0] == sound and rival == other}
        got = [(text, decide(c, words[text][0], 0, words[text][1]) == other) for (voice, text), c in said.items() if text in words and voice != "Panda10"]
        print(f"- `{sound}`: {show((sum(hit for _, hit in got), len(got)), 1)}", dict(collections.Counter(text for text, hit in got if hit)))

    for contrasts in ([("e", "é")], [("e", "é"), ("s", "sz")]):
        print("\nSentences: the one sound the text itself chooses, with", " and ".join("/".join(c) for c in contrasts), "in the list\n")
        asked, flagged = collections.Counter(), collections.Counter()
        for clip in clips:
            place = clip["set"] in ("cv", "fleurs") and core.place_in_sentence(clip["text"], contrasts)
            if place:
                words, w, i = place
                asked[words[w][i][0]] += 1
                flagged[words[w][i][0]] += decide(clip, words, w, i) is not None
        for sound, n in sorted(asked.items()):
            print(f"- `{sound}`: remark on correct speech {show((flagged[sound], n), 1)}")
        print("- all:", show((flagged.total(), asked.total()), 1))


if __name__ == "__main__":
    command = sys.argv[1] if len(sys.argv) > 1 else ""
    if command == "report":
        import report

        report.main(read_lines(OUT / "clips.jsonl"), read_lines(OUT / "scores.jsonl"))
    elif command in ("choose", "listen", "score", "limits", "site", "time"):
        {"choose": choose, "listen": listen, "score": score, "limits": limits, "site": site, "time": seconds}[command]()
    else:
        sys.exit(__doc__)
