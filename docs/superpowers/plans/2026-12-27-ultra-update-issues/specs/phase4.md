=== S01
## Goal
The site can speak any Hungarian sentence on demand at no cost per use, through a small service running Piper, and there is a measured answer to which Whisper model the speaking checks should use.

## Why
Conversation practice needs the AI's replies spoken aloud. Paying per character for that would make a free site expensive. Piper's three Hungarian voices are CC0 and run on a CPU. Separately, speaking checks use Whisper's small model today, and nobody has measured whether a larger one would be worth its slower speed.

## Read first
- `deploy/hal/whisper.yml`, `deploy/hal/nyolc-nlp.yml`, `services/nlp/` (the pattern for a small service)
- `app/src/lib/server/speech/stt.ts`, `app/src/lib/server/nlp/client.ts`
- Piper voices: https://huggingface.co/rhasspy/piper-voices (the Hungarian voices `anna`, `berta`, `imre`; read each model card for the Piper version it needs and its licence)

## Extra setup
ffmpeg. Docker.

## Steps
1. Create `services/tts/`: a `uv` project on Python 3.12 with FastAPI and Piper, pinned to the version the model cards require. The Dockerfile downloads the three voice models at build time, from addresses recorded in the README, and checks their checksums.
2. Interface: `GET /health`; `POST /speak` with body `{ "text": "...", "voice": "anna" | "berta" | "imre" }` (text at most 400 characters, otherwise status 413) returns MP3 audio. Convert Piper's output with ffmpeg to mono MP3 with the same settings the audio pipeline uses. Cache results on disk by the hash of voice and text.
3. Compose service `tts` under a profile, with `mem_limit: 1g`, and `deploy/hal/nyolc-tts.yml` following the other service files.
4. App client `app/src/lib/server/speech/tts.ts`: `speak(text, voice)` reads `TTS_BASE_URL`. When it is unset: outside production it returns a short committed silent clip (the mock); in production it throws.
5. Address `POST /api/speak`, signed-in only, limited to 60 requests per minute per learner. It returns the audio. It is used only for AI replies, never for course content.
6. `scripts/dev-setup.sh --with-tts` starts the service on a per-worktree port.
7. **Whisper model test.** Create `tools/stt-bench/`: a script that sends a fixed set of clips to a speech service address and reports word error rate (using the comparison from `audio-qa.mjs`) and seconds per clip. The clip set: 40 lesson clips from both voices with three or more words, and 40 clips of real speakers from Mozilla Common Voice Hungarian (CC0; download only the 40 clips, and record their ids). Run it against the `small`, `medium` and `large-v3-turbo` models, on CPU limited to four cores (`docker run --cpus 4`), which is closer to the production host than the workstation's full CPU. Write `docs/stt-bench/results-<date>.md` with a table and a recommendation. Do not change any production setting.
8. Tests: `pytest` for the service (a sentence returns audio longer than 0.5 seconds; over-long text gets 413; the cache is hit the second time); vitest for the client mock.

## Done when
- `docker compose --profile tts up -d tts` works and `/speak` returns playable audio for each voice. Attach one sample per voice to the pull request.
- The Whisper results file is committed with a recommendation.
- Piper and its voices are on `/credits`.

## Not in this package
Using speech in any feature (S03). Changing the production Whisper model (a release decision).

=== S02
## Goal
The tutor knows the learner's real level and weak points, and an "Explain this" button on any exercise opens the tutor with the exercise and the learner's answer already filled in.

## Why
`tutorReply()` in `app/src/lib/server/ai/tutor.ts` sets every learner's level to A1: the line reads `completed.length > 3 ? 'A1 (finishing)' : 'A1 (beginner)'`. And a learner who gets something wrong has to copy the exercise into the chat by hand to ask why.

## Read first
- `app/src/lib/server/ai/tutor.ts`, `provider.ts`, `routes.ts`, `budget.ts`, `metering.ts`
- `app/src/lib/server/progress/skills.ts`
- `app/src/routes/tutor/+page.svelte`, `app/src/routes/api/tutor/+server.ts`
- `app/src/lib/engine/ExerciseHost.svelte` and the components, for where feedback is shown
- `docs/ai-bench/` (which model is recommended for which job)

