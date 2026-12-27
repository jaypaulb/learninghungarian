#!/usr/bin/env python3
"""Create the ultra-update epic, its phase issues and one issue per work package on GitHub,
then link them as sub-issues and "blocked by" dependencies.

    python3 -I file_issues.py render --plan-url <url>     # write every body to out/ and check sizes; changes nothing
    python3 -I file_issues.py create --plan-url <url>     # create or update on GitHub; safe to run again

State is kept in issue-map.json, so a second run only does what is missing.
Needs `gh`, signed in with rights to create issues.
"""
import argparse
import json
import pathlib
import re
import subprocess
import sys
import time

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from packages_tool import PHASES, MODEL_LABEL, load, waves  # noqa: E402

REPO = "jaypaulb/learninghungarian"
HERE = pathlib.Path(__file__).parent
MAP_FILE = HERE / "issue-map.json"
SIZE_WORDS = {"S": "S (under a day)", "M": "M (one to two days)", "L": "L (several days or a content batch)"}
PHASE_GOALS = {
    "G": "Fix the live defects found while planning, give build agents a working setup and test stack, and lay the shared foundations: the app shell, the event log, the audio store, AI routing with a budget, analytics and search.",
    "W": "Build the word engine: the dictionary from Wiktionary, levels, the tap-any-word popover, word pages with tables and audio, the known-words record and content checks.",
    "R": "Build the story library: the story format with a real level check, the reader, sentence audio, the native review queue, and about 180 stories and 30 dialogues written in waves after a pilot.",
    "P": "Build practice: the FSRS scheduler, the learner skill model, drill banks, the grammar guide's 80 topics, the placement test and the Today session.",
    "S": "Build speaking and writing with AI: spoken replies, the explain-this tutor, conversation scenarios and the writing lab.",
    "E": "Build exam preparation: checked exam facts, a timed exam engine, the cultural knowledge exam track, nine ECL-format mock exams and a study planner.",
    "X": "Make it reach people and last: the installable offline app, progress and habit pages, exports, passkeys, backups and monitoring, lesson links, the accessibility audit and the launch drafts.",
    "Z": "Packages for after the last release. Each says why it was left out of the main update and what must be true before it starts.",
}
LABELS = {
    "ultra-update": ("0f766e", "Part of the ultra update epic"),
    "epic": ("5319e7", "Tracks a group of issues"),
    "stretch": ("c5def5", "After the last release of the ultra update"),
    "schema": ("d93f0b", "Changes the database: merge one such package at a time"),
    "content": ("fbca04", "Writes Hungarian content: follows the content process"),
    "release": ("b60205", "Deploys to the live site: needs the owner's go-ahead"),
    "needs-jaypaul": ("e99695", "Needs a decision, a listen or an approval from the owner"),
    "size:S": ("ededed", "Under a day of agent work"),
    "size:M": ("ededed", "One to two days of agent work"),
    "size:L": ("ededed", "Several days or a content batch"),
    "model:sonnet": ("bfd4f2", "A Sonnet-level agent can do this"),
    "model:opus": ("bfd4f2", "Needs a stronger model's judgement"),
    **{f"phase-{n}": ("c2e0c6", f"Ultra update phase {n}") for n in range(7)},
}


def gh(method, path, payload=None):
    """Call the GitHub API through gh. Retries on rate limiting; raises on any other failure."""
    cmd = ["gh", "api", "-X", method, path, "-H", "X-GitHub-Api-Version: 2022-11-28"]
    if payload is not None:
        cmd += ["--input", "-"]
    for attempt in range(6):
        p = subprocess.run(cmd, input=json.dumps(payload) if payload is not None else None, capture_output=True, text=True)
        if p.returncode == 0:
            return json.loads(p.stdout) if p.stdout.strip() else {}
        err = (p.stderr + p.stdout).lower()
        if "rate limit" in err or "abuse" in err or "was submitted too quickly" in err:
            wait = 60 * (attempt + 1)
            print(f"  rate limited; waiting {wait}s", flush=True)
            time.sleep(wait)
            continue
        raise RuntimeError(f"{method} {path} failed: {p.stderr.strip() or p.stdout.strip()}")
    raise RuntimeError(f"{method} {path}: still rate limited after retries")


def load_specs():
    specs = {}
    for f in sorted((HERE / "specs").glob("*.md")):
        for block in re.split(r"^=== ", f.read_text(encoding="utf-8"), flags=re.M)[1:]:
            pid, _, body = block.partition("\n")
            pid = pid.strip()
            assert pid not in specs, f"duplicate spec {pid}"
            specs[pid] = body.strip()
    return specs


