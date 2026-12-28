# Story pilot report

What it took to write the first ten graded stories with the procedure in [story-authoring.md](story-authoring.md), and what each check caught (package R08, issue #132, 28 December 2026). All ten are A1: the owner's two prototypes, four episodes of the `budapest` series and four single stories.

**Recommendation: go ahead with the batches, after the changes to the procedure [listed below](#recommendation).** The checks caught what they are built for. What they leave open is whether a native speaker finds the Hungarian natural: nobody has read it yet.

## The ten stories

Minutes are elapsed time of the authoring agent (Claude Opus 5.6). They are not a person's hours.

| Story | Series | Words | Writing | Tokens | Fixes after `stories:check`, own reading | Codex and its fixes | Minutes, without audio |
|---|---|---|---|---|---|---|---|
| `Az alma` | bedtime | 72 | 0.3 | 0.3 | 0.4 | 0.7 | 1.6 |
| `Hol a hold?` | bedtime | 119 | 0.5 | 0.4 | 0.7 | 1.2 | 2.7 |
| `Harmadik emelet` | budapest | 76 | 0.3 | 0.3 | 0.4 | 0.7 | 1.7 |
| `Két kenyér` | budapest | 82 | 0.3 | 0.3 | 0.5 | 0.8 | 1.9 |
| `Reggeli csiga` | budapest | 84 | 0.3 | 0.3 | 0.5 | 0.8 | 1.9 |
| `Hol van a megálló?` | budapest | 101 | 0.4 | 0.4 | 0.6 | 1.0 | 2.3 |
| `A szemüveg` | single | 74 | 0.3 | 0.3 | 0.4 | 0.7 | 1.7 |
| `Még egy kicsit?` | single | 89 | 0.3 | 0.3 | 0.5 | 0.9 | 2.0 |
| `A piros esernyő` | single | 98 | 0.4 | 0.3 | 0.5 | 1.0 | 2.2 |
| `Gábor siet` | single | 85 | 0.3 | 0.3 | 0.5 | 0.8 | 1.9 |
| **Total** | | **880** | **3.4** | **3.1** | **4.9** | **8.6** | **20.0** (**2.0** a story) |

*Hungarian titles in English, in order: The apple; Where is the moon?; Third floor; Two loaves of bread; A snail for breakfast; Where is the stop?; The glasses; A little more?; The red umbrella; Gábor is in a hurry.*

- **How the minutes were measured.** The stories were made side by side, not one after the other. Each stage was timed for all ten and shared out by the number of words, so a row is an estimate and only the totals are measured.
- **Not included:** waiting for other work on the machine (the tests before the start, the dictionary import and its pull request, the queue for heavy commands), and reading the documentation.
- **Audio** came on top, for all ten together: 2 minutes to generate 384 clips, 5 minutes to check them, and the new takes below.
- The two ported stories needed no plot, but the most annotation: they use grammar above A1.

## Findings per gate

| Gate | Findings | Accepted as real | What they were |
|---|---|---|---|
| `stories:check` (first run) | 20 errors | 17 | All 17 in the two ported stories: forms and words above A1. The owner's sentences stay, so they are declared in `newWords` and `newGrammar`. The other 3 asked for a clearer meaning of a word that was right |
| `content:qa` | 4 errors | 0 | Animal and splash sounds that the spelling check does not know, now excused for their files. No spelling mistake |
| Codex, round 1 | 61 | 44 | See below |
| Codex, round 2 (after the fixes) | 54 | 32 | Repeats of rejected points, finer points, and one mistake that a fix had brought in |
| Codex, round 3 (three stories rewritten in round 2) | 8 | 3 | One question that a fix had made ambiguous |
| Gemini | not run | – | By the owner's instruction of 2026-12-28 |
| `audio:qa` (384 clips, Whisper large-v3 first, ElevenLabs `scribe_v1` at the end) | 54 failed first | not counted: see below | 48 now pass, after a new take or with the better transcriber. 6 are left for a listener, all for the spelling of a name or a bark |
| Native reviewers | none | – | Nobody has confirmed or corrected a sentence in the review queue yet |

Findings per story:

| Story | `stories:check` | `content:qa` | Codex 1: found / accepted | Codex 2 | Codex 3 | `audio:qa`: failed first |
|---|---|---|---|---|---|---|
| `Az alma` | 2 | 0 | 4 / 1 | 3 / 2 | – | 6 |
| `Hol a hold?` | 15 | 3 | 7 / 3 | 6 / 1 | – | 13 |
| `Harmadik emelet` | 0 | 0 | 4 / 3 | 3 / 1 | – | 5 |
| `Két kenyér` | 2 | 0 | 8 / 6 | 11 / 7 | 4 / 1 | 3 |
| `Reggeli csiga` | 0 | 0 | 7 / 6 | 8 / 7 | 3 / 1 | 4 |
| `Hol van a megálló?` | 1 | 0 | 10 / 8 | 5 / 2 | – | 6 |
| `A szemüveg` | 0 | 0 | 3 / 2 | 4 / 2 | – | 2 |
| `Még egy kicsit?` | 0 | 1 | 10 / 9 | 8 / 7 | 1 / 1 | 5 |
| `A piros esernyő` | 0 | 0 | 6 / 5 | 4 / 2 | – | 5 |
| `Gábor siet` | 0 | 0 | 2 / 1 | 2 / 1 | – | 5 |
| **Total** | 20 | 4 | 61 / 44 | 54 / 32 | 8 / 3 | 54 |

A clip shared by two stories counts in both.

## What kind of error each gate caught

- **`stories:check`** finds words and endings above the level, reliably. For the eight new stories it had almost nothing to say, because they were planned around what A1 allows: no "on", "to" or "from" endings, no "my", no definite verb forms, no commands. It does not see whether a sentence is natural.
- **`content:qa`** found no real error. It is a safety net for typing mistakes, and this author made none.
- **Codex** was the only gate that judged the language:
  - *Unnatural Hungarian*, in eight of the sentences written for the pilot. For example `Juli is keres` (Juli is looking too) sounds unfinished without an object and became `Juli segít` (Juli helps).
  - *A wrong rule.* The first fix of episode 2 said that in a shop it is not `két` (two) but `kettő` (two). `Két` is just as correct; `kettő` only avoids confusion with `hét` (seven). Round 2 caught it.
  - *English that says something else than the Hungarian*, such as "the stop" for "a stop".
  - *Questions with a second defensible answer*: four, one of them made by a fix.
  - *Glosses that mislead in their sentence*, the largest group.
  - It found **no spelling mistake and no wrong ending**.
- **Rejected Codex findings** were mostly of four kinds: changes to the owner's own sentences; corrections that need grammar above A1; notes for which the format has no place (that `néni`, auntie, is a polite word for any older woman was raised in six reviews); and matters of taste. It raises a rejected point again in the next round, because the prompt cannot tell it what was decided.
- **`audio:qa`** passed 330 of 384 clips at once and flagged 54, judged by Whisper large-v3. New takes brought that down to 21. The project then changed to the ElevenLabs transcriber (`scribe_v1`), which passed 12 of those 21 as they were. New takes for the rest left 6. So many of the 54 were good clips that Whisper misheard, and some of the new takes were bought for nothing.
  - In the last 6 the transcriber writes `Lily` for `Lili` or `Wow` for `Vau`, which no new take will change.
  - One flag mattered: in `– Hét kenyér? Nem két kenyér?` (Seven loaves? Not two loaves?) the first word was heard as `két` (two), and the story turns on exactly that difference. The new take passes with both transcribers.
  - The check treats `két` and `kettő` (both: two) as the same word and does not judge very short clips by their text. So the `két`/`hét` (two/seven) sentences of `Két kenyér` deserve a listener, although they passed.

## What stays open

- **No native speaker has read these stories**, and one model reviewed them, not two. Everything here is an AI's judgement of an AI's text.
- Where Codex and the author agree, both can be wrong in the same way. The pilot cannot measure that: no gate that ran is independent of language models.
- Codex called two of the owner's sentences unnatural, and they were kept as the issue asks: `A béka ül a tónál` (the frog is sitting by the pond), where `A béka a tónál ül` is the neutral order, and `Anna eszik egy almát` (Anna eats an apple), where the text means the apple already on the table.
- In `Hol a hold?` (where is the moon?) the boy's name, `Péter`, is a stand-in. It is only in `app/content/stories/A1/hol-a-hold.yaml`, with a note at the top that says how to change it.

## Recommendation

Go ahead, with these changes first:

1. **Always run a second Codex round after the fixes.** Two of the fixes brought in a new mistake. A story is ready when a round has no accepted "error" left.
2. **Have a native speaker read these ten before the second batch is written.** With one model review instead of two, no other check is independent of the author. The batches can begin meanwhile, but systematic mistakes would be repeated in every story of a batch.
3. **Keep the batches at about ten stories.** That is what one agent finished in one sitting, and every finding was still read one by one.
4. **Plan the plot around the grammar of the level.** That is why six of the eight new stories passed the level check at the first attempt.
5. **Read the clips' verdicts with the names in mind.** Give the characters names that the transcriber writes the same way, or expect them in the listening list.
6. **Write "one model review (Codex)" into the procedure** if the owner's instruction stands. Step 9 of the authoring guide still says "both, every time".

No tool was changed. Two tests needed a change: `review-coverage.test.ts` one line, because these are the first stories that use the `checked` note of a word, and `library.spec.ts`, because it expected a test story to be the first in the library.

Suggested tool changes, not made here because the pilot was not to change tools:

- `stories:review-prompt` could take a list of decisions already made, so that a second round does not repeat them.
- A story has no place for a note to the reader, such as "`néni` is a polite word for an older woman".
- The names in `app/content/qa-names.txt` are matched with their capital letter, so a sound word that opens a sentence needs an entry of its own. The guide does not say so.