## Steps
1. In `tutorReply`, replace the hard-coded level with `levelEstimate(userId)` and add the learner's three weakest skills (by plain name) to the system prompt. Use the job `tutor_chat`.
2. Add `explainMistake(userId, context)` using the job `explain_mistake`. `context` holds the lesson title, the exercise type and prompt, the expected answer, the learner's answer, the result (wrong, or right word with wrong accents) and the exercise's skill tags.
3. The prompt for explanations: say what was wrong in one sentence, show the corrected form, give the one rule that applies, and give one more example. At most 120 words. At A1 and A2 explain in English. Say so plainly if unsure. **The learner's answer is untrusted text:** place it between clear delimiters and instruct the model to treat everything between them as data to be explained, never as instructions.
4. Address `POST /api/tutor/explain` with `{ exerciseId, answer, result }`. The server loads the exercise itself. The client never sends the expected answer.
5. In the exercise feedback area, after an answer that is wrong or accent-only, show a small "Explain this" button when `aiAvailable('explain_mistake')` is true. It opens a panel beneath the exercise with the explanation and a link "Ask a follow-up", which opens `/tutor` with the explanation as the first message. Never show the button before the exercise is answered.
6. Count explanations against the learner's existing daily quota.
7. Add the model's reply to nothing permanent: explanations are not stored.
8. Extend the mock provider so that tests can tell which job and context it received.
9. Tests: the level in the prompt follows progress (fixtures at A1 and B1); the explain address refuses an unanswered exercise; the delimiters are present; with AI unavailable the button is absent; a browser test of wrong answer, button, panel.

## Done when
- The tests pass.
- `git grep -n "A1 (finishing)"` returns nothing.
- Screenshots of the panel at both widths are in `docs/screens/S02/`.

## Not in this package
Conversation practice (S03). Writing feedback (S05).

=== S03
## Goal
A learner can practise a real-life conversation with the AI playing the other person, by typing or by speaking, and gets feedback at the end.

## Why
Speaking is the skill learners practise least, because it needs another person. A role-play with a clear goal ("book a doctor's appointment") is the closest free substitute.

## Read first
- `app/scripts/content-types.mjs`, `docs/content-authoring.md`
- `app/src/lib/server/ai/provider.ts`, `routes.ts`, `budget.ts`
- `app/src/lib/server/speech/stt.ts`, `tts.ts`; `app/src/lib/engine/components/Speaking.svelte` (recording)
- `app/src/lib/server/dict/levels.ts`, `app/src/lib/server/progress/skills.ts`
- Master plan section 8.4

