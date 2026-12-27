=== G01
## Goal
A build agent can go from a fresh checkout to a full, passing test run with two commands, in its own worktree, without colliding with other agents working at the same time. Every rule an agent must follow is written in one handbook.

## Why
Every other package starts by running these scripts. Today the documented way to run the browser tests cannot work: `README.md` says to use `docker compose up --build`, but that container runs with `NODE_ENV=production`, where `app/src/lib/server/auth/resolve-user.ts` ignores the `X-Forwarded-User` header the tests sign in with, and `app/docker-entrypoint.sh` does not import the draft fixture lesson `a1-smoke-test` that the tests open. Database tests skip silently when `DATABASE_URL` is unset. Fixed container names and port 3000 collide when two agents work in parallel.

## Read first
- `README.md`, `CLAUDE.md`, `docs/content-authoring.md`, `docs/runbooks/hal-deploy.md`
- `app/package.json`, `app/Dockerfile`, `app/docker-entrypoint.sh`, `docker-compose.yml`, `app/playwright.config.ts`, `app/vite.config.ts`
- `app/src/lib/server/auth/resolve-user.ts`, `app/scripts/import-content.js`
- Every file in `app/e2e/`
- Sections 7.6 and 10 of the master plan (linked at the top of this issue)

## From-scratch setup (this package only)
Tools needed: git, `gh` (signed in), Docker, Node 22 (Node 24 also works with a warning), npm, python3, ffmpeg, and shellcheck (`sudo apt-get install -y shellcheck`).

```bash
git fetch origin
git worktree add ../lh-g01 -b build/agent-handbook-and-test-stack origin/main
cd ../lh-g01/app && npm ci
docker ps --format '{{.Names}}' | grep -qx pg-dev || docker run -d --name pg-dev \
  -e POSTGRES_USER=hungarian -e POSTGRES_PASSWORD=hungarian -e POSTGRES_DB=hungarian -p 5433:5432 postgres:16
```

