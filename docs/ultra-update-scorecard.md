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
| Product | Installable, reads offline, phone-first, WCAG 2.1 AA, Lighthouse 95 or better on lesson, story and dictionary pages | Installable without an error from Chromium; saved lessons and stories open without a connection in Chromium, Firefox and WebKit, not yet tried on a real iPhone. Automated accessibility tests: no violations. Lighthouse, 31 public pages: 100 for accessibility and good practice everywhere; speed 95 or better on 27 of them. Lesson 98, dictionary 96 and 95, **stories 92 and 94** | The table below; `offline.spec.ts`; [accessibility audit](accessibility-audit-2026-12-29.md) | **Partly met.** Speed is 92 to 94 on Today, stories and a grammar page; the iPhone is open ([#349](https://github.com/jaypaulb/learninghungarian/issues/349)) |
| Reach | Measured: visits, sign-ups, 30-day return rate, session length | Visits are counted without cookies. Sign-ups, return after 7 and 30 days and median minutes a day come from the site's own records. The figures are not published | An administrator reads visits in the visit counter and the rest at `/admin/stats` | **Met**: it is measured. A 30-day return rate exists only from 30 days after the first sign-ups |

"Met" is about the number and the working feature. That the Hungarian is right is the row "Trust", and it is open.

## Lighthouse

Phone settings, one page of every public type, on the release image: `scripts/lighthouse.sh`.

| Page | Speed | Accessibility | Best practices | SEO |
|---|---|---|---|---|
| `/` | 94 ¹ | 100 | 100 | 100 |
| `/learn` | 97 | 100 | 100 | 100 |
| `/learn/a1-accusative` | 98 | 100 | 100 | 100 |
| `/read` | 96 | 100 | 100 | 100 |
| `/read/story-a-harmadik-ajto` | 92 ¹ | 100 | 100 | 100 |
| `/read/story-csendes-haz` | 94 ¹ | 100 | 100 | 100 |
| `/dictionary` | 96 | 100 | 100 | 100 |
| `/dictionary/olvas` | 95 ¹ | 100 | 100 | 100 |
| `/conjugate?q=olvas` | 95 | 100 | 100 | 100 |
| `/grammar` | 96 | 100 | 100 | 100 |
| `/grammar/inessive` | 93 ¹ | 100 | 100 | 100 |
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

¹ Median of three runs. The version before this one scores the same on these pages, except `/grammar/inessive` (95).
² Kept out of search engines on purpose (`noindex`), which is all that costs these pages points; the target does not apply to them.

On the slow pages the first paint comes after 2.3 to 2.7 seconds. **Unexplained:** `/grammar/inessive` lost two points
with this release, 93 (six runs, 93 to 94) against 95 (six runs, all 95): first paint 2.6 s against 2.3 s, 226 KiB in 25 requests
against 223 KiB in 23. It now loads a second, tiny stylesheet (`Blocks.css`, 244 bytes) before it paints. With that
file blocked the score stayed at 93, so that alone does not explain it.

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