def phase_label(pkg):
    n = PHASES[pkg["phase"]][0]
    return "stretch" if n == 7 else f"phase-{n}"


def labels_for(pkg):
    out = ["ultra-update", phase_label(pkg), f"size:{pkg['size']}", f"model:{pkg['model']}"]
    out += [f for f in pkg["flags"] if f in LABELS and f not in out]
    return out


def ref(state, pid, pkgs=None):
    """'#123' once the issue exists, else the bare package id (used by `render`)."""
    n = state.get(pid, {}).get("number")
    return f"#{n}" if n else pid


def package_body(pid, pkgs, specs, state, plan_url, footer):
    p = pkgs[pid]
    blocks = [q for q in pkgs if pid in pkgs[q]["deps"]]
    lines = [
        f"> **Package {pid}** · {PHASES[p['phase']][1]} · Size {SIZE_WORDS[p['size']]} · Minimum model: {MODEL_LABEL[p['model']]}",
        f"> Part of the epic {ref(state, 'EPIC')}, in {ref(state, 'PHASE-' + p['phase'])}.",
    ]
    if p["deps"]:
        lines.append("> **Blocked by:** " + ", ".join(f"{ref(state, d)} ({d})" for d in p["deps"]) + ". Do not start until every one of these is closed.")
    else:
        lines.append("> **Blocked by:** nothing. This package can start now.")
    if blocks:
        lines.append("> **Blocks:** " + ", ".join(f"{ref(state, b)} ({b})" for b in blocks) + ".")
    notes = []
    if "schema" in p["flags"]:
        notes.append("changes the database, so only one such package is merged at a time")
    if "content" in p["flags"]:
        notes.append("writes Hungarian, so the content process applies in full")
    if "release" in p["flags"]:
        notes.append("deploys to the live site and needs the owner's go-ahead")
    elif "needs-jaypaul" in p["flags"]:
        notes.append("needs a decision or approval from the owner, as described below")
    if "stretch" in p["flags"]:
        notes.append("a stretch package, for after the last release")
    if notes:
        lines.append("> **Notes:** " + "; ".join(notes) + ".")
    lines.append(f"> **Master plan:** {plan_url}")
    return "\n".join(lines) + "\n\n" + specs[pid] + "\n\n" + footer


def phase_body(key, pkgs, state, plan_url):
    name = PHASES[key][1]
    mine = [p for p in pkgs.values() if p["phase"] == key]
    out = [f"> Part of the epic {ref(state, 'EPIC')}. **Master plan:** {plan_url}", "", PHASE_GOALS[key], "", "## Packages", ""]
    for p in mine:
        flags = ", ".join(f.replace("needs-jaypaul", "needs Jaypaul") for f in p["flags"])
        out.append(f"- [ ] {ref(state, p['id'])} **{p['id']}** {p['title']} · {p['size']} · {MODEL_LABEL[p['model']]}" + (f" · {flags}" if flags else ""))
    out += ["", "## Order inside this phase", "", "An arrow means \"must be finished before\". Packages from other phases are shown in grey.", "", "```mermaid", "flowchart LR"]
    ids = {p["id"] for p in mine}
    outside = set()
    for p in mine:
        for d in p["deps"]:
            if d not in ids:
                outside.add(d)
            out.append(f"  {d} --> {p['id']}")
    for o in sorted(outside):
        out.append(f"  style {o} fill:#eee,stroke:#bbb,color:#666")
    out += ["```", ""]
    if key != "Z":
        out.append("The phase ends with its release package, which needs the owner's go-ahead. Content batches still in progress do not hold a release back: they ship with the next one.")
    else:
        out.append("None of these starts before the phase 6 release.")
    return "\n".join(out)