## Steps
1. **`scripts/dev-env.sh`** (meant to be sourced). Compute `LH_SLUG` as the first 8 hex characters of the sha1 of the worktree's absolute path (`git rev-parse --show-toplevel`). Export: `LH_DB=lh_$LH_SLUG`, `LH_PORT` = 3100 plus (the first 3 hex digits of the slug as a number, modulo 800), `DATABASE_URL=postgres://hungarian:hungarian@localhost:5433/$LH_DB`, `PORT=$LH_PORT`, `ORIGIN=http://localhost:$LH_PORT`, `SMOKE_BASE_URL=$ORIGIN`, `DEV_USER_EMAIL=dev@example.com`, `AI_PROVIDER=mock`, `STT_PROVIDER=mock`, `AUTH_RATE_LIMIT=off`, `IMPORT_DRAFTS=1`. `ORIGIN` must equal the base URL or form posts fail the app's origin check.
2. **`scripts/dev-setup.sh`**. Safe to run repeatedly. It checks each tool and prints the exact install command for anything missing; starts `pg-dev` if it is not running (if port 5433 is held by something else, fail with a clear message); creates the worktree's database if missing; runs `npm ci`, `npm run db:migrate`, `npm run content:import` and `npx playwright install chromium firefox`; then prints the database name and port. An option `--reset-db` drops and recreates the worktree's database first: it is needed after a migration is regenerated, because the discarded migration may already have been applied.
3. **`scripts/test-stack.sh up|down|status`**. `up` runs `npm run build`, starts `node build` in the background with the environment from `dev-env.sh` plus `NODE_ENV=test`, writes the process id to `.lh-test-stack.pid` and output to `.lh-test-stack.log`, then waits up to 60 seconds for `GET /health` to return 200. It then proves two things and fails if either is false: a request to `/account` with header `X-Forwarded-User: check@example.com` is treated as signed in, and `/learn/a1-smoke-test` returns 200. If `NODE_ENV=test` does not make the header work, find out why and fix the script. Do not change how the application behaves in production: production must keep ignoring that header. `down` stops the process.
4. **`scripts/verify.sh [--fast]`**. Runs in order, stops at the first failure, always stops the test stack on exit, and prints a summary table. Steps: `npm run check`; `npm run test:unit` with the JSON reporter, failing if any test was skipped (a skipped database test means `DATABASE_URL` was not set); `scripts/test-stack.sh up`; `npm run test:e2e`; the accessibility test from step 5. `--fast` skips the browser steps.
5. **Accessibility test.** Add the dev dependency `@axe-core/playwright`. Create `app/e2e/a11y.spec.ts` that loads `/`, `/learn`, `/learn/a1-smoke-test` and `/login` and fails on any violation of impact "serious" or "critical". Export a helper `expectNoA11yViolations(page)` from `app/e2e/helpers/a11y.ts` so later packages can call it on their own pages. Fix any violations it finds on those four pages.
6. **Screenshot helper.** `app/e2e/helpers/screens.ts` exports `shots(page, packageId, name)`, which saves the page at 390x844 and 1280x800 to `docs/screens/<packageId>/<name>-<width>.png`. Use it once in the accessibility test for the home page so the helper is exercised.
7. **`docs/build-agent-handbook.md`**. Sections: what the project is (three lines and links); tools to install (the table from plan section 10, with commands); starting a package (worktree and branch commands); the daily commands; how the test stack works; how to add a migration, including the conflict rule (plan section 7.6, item 2: merge `main` into the branch, never rebase; if `app/drizzle/` conflicts, take `main`'s copy of that folder, delete your generated files, run `npm run db:generate` again, then `scripts/dev-setup.sh --reset-db` and `scripts/verify.sh`); which outside services are mocked in the test stack and how (AI and speech now; later packages add the language service and reply speech, each with a mock that is used when its address is unset); how to add a browser test; screenshots; Hungarian text rules; "Public pages" (leave a short placeholder that package G15 fills in); the pull request checklist; what never to do; and a template for reporting a failure.
8. **`.github/pull_request_template.md`** with the checklist from the handbook. This is not a workflow file and does not run anything.
9. **Fix the stale documentation.** In `README.md` replace "Run it locally" and the tests paragraph with the new scripts. In `CLAUDE.md` update the tests bullet. In `docker-compose.yml` change the header comment to say this is a production-mode smoke stack and is not used for browser tests.
10. Add `.lh-test-stack.pid` and `.lh-test-stack.log` to `.gitignore`.

## Done when
- In a fresh worktree, `scripts/dev-setup.sh && scripts/verify.sh` exits 0. The summary shows no skipped tests and every browser test passing.
- Two different worktrees run `scripts/verify.sh` at the same time and both pass. Show both summaries.
- `shellcheck scripts/*.sh` reports nothing.
- `app/src/lib/server/auth/resolve-user.test.ts` has a test proving the header is ignored when `NODE_ENV=production`.
- The handbook covers every row of the table in plan section 10 and every item in "Process every package follows".

## Not in this package
Changing Node versions (G02). Changing any application behaviour. Any deployment file.

=== G02
## Goal
The app runs on Node 24, locally and in its Docker image.

## Why
Node 22 leaves active support in 2027, and the scheduler library planned for package P01 may require Node 24. Doing the upgrade once, early, means no later package has to think about it.

## Read first
- `app/package.json` (the `engines` field), `app/Dockerfile`, `README.md`, `docs/build-agent-handbook.md`, `scripts/dev-setup.sh`

## Steps
1. In `app/package.json` set `engines.node` to `>=24 <25`.
2. In `app/Dockerfile` change both `FROM node:22-slim` lines to `FROM node:24-slim`.
3. Add `.nvmrc` at the repository root containing `24`.
4. Update the Node version in `scripts/dev-setup.sh`'s tool check, in the handbook's tools table and in `README.md`.
5. Run `cd app && rm -rf node_modules && npm ci`. Read the output. Fix any warning that names a package in this project's own `dependencies` or `devDependencies`; list any that come from deeper in the tree.
6. Build the image: `docker build -t lh-node24-check app` and run `docker run --rm --entrypoint node lh-node24-check -v`.

## Done when
- `node -v` in the built image prints a v24 version.
- `scripts/verify.sh` passes on Node 24.
- `git grep -n "node:22\|>=22"` returns nothing outside `docs/superpowers/`.

## Not in this package
Upgrading any other dependency.

=== G03
## Goal
On the live site, when no AI provider is configured, the tutor page says plainly that the tutor is unavailable. It never shows the test mock's canned reply to a real learner.

## Why
The live container has no AI provider set. In that case `resolveProvider()` in `app/src/lib/server/ai/provider.ts` returns `'mock'`, so `/tutor` answers `MOCK_TUTOR_REPLY: ...` to real learners. Speech recognition already refuses to do this: see `resolveSttProvider()` in `app/src/lib/server/speech/stt.ts`, which throws in production when nothing is configured. The tutor should behave the same way.

## Read first
- `app/src/lib/server/ai/provider.ts`, `provider.test.ts`, `metering.ts`, `tutor.ts`
- `app/src/lib/server/speech/stt.ts` (the pattern to copy)
- `app/src/routes/api/tutor/+server.ts`, `app/src/routes/tutor/+page.server.ts`, `app/src/routes/tutor/+page.svelte`
- `app/e2e/tutor.spec.ts`

## Steps
1. In `app/src/lib/server/ai/provider.ts` add and export `class AiUnavailableError extends Error` with a `reason` field (`'not_configured'` for now).
2. Change `resolveProvider()`: when `AI_PROVIDER` is not set, there is no `ANTHROPIC_API_KEY` and no `AI_BASE_URL`, and `process.env.NODE_ENV === 'production'`, throw `AiUnavailableError`. In every other case behave as now. An explicit `AI_PROVIDER=mock` must keep working in production, because the test stack and smoke stack use it.
3. Add and export `aiAvailable(): boolean`, which returns false exactly when `resolveProvider()` would throw.
4. In `app/src/routes/api/tutor/+server.ts` catch `AiUnavailableError` and return status 503 with JSON `{ "error": "ai_unavailable" }`. Do not count the request against the learner's daily quota.
5. In `app/src/routes/tutor/+page.server.ts` return `aiAvailable` from `load`. In `+page.svelte`, when it is false, hide the message box and show a notice in the site's voice: `A tanár most pihen` (the teacher is resting now), followed by "The AI tutor is switched off at the moment. Lessons, review and speaking practice all work as usual." Have the Hungarian checked by the second-model step in `docs/content-authoring.md` before merge.
6. Tests: unit tests in `provider.test.ts` for the three cases (production with nothing set throws; production with `AI_PROVIDER=mock` returns mock; not production with nothing set returns mock). A unit or integration test for the 503 mapping.

## Done when
- The new unit tests pass and `app/e2e/tutor.spec.ts` still passes unchanged.
- A screenshot of the tutor page in the unavailable state is in `docs/screens/G03/`. To produce it, run the built app once with `NODE_ENV=production` and no AI variables, signed in through the real sign-up form.
- `git grep -n "MOCK_TUTOR_REPLY"` shows it only in the provider and in tests.

## Not in this package
Choosing or configuring a real provider, budgets or routing (G13, G14).

=== G04
## Goal
The site stops telling learners that B2 is the level the Hungarian residency exam asks for, and says what is true instead.

## Why
`app/src/routes/+page.svelte` (around line 60) says: "Built for the B2 exam. The path runs from the alphabet to the level the Hungarian residency exam asks for." The tutor's system prompt in `app/src/lib/server/ai/tutor.ts` and `PRODUCT.md` say "B2 residency exam". Official pages read on 2026-12-27 name no language level for residence. What certain permanent-residence applicants must pass is the cultural knowledge exam (`kulturális ismereti vizsga`), written in Hungarian. See section 8.5 of the master plan. Honest labelling is one of the product's five principles.

**This package needs Jaypaul's approval of the wording before merge.** Open the pull request, then stop.

## Read first
- `PRODUCT.md`, `README.md`, `app/src/routes/+page.svelte`, `app/src/routes/about/+page.svelte`, `app/src/lib/server/ai/tutor.ts`
- Master plan section 8.5
- The official page: https://oif.gov.hu/factsheets/hungarian-cultural-knowledge-exam

## Steps
1. Run `git grep -n -i "residen"` and `git grep -n "B2 exam"` over `app/src`, `PRODUCT.md`, `README.md` and `docs/content-authoring.md`. List every hit in the pull request.
2. Replace the home page sentence with: "Built to reach B2. The path runs from the alphabet to B2, the level of the ECL upper-intermediate exam." Do not mention residence on the home page.
3. In the tutor prompt replace "toward the B2 residency exam" with "toward B2".
4. In `PRODUCT.md`, in the Users section, replace "the Hungarian B2 residency exam (provisionally ECL)" with "B2 (the ECL exam is the provisional target) and the cultural knowledge exam that permanent-residence applicants take". Change nothing else in that file.
5. Do not add legal claims anywhere. The exam pages that explain the rules are package E09.
6. Update any browser test that asserts the old text.

## Done when
- The pull request lists every place the claim appeared and shows before and after for each.
- `git grep -n -i "residency exam asks"` returns nothing.
- Screenshots of the home page before and after are in `docs/screens/G04/`.
- The pull request is open, labelled as waiting for Jaypaul, and not merged.

## Not in this package
Exam information pages (E09). Any other change to positioning or copy.

=== G05
## Goal
The content importer finds content through an explicit registry of content types, so new kinds of content (stories, grammar pages, drills, scenarios, exams) can be added in their own folders without breaking lessons or start-up.

## Why
`app/scripts/import-content.js` walks every folder under `app/content/` and treats it as a CEFR level; inside it, every subfolder must hold a `_module.yaml`. Adding `app/content/stories/` today would make the importer throw, and the importer runs when the production container starts. `collectAudioStrings()` in `app/scripts/audio-lib.mjs` walks the same way.

## Read first
- `app/scripts/import-content.js`, `app/scripts/content-schema.mjs`, `app/scripts/audio-lib.mjs`, `app/scripts/generate-audio.mjs`
- `app/src/lib/server/content/import.integration.test.ts`, `app/src/lib/server/content/audio-lib.test.ts`
- `docs/content-authoring.md`
- Master plan sections 7.4 and 7.6

## Steps
1. Create `app/scripts/content-types.mjs`. It exports a `contentTypes` array. Each entry is an object: `name`, `discover(contentDir)` returning the parsed and validated documents, `importAll(client, docs)` doing the database writes, and `audioStrings(docs)` returning the Hungarian strings that need audio, each marked as `paired` (two voices) or `single` (one voice).
2. Move the existing lesson, module and assessment logic into the first entry, named `course`. Its `discover` only enters folders whose name is exactly one of `A1`, `A2`, `B1`, `B2`, `C1`, `C2`. Behaviour for existing content must not change at all: same rows, same drift guard, same error messages.
3. Rewrite `import-content.js` as a short driver: discover and validate every type first, and only then open one transaction and run each type's `importAll`. Any top-level folder that no content type claims is an error naming the folder, so a typo cannot be silently ignored.
4. Change `collectAudioStrings()` to call each type's `audioStrings`. Keep its return value compatible with `generate-audio.mjs`.
5. Make the drift guard a shared helper `guardVersion(kind, id, version, hash, previous)` that later types reuse.
6. Add a section "Adding a content type" to `docs/content-authoring.md` and a short pointer in the handbook.
7. Tests: extend `import.integration.test.ts` with (a) a fixture tree containing an unknown top-level folder, expecting the error; (b) a fake second content type registered in the test, expecting both types to import in one run; (c) the existing lesson import producing identical rows before and after this change (compare a dump of `lessons`, `exercises`, `content_blocks`, `srs_items` for the fixture).

## Done when
- `npm run content:import` on the real content produces the same database contents as on `main`. Show the row counts for `modules`, `lessons`, `exercises`, `content_blocks`, `srs_items` and `assessments` before and after.
- `npm run audio:generate` reports nothing to generate.
- The three new tests pass.

## Not in this package
Adding any real new content type. Changing where audio is stored (G10).

=== G06
## Goal
Every answer a learner gives is stored as an event that can be sent twice without being counted twice, and one test guarantees that every table holding user data is exported and deleted with the account.

## Why
Today only totals are kept (`exercise_progress`, `lesson_progress`, `user_srs_state`). The new scheduler, the skill model, visitor progress and offline use all need the individual answers. Visitor progress and offline use send answers later, so the same answer may arrive twice. Separately, `app/src/routes/account/export/+server.ts` lists tables one by one, so each new table could be forgotten.

## Read first
- `app/src/lib/server/db/schema.ts`
- `app/src/lib/server/progress/record-attempt.ts` and its integration test
- `app/src/routes/api/attempts/+server.ts`, `app/src/routes/api/review/+server.ts`, `app/src/routes/api/speech/+server.ts`
- `app/src/routes/account/export/+server.ts`, `app/src/routes/account/+page.server.ts`, `app/src/routes/about/+page.svelte`
- Master plan section 7.6, items 3 and 4

## Steps
1. Add table `attempt_log`: `id` (bigserial primary key), `user_id` (uuid, cascade), `event_id` (uuid, not null), `exercise_id` (text, nullable), `source` (text: `lesson`, `assessment`, `review`, `drill`, `story`, `exam`), `result` (the existing `answer_class` enum), `ref` (text, nullable: what was answered when it is not an exercise, for example `story:<id>:<sentence>` or `drill:<id>:<frame>:<word>`), `answer_text` (text, nullable, cut to 500 characters), `duration_ms` (integer, nullable), `occurred_at` (timestamptz, not null), `received_at` (timestamptz, default now). Unique on (`user_id`, `event_id`). Index on (`user_id`, `occurred_at`).
2. Change `recordAttempt(userId, exerciseId, result)` to take an options object as a fourth argument: `{ eventId?, occurredAt?, answerText?, durationMs?, source? }`. Inside the existing transaction, insert the event first with `ON CONFLICT (user_id, event_id) DO NOTHING`. If nothing was inserted, return without changing any totals. When `eventId` is missing, generate one on the server, so old callers keep working. Clamp `occurredAt` to between 30 days ago and now.
3. In `/api/attempts`, accept the optional fields `eventId` (must be a UUID), `occurredAt` (ISO date), `answer` and `ms`, and pass them through. Do the same wherever `/api/review` and `/api/speech` record a result.
4. **Speaking is counted twice today, and this package fixes it.** `app/src/routes/api/speech/+server.ts` records the attempt itself, and then `app/src/lib/engine/components/Speaking.svelte` reports the result to the lesson page, which posts it to `/api/attempts` again. Make the Speaking component create one `eventId`, send it to `/api/speech`, and pass the same id when it reports the result, so the second write is ignored. Add a test that one spoken answer raises `attempts` by exactly one and updates the review schedule once.
5. In the exercise components' shared reporting path, generate `eventId` with `crypto.randomUUID()` when the learner answers, and send it with `occurredAt`. If the request fails, retry up to three times with the same `eventId`.
6. **Settings table.** Add `user_settings`: `user_id` (primary key, cascade) and `data` (jsonb, default `{}`). Add `app/src/lib/server/settings.ts` with `getSetting(userId, key, fallback)` and `setSetting(userId, key, value)`. Later packages store small per-learner preferences here and add no tables for them.
7. Add `attemptLog` and `settings` to the account export. Add one sentence to the privacy section of the About page saying that individual answers are stored so that review scheduling and progress can be worked out.
8. **User-data registry.** Create `app/src/lib/server/db/user-data.ts` exporting one list with an entry for every table that has a column referencing `users`. Each entry is one of: `{ table, export: [columns] }` (the columns that go into the account export); `{ table, exclude: 'reason' }` (not exported, for example `sessions`, which holds sign-in secrets); or `{ table, keep: 'reason' }` (the row survives account deletion with the user reference set to null, for audit records). Register the existing tables: `exercise_progress`, `lesson_progress`, `user_srs_state`, `feedback` and `ai_usage` are exported; `sessions` is excluded. Never export a password hash or a session token. Refactor the export endpoint to build its output from this list.
9. **Registry test.** `app/src/lib/server/db/user-data.integration.test.ts` reads `information_schema` for every foreign key that points at `users` and asserts that each table is in the list, and that its delete rule is `CASCADE`, or `SET NULL` when the entry is `keep`.

## Done when
- A test sends the same `eventId` twice and `exercise_progress.attempts` rises by one, not two.
- The registry test passes, and fails when you temporarily remove a table from the list (show the failure output).
- The account export now includes AI usage, and a test proves it contains no password hash and no session token.
- One spoken answer is counted once.
- Existing browser tests pass.

## Not in this package
Visitor progress (G08). Review history for the scheduler (P01 adds `review_log`).

=== G07
## Goal
The app has a shell that can hold everything this update adds: clear navigation on phone and desktop, a Today page frame, colours held in variables, and switches that keep unfinished areas out of the menu.

## Why
The site has a short top menu and a home page. This update adds reading, practice, a dictionary, grammar, speaking, writing and exams. Without a shell agreed first, each package would invent its own navigation. A learner on a phone, tired after work, must always see what to do next (`PRODUCT.md`, principle 1).

## Read first
- `PRODUCT.md` and `DESIGN.md` in full
- `app/src/routes/+layout.svelte`, `app/src/routes/+page.svelte`, `app/src/routes/+page.server.ts`, `app/tailwind.config.js`, `app/src/app.css`
- `app/e2e/home-momentum.spec.ts`, `app/e2e/lesson-nav.spec.ts`, `app/e2e/learn.spec.ts`
- If the `impeccable` skill is available, load it before designing.

## Steps
1. **Feature switches.** Create `app/src/lib/features.ts` exporting the list of destinations: `today` (`/`), `learn` (`/learn`), `read` (`/read`), `practice` (`/practice`), `dictionary` (`/dictionary`), `grammar` (`/grammar`), `speak` (`/speak`), `write` (`/write`), `exams` (`/exams`), `review` (`/review`), `tutor` (`/tutor`). Each has an English label, a Hungarian label and an `enabled` flag. `today`, `learn`, `review` and `tutor` are always on. The others are on only when named in the comma-separated environment variable `PUBLIC_FEATURES`. The menu shows enabled destinations only. Later packages switch their own destination on in `scripts/dev-env.sh` and in the release notes.
2. **Labels.** English first with the Hungarian beside it: Today · `Ma` (today), Learn · `Tanulás` (learning), Read · `Olvasás` (reading), Practice · `Gyakorlás` (practice), Dictionary · `Szótár` (dictionary), Grammar · `Nyelvtan` (grammar), Speak · `Beszéd` (speech), Write · `Írás` (writing), Exams · `Vizsgák` (exams), Review · `Ismétlés` (revision), Tutor · `Tanár` (teacher), More · `Több` (more). Have these checked by the second-model step before merge.
3. **Navigation.** Under 768 px wide: a bottom bar with at most five items (Today, Learn, the next two enabled destinations, More), each at least 44 px tall. "More" opens a page at `/more` listing every other enabled destination, the account and About. At 768 px and above: the top bar, with overflow going into a "More" menu. Keep the existing skip link and the visible focus rings.
4. **Today page frame.** Restructure `/` for signed-in learners into an ordered list of "next up" cards rendered from an array returned by `load`. For now the array holds what the page already shows (continue lesson, reviews due). Later packages add cards. Signed-out visitors keep the current landing content.
5. **Colour variables.** Move the colours named in the table in `DESIGN.md` into CSS custom properties in `app/src/app.css` (for example `--color-action`, `--color-surface`, `--color-card`, `--color-text`), map them in `app/tailwind.config.js`, and replace hard-coded Tailwind colour classes in the layout and home page with the mapped names. Do not add a dark theme.
6. Update `DESIGN.md`: the navigation component, the feature switches, the colour variables.
7. Update the browser tests that click the old menu. Add a test that the bottom bar appears at 390 px and the top bar at 1280 px, and call `expectNoA11yViolations` on `/` and `/more`.

## Done when
- With `PUBLIC_FEATURES` empty, the menu shows exactly Today, Learn, Review and Tutor, and no link leads to a missing page.
- With `PUBLIC_FEATURES=read,practice`, those two appear, and their routes show a plain "not built yet" page that is excluded from the sitemap.
- Screenshots at both widths of the home page (signed out and signed in) and `/more` are in `docs/screens/G07/`.
- All browser tests pass.

## Not in this package
A dark theme. The content of any new destination. The Today session logic (P16).

=== G08
## Goal
A visitor without an account can do lessons and see their progress on that device, and when they create an account their progress is kept.

## Why
Lessons are already readable without an account, but answers are thrown away: `/api/attempts` returns 401 when signed out. Asking for sign-up before any value has been given is the main reason visitors leave.

## Read first
- `app/src/routes/learn/[lessonId]/+page.svelte` and `+page.server.ts`, `app/src/lib/engine/ExerciseHost.svelte`
- `app/src/routes/api/attempts/+server.ts`, `app/src/lib/server/progress/record-attempt.ts`
- `app/src/routes/signup/+page.server.ts`, `app/src/routes/login/+page.server.ts`, `app/src/routes/logout/+server.ts`
- Master plan section 7.6, item 3

## Steps
1. Create `app/src/lib/guest-progress.ts`: a small store over `localStorage` under the key `lh.guest.v1`. It holds an array of events with the same shape `/api/attempts` accepts (`exerciseId`, `result`, `eventId`, `occurredAt`), capped at 2,000 with the oldest dropped first.
2. When a signed-out visitor answers an exercise, save the event to that store and do not call the server. The lesson page shows which exercises are done from the store.
3. After a visitor completes their first lesson, show one dismissible line: "Create a free account to keep your progress on every device." Show it once per browser session. No pop-up.
4. Add `POST /api/progress/merge`, for signed-in users only. The body is `{ events: [...] }` with at most 2,000 events. It validates every `exerciseId` exists, sorts by `occurredAt`, and calls `recordAttempt` for each with its `eventId`, so sending twice is harmless. It returns how many were new.
5. After a successful **sign-up**, the client sends the stored events to the merge endpoint and clears the store.
6. After a successful **sign-in** to an existing account: if the store is empty, do nothing. If the store has events and the account has no progress, merge and clear. If both have progress, ask once: "This device has progress from before you signed in. Add it to your account?" with Add and Discard. Never merge silently into an account that already has progress.
7. On sign-out, clear the store.
8. Browser tests: (a) a visitor answers two exercises, reloads and still sees them done; (b) visitor answers, signs up, and `/learn` shows the lesson in progress; (c) visitor answers, signs in to an account that already has progress, and sees the question.

## Done when
- The three browser tests pass.
- Sending the same merge request twice changes nothing the second time. Show this in a test.
- Screenshots of the banner and of the merge question are in `docs/screens/G08/`.

## Not in this package
Review scheduling for visitors: review needs an account. Offline support (X01).

=== G09
## Goal
The site can count visits and a small set of named actions without cookies and without sending data to a third party, switched on only when configured.

## Why
The plan sets targets for reach. Without numbers nobody can tell whether a change helped.

## Read first
- `deploy/hal/nyolc.yml`, `deploy/hal/app-nyolc.yml`, `deploy/hal/bootstrap-db.sql` (the patterns to copy)
- `docs/runbooks/hal-deploy.md`
- `app/src/routes/+layout.svelte`, `app/src/routes/about/+page.svelte`
- Umami's self-hosting documentation: https://umami.is/docs/install

## Steps
1. Add `deploy/hal/umami.yml`: a service definition for Umami following the conventions in `nyolc.yml` (no host port, the same networks, the same style of labels). It uses its own database and role on the shared Postgres. Pin an exact image version.
2. Add `deploy/hal/bootstrap-umami-db.sql` (create role and database) and `deploy/hal/app-umami.yml` (the routing rule), copying the patterns of the existing files. Use placeholders for every secret.
3. In the app, add `app/src/lib/analytics.ts` exporting `track(name, props?)`. It does nothing unless both `PUBLIC_UMAMI_URL` and `PUBLIC_UMAMI_SITE_ID` are set and the browser's Do Not Track setting is off. In `+layout.svelte` add the Umami script tag under the same two conditions.
4. Define the event names in one exported constant and use them: `signup`, `lesson_start`, `lesson_complete`, `review_session`, `story_open`, `story_complete`, `drill_session`, `tutor_message`, `exam_start`, `exam_finish`. Wire the first four now. Later packages wire their own.
5. Never send an email address, a user id or any answer text as an event property. Add a unit test that `track` strips any property whose name contains `email`, `user` or `answer`.
6. Update the privacy section of the About page: what is counted, that there are no cookies, and that it runs on the project's own server.
7. Add a section to `docs/runbooks/hal-deploy.md` describing how the release package installs it.

## Done when
- With the two variables unset, the built pages contain no analytics script (check the page source in a browser test).
- With them set to a dummy address, the script tag is present and `track('lesson_start')` makes a request to that address (use Playwright's request interception).
- The property-stripping test passes.

## Not in this package
Installing anything on the production host (the release package does that). Return-rate statistics (X02).

=== G10
## Goal
Audio lives outside git. A committed manifest says which audio exists. Single-voice audio is possible. Generation stops before it overspends the monthly ElevenLabs allowance. In production a plain file server serves the files.

## Why
There are 998 MP3s (19 MB) committed today. This update adds an estimated 1.35 million characters of speech, several gigabytes. Three things in the code assume audio is on disk in both voices: `withAudio()` in `app/scripts/import-content.js` checks that both files exist; `app/Dockerfile` copies `static/` into the image; and `forVoice()` in `app/src/lib/voice.ts` swaps `/audio/f/` for `/audio/m/`.

## Read first
- `app/scripts/audio-lib.mjs`, `app/scripts/generate-audio.mjs`, `app/scripts/import-content.js`, `app/scripts/content-types.mjs`
- `app/src/lib/voice.ts`, `app/src/lib/engine/components/AudioButton.svelte`
- `app/src/lib/server/content/audio-lib.test.ts`
- `app/Dockerfile`, `deploy/hal/nyolc.yml`, `deploy/hal/app-nyolc.yml`, `docs/runbooks/hal-deploy.md`
- Master plan section 7.6, items 5 and 6, and section 12

## Extra setup
ffmpeg, and the ElevenLabs key from the password store (use the `secret` skill, search for "elevenlabs"), exported as `ELEVENLABS_API_KEY`.

## Steps
0. **Terms first.** Read ElevenLabs' current terms for the plan in use and write down, in `docs/licences.md`, what they say about publishing and redistributing generated audio, with the address and the date read. Bundles of audio must not be made public by this package whatever the answer: they go to a **private** companion repository, `learninghungarian-assets`, as release assets. If that repository does not exist, ask the orchestrating session to create it (private) and stop until it exists. Do not create a public release holding audio.
1. **Manifest.** Create `app/audio-manifest.json`, committed. For each audio id it holds `text`, `chars`, `bundle` (the name of the bundle that holds the files) and `files`: a list of `{ voice, sha256 }`, each optionally with `source`, `author`, `licence` and `sourceUrl` for recordings that are not generated. Write `app/scripts/audio-manifest.mjs` with functions to load, add to and verify it. Fill it from the 998 existing files, with bundle name `in-git`.
2. **Folder per voice.** The address of a clip is `/audio/<voice>/<id>.mp3`. The id is still the hash of the text, so the same text in another voice never collides. Voice keys: `f` and `m` are the paired default voices; `n` is single-voice audio that is not swapped; any other registered key (for example `piper-anna` or `commons`) is an extra voice. Keep the list of keys in `audio-lib.mjs`. `forVoice()` already leaves non-paired addresses alone because it only replaces `/audio/f/`. Add a unit test that says so. Add `audioUrlFor(text, voice)`.
3. **Importer checks the manifest, not the disk.** Change `withAudio()` to require that the id is in the manifest with the expected voices. A missing id is still a hard error. Files need not be present. This lets an agent work without downloading gigabytes.
4. **Verify command.** Add `npm run audio:verify`: every manifest entry has its files on disk with the right checksum, and no file lacks a manifest entry. The release packages run it.
5. **Ignore new audio in git.** Add `app/static/audio/.gitignore` so that new files under `f/`, `m/` and `n/` are ignored. Files already tracked stay tracked. Do not remove existing audio from git and do not rewrite history.
6. **Bundles.** `npm run audio:pack -- <bundle-name>` makes a tar file of every file whose manifest bundle is that name, in a `dist-audio/` folder that is git-ignored. `npm run audio:push -- <bundle-name>` uploads it to the private assets repository with `gh release create audio-<bundle-name> --repo <owner>/learninghungarian-assets ...` or `gh release upload`. `npm run audio:pull` downloads and unpacks every bundle named in the manifest that is not yet on disk, with `gh release download --repo ...`. Read the repository name from one constant.
7. **Quota guard.** Before generating, `generate-audio.mjs` calls `GET https://api.elevenlabs.io/v1/user/subscription`, adds up the characters it is about to send, and refuses to start if usage would pass `AUDIO_QUOTA_SHARE` (default 0.8) of the limit, printing the numbers. Add `--dry-run` (print the count and the estimate only) and `--limit <chars>`. On the first run, generate one 100-character string and compare the usage before and after, to confirm that one character costs one credit on the `eleven_v3` model. Record the result in `docs/content-authoring.md`.
8. **No tail-trim on sentences.** `trimTail()` cuts at the first silence longer than a second. That was written for single words and would cut a sentence with a pause. Apply it only to strings with no space in them.
9. **Static file server.** Add `deploy/hal/nyolc-static.yml`: an `nginx:alpine` service that serves a mounted volume read-only at `/audio/` and `/img/`, with long cache headers and byte-range support. Add a routing rule file so that requests for the site's host with path prefix `/audio/` or `/img/` go to this service, ahead of the app. Add a section to the deploy runbook: before a release, run `audio:pull` and `audio:verify` on the workstation, then copy `static/audio/` to the volume. The image keeps copying `static/`, so nothing breaks if the file server is absent.
10. **Optional base address.** `AudioButton.svelte` prefixes audio addresses with `PUBLIC_AUDIO_BASE_URL` when it is set. The default is empty, meaning the same site.
11. Update `docs/content-authoring.md`: the new commands, the single-voice kind, and the quota guard.

## Done when
- `npm run audio:verify` passes on a checkout of `main` with no downloads.
- With an id removed from the manifest, `npm run content:import` fails naming it. With the files deleted but the manifest intact, it passes.
- `npm run audio:generate -- --dry-run` prints the characters needed (zero now) and the current allowance.
- A round trip is shown: generate one new single-voice clip in a scratch branch, pack, push to a release named `audio-test-g10` on the private assets repository, delete it locally, pull, verify. Then delete that test release and say so in the pull request.
- `docs/licences.md` records what the ElevenLabs terms say, with the date. If they restrict publishing generated audio in a public repository, say so prominently in the pull request: 998 generated clips are already committed in this public repository, and what to do about them is the owner's decision.
- The nginx configuration is tested locally with `docker run`: a byte-range request returns status 206.

## Not in this package
Checking what the audio sounds like (G11). Moving the existing 998 files out of git.

=== G11
## Goal
Every newly generated clip is checked by transcribing it and comparing the result with the text it was made from. Doubtful clips are regenerated automatically and the rest are listed for a human to hear.

## Why
The `eleven_v3` model occasionally mispronounces, adds stray sounds or drops a word. During the last content batch this check was done by hand and 19 of 24 doubtful clips were fixed by regenerating. At the scale of this update it must be automatic.

## Read first
- `app/scripts/generate-audio.mjs`, `app/scripts/audio-manifest.mjs`
- `app/src/lib/server/speech/stt.ts` (how the app calls the speech service)
- `app/src/lib/engine/validate.ts` (`normalize`, `stripDiacritics`)

## Extra setup
Run the same speech service as production, locally:
```bash
docker run -d --name lh-whisper -p 9000:9000 -e ASR_MODEL=small -e ASR_ENGINE=faster_whisper \
  onerahmet/openai-whisper-asr-webservice:v1.10.0
```
If the workstation's graphics card is free, use the image tag ending in `-gpu` and `ASR_MODEL=large-v3` for better accuracy. Say which you used.

## Steps
1. Add `app/scripts/audio-qa.mjs` and the npm script `audio:qa`. For each clip not yet checked (keep a `qa` field per file in the manifest: `pass`, `flagged` or `listen`), post the file to `http://localhost:9000/asr?output=json&language=hu&task=transcribe`, in the same way `stt.ts` does.
2. Compare the transcript with the source text after: `normalize()`, removing all punctuation, and writing digits as words on both sides (write a small Hungarian number-to-words helper for 0 to 9999 and test it). Compute the word error rate.
3. Rules. For strings of three words or more: pass at a word error rate of 0.15 or less. For one- and two-word strings, speech recognition is unreliable (it once heard `nyolc` (eight) as "Dolz"), so do not judge by the transcript. Check the duration instead: between 0.4 and 3.5 seconds, with no silence longer than 0.6 seconds in the middle (use ffmpeg's `silencedetect`).
4. A failing clip is regenerated, up to three times, keeping the best. A clip that still fails is marked `listen`.
5. Write `audio-qa-report.md`: counts, and a table of `listen` clips with their text, transcript and file path. Add `--sample N` to copy N random passing clips and every `listen` clip into `dist-audio/listen/`, so they can be attached to a pull request for a human to hear.
6. Regeneration goes through the quota guard from G10.
7. Unit tests for the number helper, the comparison and the rules, with fixed inputs.

## Done when
- Running `audio:qa` over the existing 998 clips completes. The report is committed to `docs/audio-qa/2026-baseline.md`.
- Clips it marks `listen` in the existing set are listed in the pull request. Do not regenerate existing live audio in this package; that needs a decision per clip.
- Unit tests pass.

## Not in this package
Changing voices or models. Fixing existing clips.

=== G12
## Goal
The site credits every outside source it uses, the repository says what must not be used, and the rules for per-item credit are written down.

## Why
The dictionary, frequency list, language model and example sentences come from sources that require credit, and some require that derived data keeps the same licence. Later packages depend on these rules, so this package must not wait for any decision.

## Read first
- `LICENSE`, `README.md`, `app/src/routes/about/+page.svelte`, `app/src/routes/+layout.svelte` (the footer)
- Master plan section 14

## Steps
1. Add a public page `/credits` with a table: source, what it is used for, licence, link. Fill it from plan section 14, "used" rows only. Link it from the footer and from the About page. Later packages add their own rows.
2. Add `NOTICE.md` at the repository root with the same information for people reading the code.
3. Add `docs/licences.md` with two lists. "May be used", with the conditions for each. "Must not be used": MEK library files, ECL and Origó papers, exam textbooks, the emMorph database, ARASAAC symbols, and the XTTS, F5 and MMS speech models. Then a rule: any data taken item by item from Tatoeba or Wikimedia Commons must store, for each item, the source id or address, the author and the licence, must show them where the item is shown, and must carry them into every export.
4. Do not change `LICENSE` in this package (that is G16).
5. Browser test: `/credits` loads, has a row for Wiktionary, and passes `expectNoA11yViolations`.

## Done when
- `/credits` is live in the test stack, linked from the footer, with a screenshot in `docs/screens/G12/`.
- `docs/licences.md` and `NOTICE.md` exist.

## Not in this package
Changing `LICENSE` or the licence of any content (G16).

=== G16
## Goal
`LICENSE` names the right copyright holder, and the owner has decided how the course's own content is licensed.

## Why
`LICENSE` reads "Copyright (c) GitHub, Inc.", left over from a template. The course's own lessons and stories have no stated licence apart from that file. Both are public statements that are hard to take back.

**This package needs Jaypaul's decision. Open the pull request, then stop. Nothing else depends on it.**

## Read first
- `LICENSE`, `NOTICE.md`, `docs/licences.md`, `app/src/routes/credits/+page.svelte`

## Steps
1. In `LICENSE` change the copyright line to `Copyright (c) 2025-2026 Jaypaul Barrow` and leave the MIT text as it is.
2. In the pull request body ask two questions, each with the default that applies if there is no answer:
   - Is that copyright line right? Default: the pull request stays open.
   - Should the course's own lessons and stories be licensed CC BY-SA 4.0, so that others may reuse them with credit and under the same terms? Default: nothing changes, and only the dictionary data derived from Wiktionary is marked CC BY-SA.
3. If the answer to the second question is yes: add a file `CONTENT-LICENSE.md` stating that everything under `app/content/` is CC BY-SA 4.0, add a line to `/credits` and `NOTICE.md`, and note in `docs/licences.md` that generated audio is not covered until the terms recorded there allow it.

## Done when
- The pull request is open, labelled as waiting for Jaypaul, with both questions and their defaults.
- After his answer, the files match the answer and the pull request is merged.

## Not in this package
Any other licence question.

=== G13
## Goal
A repeatable test that measures how well a language model corrects, explains and scores learner Hungarian, a comparison of the candidate models, and a recommendation of which model to use for which job and what it would cost.

## Why
No public benchmark covers Hungarian grammar correction for learners. Choosing a model by reputation risks giving learners wrong corrections with confidence. The production host's graphics cards are in use and its CPU cannot run a capable model at useful speed, so speed on real hardware has to be measured as well.

## Read first
- `app/src/lib/server/ai/tutor.ts` (the system prompt in use), `app/src/lib/server/ai/provider.ts`
- `docs/content-authoring.md` ("The hard-won rules")
- Master plan sections 7.1, 8.4 and 12
- Before picking hosted model names or prices, load the `claude-api` skill if you have it, and read the providers' current model and pricing pages. Do not use names or prices from memory.

## Extra setup
- For local models: install Ollama on the workstation (`curl -fsSL https://ollama.com/install.sh | sh`).
- Hosted models: only if the orchestrating session confirms a key approved for this purpose. Spend at most 5 US dollars. The runner must print a running total and stop at the limit.

## Steps
1. Create `tools/ai-bench/` (plain Node, no new dependency in `app/`). It contains `cases/correction.yaml`, `cases/leave-alone.yaml`, `cases/explain.yaml`, `cases/essay.yaml`, `run.mjs`, `providers.example.json` and `README.md`.
2. **Correction, 60 cases.** Each has a learner sentence containing exactly one error, the list of accepted corrected sentences, the error tag and the level. Cover these tags at least six times each: indefinite used where definite is needed, definite used where indefinite is needed, wrong case, missing accusative, vowel harmony, word order with a focused element, possessive ending, verbal prefix position, plural after a number, and `van` wrongly kept or dropped.
3. **Leave alone, 20 cases.** Correct sentences a model must not "fix".
4. **Explain, 20 cases.** A learner question and the list of facts a right answer must contain.
5. **Essay, 6 cases.** Short learner texts at A2, B1 and B2 with planted errors, each scored twice by the same model, to measure whether its scores are consistent.
6. These cases are **constructed**, not taken from real learners. Say so in the README. Each case is drafted by you and then checked by two other model families, one after the other:
   ```
   codex exec "<prompt naming the file and asking for: every Hungarian string checked, every accepted answer checked, any other valid correction that is missing>" -s read-only
   gemini -p "<the same prompt>"
   ```
   Judge each finding. Drop any case the two disagree about and that you cannot settle. Record `reviewedBy` on each case.
7. **Runner.** For each provider in `providers.json` (base address, model, and price per million tokens in and out, with the address of the pricing page and the date read), send each case with the production tutor prompt. Score: correction is right if the output contains one of the accepted sentences after `normalize()`; leave-alone is right if the output does not change the sentence; explain is the share of required facts present; essay is the difference between the two scores. Record latency and tokens.
8. **Candidates.** At least three open models that fit in 24 GB, chosen after reading the current Hungarian leaderboards (HuLU, OpenHuEval); the model already running on the production host if the orchestrating session provides an address for it; and, if approved, two hosted models of different sizes.
9. **Speed on real hardware.** For the best local model, also run ten cases with the model limited to CPU, and report seconds per reply.
10. Write `docs/ai-bench/results-<date>.md`: a table of model against category accuracy, median latency and cost per 1,000 calls; a recommendation per job (chat correction, explain a mistake, writing feedback, conversation); and a plain statement of whether any free local option is good enough and fast enough.

## Done when
- `node tools/ai-bench/run.mjs --provider <name>` runs end to end and writes a results file.
- At least three models are compared in `docs/ai-bench/`.
- The README states how the cases were made and checked, and that no native speaker has reviewed them.
- The pull request lists what was spent.

## Not in this package
Changing which model the site uses (G14 and the release package). Any change under `app/`.

=== G14
## Goal
Each AI job is routed to a provider by configuration, and a monthly budget in dollars is enforced so that parallel requests cannot pass it.

## Why
Different jobs need different models, and the site must never run up a bill. Today `app/src/routes/api/tutor/+server.ts` checks the learner's daily quota before the call and records usage after it, so several requests arriving together can all pass the check. That is acceptable for a daily message count, but not for a hard money limit.

## Read first
- `app/src/lib/server/ai/provider.ts`, `metering.ts`, `metering.integration.test.ts`, `tutor.ts`
- `app/src/routes/api/tutor/+server.ts`, `app/src/routes/admin/feedback/+page.server.ts` (how admin pages are guarded)
- `docs/ai-bench/` (the results from G13)
- Master plan section 7.6, item 10

## Steps
1. Add table `ai_budget`: `month` (text `YYYY-MM`, primary key), `reserved_usd` and `spent_usd` (numeric(10,4), default 0).
2. Add `app/src/lib/server/ai/routes.ts`. The jobs are `tutor_chat`, `explain_mistake`, `writing_feedback`, `conversation_turn` and `exam_scoring`. `routeFor(job)` reads the environment variable `AI_ROUTES` (JSON mapping job to `{ provider, model, baseUrl?, maxTokens }`) and falls back to the existing single-provider variables for any job not listed.
3. Add `app/src/lib/server/ai/budget.ts`. Prices come from `AI_PRICES` (JSON mapping model to `{ inPerMTok, outPerMTok }`). A model with no price is treated as free only if its provider is `openai-compat`. For a hosted provider a missing price is an error.
   - `reserve(job, estInputTokens, maxOutputTokens)` computes the worst-case cost and runs one statement: insert the month row if missing, then `UPDATE ai_budget SET reserved_usd = reserved_usd + $cost WHERE month = $m AND spent_usd + reserved_usd + $cost <= $cap RETURNING ...`. If no row comes back, throw `AiUnavailableError` with reason `budget`. The cap is `AI_MONTHLY_BUDGET_USD`, default 0.
   - `settle(reservation, actualIn, actualOut)` moves the real cost from reserved to spent and releases the rest. If the provider returned no usage numbers, settle at the reserved amount.
   - If the call throws or times out, release the reservation in a `finally` block.
   - A process that dies mid-call would leave its reservation behind for ever. So keep each open reservation as a row in a table `ai_reservations` (`id`, `month`, `usd`, `created_at`), and have `reserve()` first release every reservation older than five minutes (the provider timeout is two minutes).
4. Change `chat(messages, opts)` to take `opts.job` (required), and wrap the provider call in reserve and settle. A cap of 0 with a hosted route means the job is unavailable. A free local route is never blocked by the cap.
5. `aiAvailable(job)` returns false when the route is unconfigured in production, or when the remaining budget is below the worst-case cost of one call.
6. Keep the per-learner daily quota exactly as it is.
7. Add an admin page `/admin/ai`, guarded like `/admin/feedback`: this month's cap, reserved, spent, and calls per job from `ai_usage`.
8. Tests. Unit: routing fallbacks and cost arithmetic. Integration: 20 `reserve()` calls in parallel against a cap that fits only five, and exactly five succeed; a timeout releases its reservation; a reservation older than five minutes is released by the next `reserve()`.

## Done when
- The parallel-reservation test passes.
- With `AI_MONTHLY_BUDGET_USD=0` and a hosted route, the tutor page shows the unavailable notice from G03.
- A screenshot of `/admin/ai` is in `docs/screens/G14/`.

## Not in this package
Streaming replies. Choosing the live provider (the release package, after Jaypaul decides).

=== G15
## Goal
Search engines can find and describe every public page: there is a sitemap that page types add themselves to, one helper for page titles and descriptions, structured data for the course, share images, and a performance budget that tests enforce.

## Why
Dictionary, grammar and story pages are how most new learners will find the site. Each later package must be able to add its pages to search with one line.

## Read first
- `app/src/routes/+layout.svelte`, `app/src/routes/+page.svelte`, `app/src/routes/learn/+page.svelte`, `app/src/routes/learn/[lessonId]/+page.svelte` and `+page.server.ts`
- `app/src/lib/features.ts`, `docs/build-agent-handbook.md` (the "Public pages" placeholder)

## Steps
1. **Sitemap registry.** Create `app/src/lib/server/seo/sitemap.ts` exporting `registerSitemapSource(name, fn)`, where `fn` returns an array of `{ path, lastmod? }`. Register the sources `static` (home, `/learn`, `/about`, `/credits`) and `lessons` (every published lesson). Add the route `app/src/routes/sitemap.xml/+server.ts`, which combines all sources. If there are more than 40,000 addresses, serve a sitemap index with one child sitemap per source.
2. **`robots.txt`** route: allow everything except `/admin`, `/account`, `/api` and `/more`, and point to the sitemap. The base address comes from `ORIGIN`.
3. **Metadata helper.** Create `app/src/lib/seo/Meta.svelte` taking `title`, `description`, `path`, an optional `image`, and `noindex`. It writes the title, description, canonical link, Open Graph and Twitter tags. Use it on the home page, `/learn`, lesson pages, `/about` and `/credits`. Lesson descriptions come from the lesson's first objective.
4. **Structured data.** A `Course` JSON-LD block on `/learn`, and a `LearningResource` block on each lesson page (name, level, time required, and that it is free).
5. **Share image.** One static 1200x630 image at `app/static/og-default.png`, in the site's colours with the name and the line "Learn Hungarian, free, zero to B2". Per-page images are out of scope.
6. **Performance budget.** Add `app/e2e/perf.spec.ts`. For the home page, `/learn` and one lesson page, at phone width, assert that the transferred JavaScript is under 200 kB compressed and that the page makes fewer than 25 requests (read these from Playwright's network events). Export a helper `expectWithinBudget(page)` from `app/e2e/helpers/perf.ts` for later packages. If the current pages fail, lower their weight. Do not raise the budget.
7. **Lighthouse script.** Add `scripts/lighthouse.sh <path>`, which runs Lighthouse (`npx lighthouse`) against the test stack at phone settings and prints the four scores. The release packages use it. Record today's scores for the home page, `/learn` and a lesson in the pull request.
8. Fill in the "Public pages" section of the handbook: call `registerSitemapSource`, use `Meta`, call `expectWithinBudget` and `expectNoA11yViolations` in a browser test.

## Done when
- `/sitemap.xml` lists the home page, `/learn`, `/about`, `/credits` and all 58 published lessons, and nothing under `/admin` or `/api`.
- The performance test passes on the three pages.
- Lighthouse scores for the three pages are in the pull request.
- `curl -s localhost:$PORT/learn | grep -c 'application/ld+json'` prints at least 1.

## Not in this package
Pages that do not exist yet. Analytics.

=== L0
## Goal
Phase 0 is live: the corrected tutor behaviour, the new shell, visitor progress, analytics, the credits page, the audio file server and the search foundation.

## Why
Each phase ends with a release so that the site improves steadily and problems surface while the changes are small.

**This package changes the live site. It needs Jaypaul's go-ahead before step 6.** Do steps 1 to 5, post the summary, and wait.

## Read first
- `docs/runbooks/hal-deploy.md` in full
- The pull requests of every package in this phase, for their release notes

## Steps
1. Confirm every package this issue is blocked by is closed and merged. G04 (the residency-exam wording) and G16 (the licence file) wait for Jaypaul's decisions and do not block this release. If either is still open, say so in the summary.
2. On a clean checkout of `main`: `scripts/dev-setup.sh && scripts/verify.sh`.
3. Run `npm run audio:pull && npm run audio:verify`.
4. Run `scripts/lighthouse.sh` on `/`, `/learn` and one lesson. All four scores must be 95 or more on each page. If one is not, stop and report it.
5. Write or update the help page: a route `/help` with one section per feature a learner can now use, each with a screenshot taken from the test stack. This is the product manual, and it must match what was tested. Then post a summary on this issue: what will change for learners, the new environment variables and stack files the production host needs (from each package's release notes), and the rollback step.
6. After the go-ahead: back up the database (runbook section 7). Copy the new stack files and add the variables. Copy the audio volume. Build and ship the image (runbook section 6).
7. Check the live site with a headless browser: home page, a lesson, the tutor page (it must show either a real reply or the unavailable notice, never mock text), `/credits`, `/sitemap.xml`, and one audio file returning status 206 for a byte-range request. Save screenshots under `docs/screens/L0/live/`.

## Done when
- The live `/health` returns 200 and the live checks in step 7 pass, with screenshots.
- The help page is live.
- A comment on this issue records the image revision deployed, the backup file name and the time.

## Not in this package
Any code change other than the help page. If a check fails, roll back as the runbook describes and report.