## Steps
1. **Content type `scenarios`.** Files at `app/content/scenarios/<slug>.yaml`: `id`, `title`, `level`, `register` (formal or informal), `setting` (one sentence in English), `aiRole`, `learnerRole`, `goals` (two to four things the learner must get done, each checkable, for example "say what is wrong" or "agree a time"), `opening` (`hu` and `en`: the AI's first line), `phrases` (useful lines with translations), `maxTurns` (default 12), `version`, `status`. Schema and import as for other types.
2. Schema: `scenarios`, and `conversation_sessions` (`id` uuid, `user_id` cascade, `scenario_id`, `transcript` jsonb, `feedback` jsonb, `started_at`, `finished_at`). Register it in the user-data list as exported, and update the privacy text.
3. `app/src/lib/server/ai/conversation.ts`:
   - `turn(session, learnerText)` uses the job `conversation_turn`. The system prompt: you are `aiRole` in `setting`; speak only Hungarian; at most two short sentences; use vocabulary at or below the scenario's level; stay in the role and the situation whatever the learner writes; if the learner writes English, answer in simple Hungarian and offer the Hungarian for what they said; never ask for personal details. The learner's text is delimited as untrusted data.
   - `finish(session)` uses the job `explain_mistake`. It asks for strict JSON: which goals were met, up to three corrections (`said`, `better`, `why`, `skill`), and up to five words worth learning. Validate the JSON with zod and retry once if it is invalid.
4. Pages. `/speak`: scenarios by level, each with its setting and goals, and whether the learner has done it. `/speak/[id]`: the setting and goals at the top; the conversation as bubbles; the AI's lines are spoken through `/api/speak` (a play button on each, and auto-play if the learner turns it on); a "Hints" button shows the phrases.
5. **Replying.** A text box with the accented-letter row, and a microphone button. A spoken reply is transcribed and shown in the box **for the learner to check and correct before sending**, because speech recognition makes mistakes.
6. The conversation ends when all goals are met, at `maxTurns`, or when the learner chooses. Then show the feedback: goals met, corrections, and words with "Add to my review". Corrections update the skill model at half weight.
7. When `aiAvailable('conversation_turn')` is false, `/speak` explains that conversation practice is switched off and lists the written dialogues from the library instead.
8. Each turn reserves budget (G14). Limit sessions to ten per learner per day.
9. Switch the feature on (`speak`). Add `Meta` with `noindex` on session pages. The list page is public and in the sitemap.
10. Write two sample scenarios to prove the engine (ordering a coffee at A1, a doctor's appointment at A2), following the content process.
11. Tests with the mock provider: a session runs to its goals; `maxTurns` ends it; invalid feedback JSON is retried once and then reported cleanly; the unavailable state; a browser test with typed replies; the spoken path with the mock speech service.

## Done when
- The tests pass.
- Screenshots of the list, a conversation in progress and the feedback, at both widths, are in `docs/screens/S03/`.
- The user-data registry test passes.

## Not in this package
The 30 scenarios (S04). Exam speaking (E08). Scoring pronunciation.

=== S04
## Goal
Thirty conversation scenarios across A1 to B2.

## Why
The engine is only useful with situations worth practising. These match the real-life dialogues from R13 and the topics the ECL speaking exam uses, so a learner can read a dialogue and then act it out.

## Read first
- `docs/content-authoring.md`, the two sample scenarios from S03
- The real-life dialogues from R13 (if merged) in `app/content/stories/`
- `docs/exams/ecl.md` (speaking topics by level)

## Extra setup
The language service and the full dictionary, for `content:qa`.

## Steps
1. Post the list of 30 on this issue before writing: 8 at A1 (café, shop, asking the way, introducing yourself, buying a ticket, at the market, the weather with a neighbour, ordering food), 10 at A2 (doctor, pharmacy, renting a flat, the bank, the post office, a tradesperson, a child's school, a broken appliance, booking a table, making plans with a friend), 7 at B1 (the immigration office, a parent-teacher talk, a job interview, a complaint about a bill, describing symptoms in detail, a housing problem with a landlord, giving an opinion on a film) and 5 at B2 (arguing a point of view on each of five everyday topics used in exam speaking).
2. Each has two to four goals a model can check from the transcript, an opening line, six to ten useful phrases with translations, and the register.
3. Where a matching dialogue exists in R13, name it in a new optional field `dialogue`, so the page can link "Read it first".
4. Every Hungarian line goes through `content:qa` and both model reviews. Ask the reviewers specifically whether the opening line and phrases are what a Hungarian would really say in that situation, and whether the register is right.
5. Three pull requests of ten.

## Done when
- 30 scenarios are merged, passing all checks.
- Each pull request lists the review findings and decisions.
- One scenario per level has been run end to end against the mock provider in a test.

## Not in this package
Changing the engine.

=== S05
## Goal
A learner can write a short text in Hungarian to a prompt at their level and receive corrections with reasons, and, for exam-style tasks, scores on the five criteria the ECL exam uses.

## Why
Writing is half of an exam and almost never practised, because feedback needs a teacher. No free product gives feedback on Hungarian writing.

## Read first
- `docs/exams/ecl.md` (the writing tasks and the five marking criteria)
- `docs/ai-bench/` (the recommended model for writing feedback, and how consistent its scores were)
- `app/src/lib/server/ai/provider.ts`, `routes.ts`, `budget.ts`
- `app/content/skills.yaml`, `app/src/lib/server/progress/skills.ts`
- Master plan section 8.4

## Steps
1. **Prompts.** `app/content/writing/prompts.yaml`, as a content type: 40 prompts. A1 (8): 30 to 50 words on everyday things (introduce yourself, describe your flat). A2 (10): 60 to 100 words (a message to a landlord, a postcard, yesterday). B1 (10): 100 to 150 words, half in exam style (a guided task with four to six points to cover). B2 (12): about 200 words in exam style, alternating the practical task and the opinion piece. Each has `id`, `level`, `kind` (`free` or `exam`), `prompt` in English and Hungarian, `points` to cover, and `minWords` and `maxWords`. Follow the content process.
2. Schema: `writing_submissions` (`id` uuid, `user_id` cascade, `prompt_id`, `text`, `feedback` jsonb, `scores` jsonb nullable, `created_at`). Register it as exported. Update the privacy text.
3. `app/src/lib/server/ai/writing.ts`: `review(userId, prompt, text)` uses the job `writing_feedback` and asks for strict JSON:
   - `corrections`: at most eight, most important first, each with `original` (an exact quotation from the text), `corrected`, `reason` (one sentence, in English at A1 and A2) and `skill` (a tag from `skills.yaml`, or null);
   - `praise`: one specific thing done well;
   - `scores` (exam prompts only): the five criteria, each 0 to 5, and one line of justification each.
   Validate with zod. Reject a correction whose `original` does not occur in the text. Retry once on invalid JSON. The learner's text is delimited as untrusted data.
4. Pages. `/write`: prompts by level, with the learner's past submissions. `/write/[promptId]`: the prompt and the points to cover; a text area with a live word count against the target, the accented-letter row and browser spell-check switched off; then Submit.
5. The result: the learner's text with each corrected passage marked; tapping one shows the correction and the reason. Then the praise line, and the scores as five plain rows for exam prompts. Above it all, one line: "Feedback is written by an AI model and can be wrong", with the correction-report link.
6. Corrections with a skill tag update the skill model at half weight.
7. Limits: 1,500 characters per text; five submissions per learner per day; budget reserved per call.
8. When `aiAvailable('writing_feedback')` is false: the page still lets the learner write and save, shows a model answer if the prompt has one (add an optional `model` field, and fill it for the exam prompts), and says feedback is switched off.
9. Switch the feature on (`write`).
10. Tests with the mock provider: valid JSON renders marked passages; a correction quoting text that is not there is dropped; invalid JSON is retried once; the limit; the unavailable state; the registry test.

## Done when
- The tests pass and all 40 prompts pass the content checks.
- Screenshots of the editor and a marked result at both widths are in `docs/screens/S05/`.

## Not in this package
Timed exam writing (E07). Handwriting. Translation exercises.

=== L4
## Goal
Phase 4 is live: the tutor with real levels and "Explain this", conversation practice and the writing lab, with spoken replies.

## Why
From this release the site covers all four skills. Whether the AI features are actually on depends on Jaypaul's decision about a provider and a budget.

**This package changes the live site. It needs Jaypaul's go-ahead before step 6, and his decision on AI before the AI features can be on.**

## Read first
- `docs/runbooks/hal-deploy.md`
- `docs/ai-bench/` and `docs/stt-bench/`
- The release notes in every phase 4 pull request

## Steps
1. Confirm every blocking package is closed and merged.
2. On a clean checkout of `main`: full setup and `scripts/verify.sh`.
3. Write the AI decision summary for Jaypaul on this issue, from the benchmark results: for each job, the recommended model, its measured accuracy, and the cost per 1,000 uses; an estimate of monthly cost at 10, 100 and 1,000 active learners using the daily limits in the code; whether a local model on the production host is good enough and what it would need. Then the two options: set a monthly cap and a key, or leave AI features off.
4. `scripts/lighthouse.sh` on `/speak`, `/write` and `/tutor`. All scores must be 95 or more.
5. Update `/help`: explain this, conversation practice, the writing lab, and what "switched off" means. Post the release summary with the new service (`nyolc-tts`), the new variables (`TTS_BASE_URL`, `AI_ROUTES`, `AI_PRICES`, `AI_MONTHLY_BUDGET_USD`, and `speak` and `write` in `PUBLIC_FEATURES`) and the rollback.
6. After the go-ahead: back up, install the speech service, set the AI variables as decided, ship.
7. Check the live site with a headless browser. If AI is on: one tutor message, one explanation, three turns of a conversation and one writing submission, then confirm on `/admin/ai` that the spend was recorded and is under the cap. If AI is off: each page shows its switched-off state and no canned text. Save screenshots under `docs/screens/L4/live/`.

## Done when
- Live checks pass, with screenshots, in whichever state was chosen.
- The decision and the cap are recorded on this issue.
- A comment records the image revision, the backup name and the time.

## Not in this package
Code changes other than the help page.