def epic_body(pkgs, state, plan_url, folder_url):
    lv = waves(pkgs)
    main = [p for p in pkgs.values() if p["phase"] != "Z"]
    out = [
        "Make magyarul.nyolc.cc the place to learn Hungarian for free: keep the course as the spine and join to it a graded story library, a learner dictionary, a grammar guide with drills, targeted practice, speaking and writing with AI feedback, preparation for the exams residents actually face, and an installable offline app.",
        "",
        f"**Master plan** (read this first): {plan_url}",
        f"**Package sources** (the specs these issues were made from, and the dependency list): {folder_url}",
        "",
        f"{len(pkgs)} packages: {len(main)} in seven phases, each ending in a release, and {len(pkgs) - len(main)} stretch packages for afterwards. The plan was reviewed twice by two other models; its section 16 lists every finding and what was done.",
        "",
        "## Phases",
        "",
    ]
    for key in PHASES:
        count = sum(1 for p in pkgs.values() if p["phase"] == key)
        out.append(f"- [ ] {ref(state, 'PHASE-' + key)} **{PHASES[key][1]}** ({count} packages)")
    out += [
        "",
        "```mermaid",
        "flowchart LR",
        "  P0[Phase 0 Groundwork] --> P1[Phase 1 Word engine]",
        "  P1 --> P2[Phase 2 Reading and listening]",
        "  P1 --> P3[Phase 3 Practice]",
        "  P2 --> P3",
        "  P0 --> P4[Phase 4 Speaking and writing]",
        "  P3 --> P4",
        "  P2 --> P5[Phase 5 Exams]",
        "  P4 --> P5",
        "  P5 --> P6[Phase 6 Reach, trust, scale]",
        "  P5 -. exam research only .-> P2",
        "```",
        "",
        "## How to run this",
        "",
        "0. **Merge the plan pull request #85 first.** It puts the master plan, the package list and the reader prototypes on `main`, where the packages expect to find them.",
        f"1. **Start with {ref(state, 'G01')} (G01), alone.** It creates the handbook, the setup script and the test stack that every other package uses.",
        "2. **Then work by waves.** Every package in a wave can run at the same time as the others in it, once the packages it is blocked by are closed. Each issue lists what blocks it; GitHub shows the same under \"Blocked by\".",
        "3. **One package, one agent, one worktree, one pull request.** The rules are at the bottom of every issue.",
        "4. **Packages labelled `schema` are merged one at a time,** because each adds a database migration.",
        "5. **Packages labelled `content` write Hungarian** and follow the content process: machine checks, review by two other models, honest status labels.",
        "6. **Packages labelled `model:opus` need a stronger model.** The rest are written for a Sonnet-level agent.",
        "7. **Build agents never deploy.** Each phase ends with a release package that needs the owner's go-ahead.",
        "",
        "## Waves",
        "",
    ]
    for w in range(1, max(lv.values()) + 1):
        ids = [i for i in pkgs if lv[i] == w]
        out.append(f"- **Wave {w}:** " + ", ".join(f"{ref(state, i)} {i}" for i in ids))
    out += ["", "## Waiting for the owner", "", "None of these blocks another package except the releases. Each issue states its default.", ""]
    for p in pkgs.values():
        if "needs-jaypaul" in p["flags"] and "release" not in p["flags"]:
            out.append(f"- {ref(state, p['id'])} **{p['id']}** {p['title']}")
    out.append("- Every release package (L0 to L6): approval to change the live site.")
    out += [
        "- Decisions with no package of their own, listed in section 15 of the plan: whether the AI features get a monthly budget or may use the production host's graphics cards; who the native reviewers are; a shorter domain; what to do with the old Jekyll site.",
        "",
        "## Defects found while planning, and where they are fixed",
        "",
        f"- The live tutor answers with test text because no AI provider is configured: {ref(state, 'G03')} (G03).",
        f"- The site says B2 is what the residency exam asks for; official pages name no language level: {ref(state, 'G04')} (G04).",
        f"- The documented way to run the browser tests cannot work, and parallel agents would collide: {ref(state, 'G01')} (G01).",
        f"- A spoken answer is counted twice, and the account export leaves out AI usage: {ref(state, 'G06')} (G06).",
        f"- Adding any new content folder would stop the container from starting: {ref(state, 'G05')} (G05).",
        f"- Audio in git will not scale: {ref(state, 'G10')} (G10).",
        f"- The tutor treats every learner as A1: {ref(state, 'S02')} (S02).",
        f"- `LICENSE` names GitHub as the copyright holder: {ref(state, 'G16')} (G16).",
    ]
    return "\n".join(out)


def build_all(pkgs, specs, state, plan_url, folder_url):
    footer = (HERE / "footer.md").read_text(encoding="utf-8").strip()
    items = {"EPIC": ("Epic: Magyarul ultra update, the place to learn Hungarian for free", epic_body(pkgs, state, plan_url, folder_url), ["ultra-update", "epic"])}
    for key in PHASES:
        n = PHASES[key][0]
        label = "stretch" if n == 7 else f"phase-{n}"
        items["PHASE-" + key] = (f"{PHASES[key][1][0].upper() + PHASES[key][1][1:]} (ultra update)", phase_body(key, pkgs, state, plan_url), ["ultra-update", "epic", label])
    for pid, p in pkgs.items():
        items[pid] = (f"{pid}: {p['title']}", package_body(pid, pkgs, specs, state, plan_url, footer), labels_for(p))
    return items


