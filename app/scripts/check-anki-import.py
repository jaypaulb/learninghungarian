"""Optional check with anki==26.11 in a venv. Run python -I scripts/check-anki-import.py <deck.txt> ..."""

import csv
import sys
from collections import Counter
from html import unescape
from pathlib import Path
from tempfile import TemporaryDirectory

from anki.collection import Collection
from anki.import_export_pb2 import ImportCsvRequest


def check(path, col):
    with path.open(encoding="utf-8") as file:
        rows = list(csv.reader((line for line in file if not line.startswith("#")), delimiter="\t"))
    meta = col.get_csv_metadata(str(path), None)
    log = col.import_csv(ImportCsvRequest(path=str(path), metadata=meta)).log
    notes = [col.get_note(i) for i in col.find_notes("")]
    decks = {col.decks.name(i) for i in col.db.list("select distinct did from cards")}
    level = path.stem.split("-")[-1]
    kind = "Course" if path.stem.startswith("course-") else "Dictionary"
    assert decks == {f"Magyarul::{kind}::{level}"}
    assert len(log.new) == len(notes) == len(rows) > 0
    assert all(n.note_type()["name"] == "Basic" for n in notes)
    assert list(meta.global_notetype.field_columns) == [1, 2] and meta.tags_column == 3
    expected = Counter((r[0], r[1], frozenset(["Magyarul", level, r[2]])) for r in rows)
    actual = Counter((unescape(n["Front"]), unescape(n["Back"]), frozenset(n.tags)) for n in notes)
    assert actual == expected, (path, (expected - actual).most_common(1), (actual - expected).most_common(1))
    sample = min(notes, key=lambda n: len(n["Back"]))
    print(path.name, len(notes), decks, "Basic 1→Front 2→Back 3→Tags", sample.fields, sample.tags)


if len(sys.argv) == 1:
    sys.exit(__doc__)
for filename in sys.argv[1:]:
    with TemporaryDirectory() as work:
        collection = Collection(str(Path(work) / "collection.anki2"))
        try:
            check(Path(filename).resolve(), collection)
        finally:
            collection.close()
