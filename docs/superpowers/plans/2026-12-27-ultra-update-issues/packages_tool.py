#!/usr/bin/env python3
"""Shared loader for packages.tsv: validates the dependency graph, computes waves,
and renders the work-package tables for the master plan.

    python3 -I packages_tool.py check          # validate ids, deps, cycles; print counts and waves
    python3 -I packages_tool.py plan-tables    # print the markdown tables for section 9 of the plan
"""
import csv
import pathlib
import sys

HERE = pathlib.Path(__file__).parent

PHASES = {
    "G": (0, "Phase 0: groundwork"),
    "W": (1, "Phase 1: word engine"),
    "R": (2, "Phase 2: reading and listening"),
    "P": (3, "Phase 3: practice"),
    "S": (4, "Phase 4: speaking and writing"),
    "E": (5, "Phase 5: exams"),
    "X": (6, "Phase 6: reach, trust and scale"),
    "Z": (7, "Stretch: after the last release"),
}
MODEL_LABEL = {"sonnet": "Sonnet", "opus": "Opus"}


def phase_key(pid):
    """L0..L6 are the release packages of phases 0..6."""
    if pid[0] == "L":
        return next(k for k, v in PHASES.items() if v[0] == int(pid[1:]))
    return pid[0]


def load():
    rows = list(csv.DictReader((HERE / "packages.tsv").open(encoding="utf-8"), delimiter="\t"))
    pkgs = {}
    for r in rows:
        r["deps"] = [d for d in r["deps"].split(",") if d]
        r["flags"] = [f for f in (r["flags"] or "").split(",") if f]
        r["phase"] = phase_key(r["id"])
        assert r["id"] not in pkgs, f"duplicate id {r['id']}"
        pkgs[r["id"]] = r
    for p in pkgs.values():
        for d in p["deps"]:
            assert d in pkgs, f"{p['id']} depends on unknown {d}"
        assert p["size"] in "SML" and p["model"] in MODEL_LABEL, p["id"]
    return pkgs


def waves(pkgs):
    """Topological levels: a package's wave is 1 + the highest wave among its dependencies."""
    level, visiting = {}, set()

    def visit(pid):
        if pid in level:
            return level[pid]
        assert pid not in visiting, f"dependency cycle through {pid}"
        visiting.add(pid)
        level[pid] = 1 + max((visit(d) for d in pkgs[pid]["deps"]), default=0)
        visiting.discard(pid)
        return level[pid]

    for pid in pkgs:
        visit(pid)
    return level


def plan_tables(pkgs):
    out = []
    for key, (_, name) in PHASES.items():
        out.append(f"### {name}\n")
        out.append("| ID | Package | Depends on | Size | Model | Notes |")
        out.append("|---|---|---|---|---|---|")
        for p in pkgs.values():
            if p["phase"] != key:
                continue
            deps = ", ".join(p["deps"]) or "none"
            notes = ", ".join(f.replace("needs-jaypaul", "needs Jaypaul") for f in p["flags"])
            out.append(f"| {p['id']} | {p['title']} | {deps} | {p['size']} | {MODEL_LABEL[p['model']]} | {notes} |")
        out.append("")
    return "\n".join(out)


if __name__ == "__main__":
    pkgs = load()
    lv = waves(pkgs)
    cmd = sys.argv[1] if len(sys.argv) > 1 else "check"
    if cmd == "plan-tables":
        print(plan_tables(pkgs))
    else:
        by_phase = {}
        for p in pkgs.values():
            by_phase.setdefault(p["phase"], []).append(p["id"])
        print("packages:", len(pkgs))
        for k, ids in by_phase.items():
            print(f"  {PHASES[k][1]}: {len(ids)}")
        for w in range(1, max(lv.values()) + 1):
            print(f"wave {w}: " + " ".join(i for i in pkgs if lv[i] == w))