def save(state):
    MAP_FILE.write_text(json.dumps(state, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["render", "create"])
    ap.add_argument("--plan-url", required=True)
    ap.add_argument("--folder-url", default="")
    ap.add_argument("--pause", type=float, default=1.2, help="seconds between write requests")
    a = ap.parse_args()

    pkgs, specs = load(), load_specs()
    missing = [p for p in pkgs if p not in specs]
    extra = [s for s in specs if s not in pkgs]
    assert not missing and not extra, f"specs missing for {missing}; specs with no package {extra}"
    waves(pkgs)  # raises on a cycle
    state = json.loads(MAP_FILE.read_text(encoding="utf-8")) if MAP_FILE.exists() else {}

    if a.mode == "render":
        out = HERE / "out"
        out.mkdir(exist_ok=True)
        items = build_all(pkgs, specs, state, a.plan_url, a.folder_url)
        worst = max(items.items(), key=lambda kv: len(kv[1][1]))
        for key, (title, body, labels) in items.items():
            (out / f"{key}.md").write_text(f"# {title}\n\nLabels: {', '.join(labels)}\n\n{body}\n", encoding="utf-8")
            assert len(body) < 65000, f"{key} body is {len(body)} characters, over GitHub's limit"
        deps = sum(len(p["deps"]) for p in pkgs.values())
        print(f"rendered {len(items)} issues to {out}; longest body {worst[0]} at {len(worst[1][1])} characters; {deps} blocked-by links")
        return

    def pause():
        time.sleep(a.pause)

    # 1. labels
    have = {l["name"] for l in gh("GET", f"repos/{REPO}/labels?per_page=100")}
    for name, (color, desc) in LABELS.items():
        if name not in have:
            gh("POST", f"repos/{REPO}/labels", {"name": name, "color": color, "description": desc})
            pause()
    print("labels ready", flush=True)

    # 2. create every issue with a placeholder body, in a stable order
    order = ["EPIC"] + ["PHASE-" + k for k in PHASES] + list(pkgs)
    items = build_all(pkgs, specs, state, a.plan_url, a.folder_url)
    for key in order:
        if key in state:
            continue
        title, _, labels = items[key]
        r = gh("POST", f"repos/{REPO}/issues", {"title": title, "body": "This issue is being written. Its full text follows in a moment.", "labels": labels})
        state[key] = {"number": r["number"], "id": r["id"], "url": r["html_url"]}
        save(state)
        print(f"created {key} -> #{r['number']}", flush=True)
        pause()

    # 3. final bodies, now that every number is known
    items = build_all(pkgs, specs, state, a.plan_url, a.folder_url)
    for key in order:
        title, body, labels = items[key]
        if state[key].get("body_len") == len(body) and state[key].get("plan_url") == a.plan_url:
            continue
        gh("PATCH", f"repos/{REPO}/issues/{state[key]['number']}", {"title": title, "body": body, "labels": labels})
        state[key]["body_len"] = len(body)
        state[key]["plan_url"] = a.plan_url
        save(state)
        print(f"wrote body of {key}", flush=True)
        pause()

    # 4. sub-issues: phases under the epic, packages under their phase
    def link_sub(parent, child):
        mark = f"sub:{parent}"
        if state[child].get(mark):
            return
        try:
            gh("POST", f"repos/{REPO}/issues/{state[parent]['number']}/sub_issues", {"sub_issue_id": state[child]["id"]})
        except RuntimeError as e:
            if "already" not in str(e).lower() and "duplicate" not in str(e).lower():
                raise
        state[child][mark] = True
        save(state)
        pause()

    for k in PHASES:
        link_sub("EPIC", "PHASE-" + k)
    for pid, p in pkgs.items():
        link_sub("PHASE-" + p["phase"], pid)
    print("sub-issues linked", flush=True)

    # 5. blocked-by dependencies
    for pid, p in pkgs.items():
        done = state[pid].setdefault("blocked_by", [])
        for d in p["deps"]:
            if d in done:
                continue
            try:
                gh("POST", f"repos/{REPO}/issues/{state[pid]['number']}/dependencies/blocked_by", {"issue_id": state[d]["id"]})
            except RuntimeError as e:
                if "already" not in str(e).lower() and "exists" not in str(e).lower():
                    raise
            done.append(d)
            save(state)
            pause()
    print("dependencies linked", flush=True)
    print(f"done: epic {state['EPIC']['url']}")


if __name__ == "__main__":
    main()
