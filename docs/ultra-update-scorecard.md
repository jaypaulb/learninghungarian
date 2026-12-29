# Scorecard: what winning looks like

The targets are those of section 4 of the [master plan](superpowers/specs/2026-12-27-magyarul-ultra-update-master-plan.md).
Measured on 29 December 2026 on commit `e85c1b8c`, which is release 6: its production image, with the full dictionary and the
sentence collection imported. The figures come from the content and the database, not from pull requests.

| Area | Target | Measured | How | Result |
|---|---|---|---|---|
| Course | Zero to B2, each lesson linked to a story, a grammar page, practice and a speaking task; lessons resumable | 58 lessons from A1 to B2. All 58 link to a grammar page and a drill, 56 to a story, 24 to a conversation; 24 have all four. A lesson continues at the first exercise not done | Query 1; open a half-done lesson | **Partly met.** 34 lessons have no speaking task and two (`b2-idioms`, `b2-proverbs`) no story: nothing we have fits them ([lesson-links.md](lesson-links.md)) |
| Reading and listening | About 180 graded stories and 30 real-life dialogues, each with sentence audio and word-by-word help | 182 stories and 30 dialogues (A1 62, A2 62, B1 58, B2 30). All 5,451 sentences have audio, all 49,169 words an English meaning. All passed the level check | Query 2; `npm run stories:check` | **Met** |
| Dictionary | About 70,000 searchable words; the 5,000 most useful with an example, audio and a level | 46,912 entries, of which 40,159 are dictionary words and the rest pages for word forms; 2.25 million forms lead to them. 5,244 words have a level: 99.9% of them have audio, 77.4% an example, 77.3% an example with audio | Query 3; `npm run dict:coverage` ([report](word-engine/coverage.md)) | **Missed** for the number of words: we leave out another 30,278 pages of our source because they only describe a form of a word, and those forms are found through the word. **Partly met** for the useful words: 1,183 have no example sentence |
| Grammar | 80 topic pages, each with a drill | 81 pages, each with a drill (A1 11, A2 24, B1 26, B2 20) | Query 4 | **Met** |
| Practice | Drills for cases, conjugation, definite or indefinite, vowel harmony, numbers, prefixes, word order and sound contrasts | 88 drills, at least one for each of the eight. The four on sound contrasts stay closed until a listener has confirmed their recordings | Query 5; `/practice` | **Partly met**: the sound contrasts wait for a listener |
| Speaking and writing | 30 conversations; writing feedback on the five criteria of the ECL exam | 30 conversations (A1 8, A2 10, B1 7, B2 5) and 40 writing tasks, marked on the five ECL criteria | Query 5; send a text at `/write` | **Met** |
| Exams | Full preparation for the cultural knowledge exam; three ECL-format mocks at each of A2, B1 and B2; a study planner | Six topics with 250 words and a quiz each, five cultural knowledge mocks, nine ECL-format papers (three at each level), a planner | Query 6; `/exams`, `/exams/plan` | **Met**. No teacher or examiner has read the papers |
| Trust | Every Hungarian string passes automated checks and two independent model reviews; native confirmation tracked per sentence, aim 80% of lesson and story sentences | 30,739 strings checked: 0 errors, 1,493 warnings. Every published lesson, story, drill, grammar page, conversation, paper and topic records a review by one other model. **Confirmed by a native speaker: 0%** (0 of 10,739 lesson and story items in the review queue) | `npm run content:qa` with the language service; `validatedBy` in the content files; query 7 | **Missed.** The queue works and nobody has confirmed anything yet. The second model review was dropped by the owner on 28 December |
| Product | Installable, reads offline, phone-first, WCAG 2.1 AA, Lighthouse 95 or better on lesson, story and dictionary pages | Installable without an error from Chromium; saved lessons and stories open without a connection in Chromium, Firefox and WebKit, not yet tried on a real iPhone. Automated accessibility tests: no violations. Lighthouse, 31 public pages: 100 for accessibility and good practice everywhere; speed 95 or better on all of them with the font change below (27 at release 6). Lesson 98, dictionary 96 and 98, stories 96 and 97 | The table below; `offline.spec.ts`; [accessibility audit](accessibility-audit-2026-12-29.md) | **Partly met.** The speed target is met; the iPhone is open ([#349](https://github.com/jaypaulb/learninghungarian/issues/349)) |
| Reach | Measured: visits, sign-ups, 30-day return rate, session length | Visits are counted without cookies. Sign-ups, return after 7 and 30 days and median minutes a day come from the site's own records. The figures are not published | An administrator reads visits in the visit counter and the rest at `/admin/stats` | **Met**: it is measured. A 30-day return rate exists only from 30 days after the first sign-ups |

"Met" is about the number and the working feature. That the Hungarian is right is the row "Trust", and it is open.

## Lighthouse

Phone settings, one page of every public type, on the release image: `scripts/lighthouse.sh`.

| Page | Speed | Accessibility | Best practices | SEO |
|---|---|---|---|---|
| `/` | 98 ¹ | 100 | 100 | 100 |
| `/learn` | 99 ¹ | 100 | 100 | 100 |
| `/learn/a1-accusative` | 98 ¹ | 100 | 100 | 100 |
| `/read` | 98 ¹ | 100 | 100 | 100 |
| `/read/story-a-harmadik-ajto` | 96 ¹ | 100 | 100 | 100 |
| `/read/story-csendes-haz` | 97 ¹ | 100 | 100 | 100 |
| `/dictionary` | 96 | 100 | 100 | 100 |
| `/dictionary/olvas` | 98 ¹ | 100 | 100 | 100 |
| `/conjugate?q=olvas` | 95 | 100 | 100 | 100 |
| `/grammar` | 96 | 100 | 100 | 100 |
| `/grammar/inessive` | 97 ¹ | 100 | 100 | 100 |
| `/practice` | 99 | 100 | 100 | 100 |
| `/practice/drill-accusative` | 98 | 100 | 100 | 100 |
| `/speak` | 97 | 100 | 100 | 100 |
| `/speak/a1-coffee` | 99 | 100 | 100 | 63 ² |
| `/exams` | 99 | 100 | 100 | 100 |
| `/exams/cultural-mock-1` | 98 | 100 | 100 | 100 |
| `/exams/ecl-a2-paper-1` | 98 | 100 | 100 | 100 |
| `/exams/cultural-knowledge` | 96 | 100 | 100 | 100 |
| `/exams/cultural-knowledge/symbols` | 96 | 100 | 100 | 100 |
| `/exams/about/ecl` | 99 | 100 | 100 | 100 |
| `/data` | 99 | 100 | 100 | 100 |
| `/data/anki` | 99 | 100 | 100 | 100 |
| `/changelog` | 99 | 100 | 100 | 100 |
| `/help` | 98 | 100 | 100 | 100 |
| `/about` | 99 | 100 | 100 | 100 |
| `/credits` | 97 | 100 | 100 | 100 |
| `/more` | 99 | 100 | 100 | 63 ² |
| `/offline` | 99 | 100 | 100 | 63 ² |
| `/can-do` | 96 | 100 | 100 | 100 |
| `/placement` | 98 | 100 | 100 | 100 |

¹ Measured again with the font change below: the speed is the median of five runs. The other three columns, and every other row, are from release 6.
² Kept out of search engines on purpose (`noindex`), which is all that costs these pages points; the target does not apply to them.

### What held the slow pages back

At release 6 the stories scored 92 and 94, Today 94 and `/grammar/inessive` 93. The cause was the font. A page with a single `ő`
or `ű` fetched the whole Latin Extended file of Inter, 82 KB, next to the Latin one, 49 KB. Lighthouse counts both against the
first paint. Those two letters and the signs of the pronunciations now have a file of 5 KB. Today has no such letter: its score
went on a jump of the text when Inter took the place of the device's own font, which is now scaled to Inter's width.

Before (main at `fcab084a`) and after, built the same way, on the test stack and not the production image, the runs taken in turn:
medians of five on 29 December 2026, on a 24-core machine. The dictionary was the full one, the sentence collection a sample.

| Page | Speed | First paint | Largest paint | Blocking time | Layout shift | Weight | Requests | Machine load |
|---|---|---|---|---|---|---|---|---|
| `/read/story-a-harmadik-ajto` | 92 → 96 | 2.61 → 2.15 s | 2.71 → 2.26 s | 0 → 45 ms | 0 → 0 | 246 → 172 KiB | 23 → 23 | 4 to 8 |
| `/read/story-csendes-haz` | 94 → 97 | 2.47 → 2.01 s | 2.56 → 2.11 s | 0 → 20 ms | 0 → 0 | 241 → 166 KiB | 23 → 23 | 4 to 8 |
| `/` | 94 → 98 | 1.81 → 1.81 s | 1.96 → 1.81 s | 0 → 0 ms | 0.128 → 0 | 127 → 127 KiB | 16 → 16 | 3 to 12 |
| `/grammar/inessive` | 95 → 97 | 2.41 → 1.96 s | 2.41 → 2.11 s | 0 → 13 ms | 0.014 → 0.012 | 232 → 158 KiB | 24 → 24 | 4 to 14 |
| `/dictionary/olvas` | 95 → 98 | 2.41 → 1.96 s | 2.41 → 1.96 s | 0 → 0 ms | 0.028 → 0.018 | 218 → 143 KiB | 20 → 20 | 3 to 12 |
| `/learn/a1-accusative` | 98 → 98 | 1.96 → 1.96 s | 1.96 → 1.96 s | 27 → 26 ms | 0.001 → 0.001 | 155 → 155 KiB | 24 → 24 | 3 to 10 |
| `/learn` | 97 → 99 | 2.11 → 1.70 s | 2.11 → 1.70 s | 0 → 2 ms | 0 → 0 | 206 → 132 KiB | 14 → 14 | 3 to 9 |
| `/read` | 95 → 98 | 2.22 → 1.93 s | 2.41 → 2.00 s | 0 → 21 ms | 0 → 0 | 227 → 152 KiB | 15 → 15 | 3 to 8 |

The layout shift depends on the phone's own font and its width: a line that almost fills the screen can still break differently.
Over 18 pages at 360, 390 and 412 pixels the scaled fonts cut the shift by about two thirds, for Roboto (3.4 to 1.1 in all) and for
Arial (2.5 to 0.8). Some pages still move as much as before, `/grammar/inessive` at 360 pixels (0.29) and `/learn/a1-accusative` at
390 (0.24). Several scalings did about equally well over all three widths; the one chosen is also steady at 412 pixels, which
is the width Lighthouse uses.

**The two points of `/grammar/inessive` at release 6** are real and not noise: 95, 95, 95 for release 5 and 93, 93, 93 for release 6,
in turn on the same machine. The difference is 0.15 s of first paint, one round trip of the simulated connection. No single file
explains it: with either of two small files that release 6 added blocked, the score was 93 and 94, and with both 93. The likely
reason is that the number and order of the small files decide whether the simulation needs one more round trip. Main scored 95 again
before the font change. With the 82 KB font blocked, release 6 scores 97.

## Queries

On a database with the content of the release and the full dictionary imported ([runbook](runbooks/hal-deploy.md), sections 10 to 12).

```sql
-- 1. Lessons and their links
SELECT count(*) AS lessons, count(*) FILTER (WHERE links->'stories' <> '[]') AS story,
  count(*) FILTER (WHERE links->'grammar' <> '[]') AS grammar, count(*) FILTER (WHERE links->'drills' <> '[]') AS drill,
  count(*) FILTER (WHERE links->'scenarios' <> '[]') AS conversation,
  count(*) FILTER (WHERE links->'stories' <> '[]' AND links->'grammar' <> '[]' AND links->'drills' <> '[]' AND links->'scenarios' <> '[]') AS all_four
FROM lessons WHERE status <> 'draft';
-- 2. Stories, sentences with audio, words without a meaning
SELECT level, series = 'real-life' AS dialogue, count(*) FROM stories WHERE retired_at IS NULL GROUP BY 1, 2 ORDER BY 1, 2;
SELECT count(*) AS sentences, count(audio_url) AS with_audio, sum(jsonb_array_length(tokens)) AS words,
  sum((SELECT count(*) FROM jsonb_array_elements(tokens) t WHERE NOT t ? 'g')) AS without_meaning
FROM story_sentences JOIN stories s ON s.id = story_id WHERE s.retired_at IS NULL;
-- 3. Dictionary
SELECT count(*) AS entries, count(*) FILTER (WHERE form_of IS NULL) AS words, count(level) AS with_level,
  (SELECT count(*) FROM dict_forms) AS forms FROM dict_entries WHERE retired_at IS NULL;
-- 4. Grammar pages
SELECT level, count(*) AS pages, count(drill_id) AS with_drill FROM grammar_topics WHERE status <> 'draft' AND NOT retired GROUP BY 1 ORDER BY 1;
-- 5. Drills and conversations
SELECT skill, count(*) FROM drills WHERE retired_at IS NULL AND status <> 'draft' GROUP BY 1 ORDER BY 1;
SELECT level, count(*) FROM scenarios WHERE status <> 'draft' GROUP BY 1 ORDER BY 1;
-- 6. Exams (two of the ECL rows at A2 are short samples)
SELECT exam, level, count(*) FROM exams GROUP BY 1, 2 ORDER BY 1, 2;
-- 7. Confirmed by a native speaker, as each item now reads
SELECT count(*) AS items, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM content_reviews r
  WHERE r.item_id = i.id AND r.content_hash = i.content_hash AND r.verdict = 'ok')) AS confirmed
FROM review_items i WHERE kind IN ('lesson', 'story') AND current;
```
