# Grammar guide pilot: eight topics

Package P11, issue #155, written on 2026-12-28 by one agent (Claude Opus 5.6). It measures what a page of `/grammar` costs and what the checks catch, before the other 72 are written. The procedure is in [content-authoring.md](content-authoring.md#grammar-guide-pages).

## What was made

| Page | Level | Drill |
|---|---|---|
| `vowel-harmony` | A1 | `drill-vowel-harmony` (P04) |
| `accusative` | A1 | `drill-accusative` (P04) |
| `in-or-on` | A2 | `drill-inessive-superessive` (P04) |
| `present-indefinite` | A1 | `drill-present-indefinite` (P05) |
| `present-definite` | A2 | `drill-present-definite` (P05) |
| `definite-or-indefinite` | A2 | `drill-definite-or-indefinite` (P05) |
| `past-tense` | A2 | `drill-past-indefinite` (P05) |
| `possessive-endings` | A2 | `drill-guide-possessive-endings`, new, 8 frames |

Four more small drills were written and reviewed as stand-ins for the verb pages. They were deleted when the drills of P05 arrived, before any release, so the counts below still include them. A page names one drill: `past-tense` has `drill-past-indefinite`, because its table shows the indefinite forms, and `drill-past-definite` is found on `/practice`.

## Time

The log has clock times for each phase, not for each topic: the eight pages and their drills were drafted and fixed as one batch. The last column is the phase divided by eight, not a measurement of a topic.

| Phase | Minutes | Per topic |
|---|---|---|
| Reading the issue, the guides and the lessons, setup | 4 | (once) |
| Drafting pages and drills | 4 | 0.5 |
| Codex, four rounds, with the fixes between them | 14 | 1.8 |
| Audio: generating, checking, buying again | 6 | 0.8 |

These are an agent's minutes, and some phases overlapped. They leave out waiting for a free machine, the import, the full verify, screenshots and this report, which together took longer than the writing. No person's reading time is included, because no native speaker has read the pages yet.

## Findings per gate

| Gate | Findings |
|---|---|
| Schema and `grammar:check` against the full dictionary | 0: every table form was right the first time |
| Drill fillers against the full dictionary | 0 |
| Author's own reading of the finished drill sentences | 3 frames changed: a subject of two names, where Hungarian allows a singular or a plural verb; two with fillers that made odd sentences |
| Codex, round 1 | 47 (14 errors, 33 questionable) |
| Codex, round 2 | 9 (1 error, 8 questionable) |
| Codex, round 3, changed rules only | 3 (3 errors) |
| Codex, round 4, changed passages only | 1 (questionable) |
| `content:qa` with the language service and the full dictionary | 0 errors |
| `audio:qa` | 10 of 350 clips flagged; 7 replaced by a new take |
| Looking at the pages at 390 and 1280 px | 2: endings broken after their hyphen, tables wider than the page (both fixed, below) |

The second model review was dropped by the owner's decision on 2026-12-28.

### Codex findings by topic

| Topic | Findings | Of these, errors |
|---|---|---|
| `vowel-harmony` | 5 | 0 |
| `accusative` | 5 | 2 |
| `in-or-on` | 4 | 1 |
| `possessive-endings` | 7 | 2 |
| `present-indefinite` | 7 | 1 |
| `present-definite` | 6 | 1 |
| `definite-or-indefinite` | 9 | 5 |
| `past-tense` | 6 | 2 |
| the five drills | 11 | 4 |
| **Total** | **60** | **18** |

### What kind of mistake

- **No finding was a wrong word form, a misspelling or a wrong translation.** Tables checked by the dictionary and short example sentences are the safe part.
- **Nearly every finding on a page was a rule stated too broadly**, or a common exception left out. "After a vowel, add -t" is false for `ló` (horse), `lovat`.
- **The worst one was a wrong explanation**, not a missing exception. The first drafts said that a verb takes definite endings when the speaker means a particular thing. What decides is the grammatical form of the object: `egy bizonyos könyvet keresek` (I am looking for a certain book) is indefinite.
- **Fixes bring new mistakes.** Rounds 2 and 3 found four errors, all in sentences that round 1 had led to or had passed over. One review is not enough.
- **In drills, "you" is the trap.** English does not say whether one person, several, or a polite "you" is meant, so two or three forms are right. Put `te`, `ti`, `neked` or "(plural)" in the frame.

## Audio

350 clips (two voices), bundle `grammar-pilot`. 3,338 characters were sent to ElevenLabs, new takes included, or about 420 a page. The master plan allows 77,000 for the whole guide; 80 pages at this rate need about 33,000. The paradigm tables are most of it.

Three clips passed no automatic check and wait for a listener: `Várom a buszt.` (I am waiting for the bus) in both voices and `Péter keres valamit.` (Péter is looking for something) in the female voice. A new take of each was heard the same way, so the transcriber is the likely fault.

## Fixed in the page itself

The pilot showed two faults of the page and not of the text. Both are fixed for the lessons too, and later authors need do nothing about them.

- **Wide tables.** A `forms` table has one row per word, so a verb with six persons has eight columns, and two of them were cut off even on a desktop. A table that does not fit is now shown as cards, one for each word, with every form under its person. Of the 83 tables in lessons and grammar pages, 16 did not fit a phone (9 of them in lessons) and 4 did not fit a desktop.
- **Endings.** A line no longer breaks between the hyphen and the ending of `-ban` (in).

## Recommendation

Go on with the other 72 pages, with these changes to the procedure:

1. **Review until a round finds no error, and plan for three rounds.** From the second round on, send only the changed pages.
2. **Batches of about eight related pages worked well.** The review compares the pages with each other, and three reviews can run side by side. Give rules about choosing (which case, which verb form) more care than paradigms: they had most of the errors.
3. **Have a native speaker read the rules of `definite-or-indefinite` first** when one is available. It is the page where the checks found most.
