# Build-agent handbook

For anyone, person or agent, who builds a package of the Magyarul update. Read it before you change anything. If it disagrees with the code, the code is right: say so on your issue.

## What the project is

Magyarul is a free Hungarian course from zero to B2, a SvelteKit and Postgres web app at https://magyarul.nyolc.cc. The app is in `app/`, and its lessons are YAML files in `app/content/`.
Read [README.md](../README.md), then [CLAUDE.md](../CLAUDE.md). Before touching the interface, also read [PRODUCT.md](../PRODUCT.md) and [DESIGN.md](../DESIGN.md).
What is being built and why is in the [master plan](superpowers/specs/2026-12-27-magyarul-ultra-update-master-plan.md). Each package is one GitHub issue.

## Tools to install

`scripts/dev-setup.sh` checks the tools every package needs and prints the install command for anything missing. The scripts are written for Linux.

| Need | Tool | Install |
|---|---|---|
| App | Node 24 and npm | `nvm install 24` |
| Database | Docker, for one Postgres 16 container that all worktrees share | `sudo apt-get install -y docker.io`. `dev-setup.sh` creates the container. |
| App dependencies | npm packages | `dev-setup.sh` runs `npm ci` |
| Database tests | `DATABASE_URL`, migrations, content with drafts | `dev-setup.sh` does all three |
| Browser tests | Playwright's Chromium and Firefox | `dev-setup.sh` installs them. If a browser reports missing system libraries: `cd app && sudo npx playwright install-deps` |
| Scripts | git, python3, shellcheck, curl, `ss`, `flock` | `sudo apt-get install -y git python3 shellcheck curl iproute2 util-linux` |
| Audio | ffmpeg | `sudo apt-get install -y ffmpeg` |
| Audio generation and the audio check (`audio:qa`) only | An ElevenLabs key from the password store | See "Secrets" below |
| GitHub | `gh`, signed in, with rights to read the repository's Actions setting | `sudo apt-get install -y gh && gh auth login` |
| Language service packages only | Python 3.12 through `uv`, spaCy 3.8, the HuSpaCy model, hunspell | `curl -LsSf https://astral.sh/uv/install.sh \| sh`; `sudo apt-get install -y hunspell hunspell-hu`; spaCy and the model come from the service's lock file |
| Local speech packages only | The same Whisper image as production | `docker run -d -p 127.0.0.1:9000:9000 -e ASR_MODEL=small -e ASR_ENGINE=faster_whisper onerahmet/openai-whisper-asr-webservice:v1.10.0` |
| Reviews of Hungarian | Codex CLI and Gemini CLI | Already on the workstation |
| Images | Python, `uv`, Codex CLI (Antigravity fallback) | [Making pictures](story-authoring.md#making-pictures). Never use the workstation graphics card. |
| Load test (X05 only) | k6 | Grafana's apt repository, per its install page |

**If `sudo` says "no new privileges"**, your shell is not allowed to use it directly. Put this in front of the command instead of `sudo`:

```bash
systemd-run --user --pipe --wait --quiet --collect sudo -n apt-get install -y shellcheck
```

**Secrets.** Most packages need none. When one does, read it from the password store (the `secret` skill) straight into an environment variable, in the same command that uses it. Never print, log, commit or paste it.

## Starting a package

1. Check that every issue under "Blocked by" is closed. If one is open, stop.
2. Get a branch in your own worktree. Never work in the primary checkout. The branch is named `type/short-description`, with a type from feat, fix, docs, style, refactor, perf, test, build or chore.

   **You were given a worktree** (your working directory is already one, made for you). Do not make another:

   ```bash
   git fetch origin && git switch -c <branch> origin/main
   ```

   **You were not.** Make one next to the primary checkout:

   ```bash
   git fetch origin
   git worktree add ../lh-<package id> -b <branch> origin/main
   cd ../lh-<package id>
   ```

   `git rev-parse --git-dir` tells you which you have: a path containing `/worktrees/` is a worktree, and plain `.git` is the primary checkout.

3. Set up, then prove that everything passes before you change anything:

   ```bash
   scripts/dev-setup.sh && scripts/verify.sh
   ```

   If this fails on a branch with no changes, report it on your issue and stop.

4. Read every file under "Read first" in the issue.

When the package is merged, remove what you made. The first three lines apply to every worktree, the last only to one you made yourself:

```bash
scripts/test-stack.sh down
source scripts/dev-env.sh && docker compose -p "lh-nlp-$LH_SLUG" -f docker-compose.yml --profile nlp --profile pron down --rmi local
source scripts/dev-env.sh && for db in "$LH_DB" "$LH_DB"_{content,lock,import,levels}; do docker exec pg-dev dropdb -U hungarian --if-exists --force "$db"; done
cd .. && git worktree remove lh-<package id>
```

## Daily commands

Run these from the root of your worktree.

| Command | What it does |
|---|---|
| `scripts/dev-setup.sh` | Brings everything up to date. Run it again after merging `main`. |
| `scripts/dev-setup.sh --reset-db` | The same, but first drops and recreates this worktree's database. |
| `scripts/dev-setup.sh --with-nlp` | Also builds and starts the language service in Docker, on port `LH_PORT` + 5000, and `dev-env.sh` then sets `NLP_BASE_URL`. |
| `cd services/nlp && uv run pytest` | The language service's tests. `verify.sh` does not run them: run them when you change it. |
| `scripts/dev-setup.sh --with-pron` | Also builds and starts the pronunciation service in Docker, on port `LH_PORT` + 6000, and `dev-env.sh` then sets `PRON_BASE_URL` to it. The first build downloads about 3 GB, and it needs up to 4 GB of memory. |
| `cd services/pron && uv run pytest` | The pronunciation service's tests, without its models. `verify.sh` does not run them either. If you change `judge.py`, also run the lab's tests (`tools/pron-lab`). |
| `scripts/dev-setup.sh --with-dictionary` | Imports the full dictionary (the 44 MB Hungarian extract, fetched once into `~/.cache/magyarul/`) instead of the sample. `--raw-dictionary` uses the raw 3 GB extract: only to move to a newer source. |
| `scripts/verify.sh --fast` | Types, unit tests and database tests. Use it while you work. |
| `scripts/verify.sh` | Everything. It must pass before you open a pull request. |
| `npm run content:qa` (in `app/`) | [Content checks](content-authoring.md#content-checks-contentqa). `verify.sh` runs them, and says `PARTIAL` unless the language service and the full dictionary are there. |
| `scripts/test-stack.sh up` | Builds and starts the app for browser tests. Also `down` and `status`. |
| `source scripts/dev-env.sh` | Puts this worktree's settings in your shell. Needed before any `npm` command that uses the database or the browser. |

With `source scripts/dev-env.sh` done, and from `app/`:

| Command | What it does |
|---|---|
| `npm run dev -- --port "$PORT"` | The app with live reload, signed in as `dev@example.com`. Not at the same time as the test stack: they share the port. |
| `npm run test:unit -- src/lib/engine` | Some of the unit tests. |
| `npm run test:e2e -- lesson.spec.ts` | One browser test file, against a running test stack. |
| `npm run content:import` | Checks and imports the lessons, including drafts. |
| `npm run stories:new`, `stories:tokens`, `stories:review-prompt` | Start a story file, draft its word tokens (needs `--with-nlp --with-dictionary`), print the prompt for the two reviewing models. [Writing a story](story-authoring.md#writing-a-story). |
| `npm run stories:check [-- <file>]` | Checks the words and the grammar of the stories against their level, and records the pass (`x.pass`), which the import needs for a `reviewed` story. Needs `--with-nlp --with-dictionary`. [What it proves, and what not](story-authoring.md#what-the-level-check-proves). |
| `npm run grammar:check [-- <file>]` | Checks the tables of the grammar pages against the full dictionary and records the pass (`x.pass`), which a `reviewed` page needs. Needs `--with-dictionary`. [The recorded check](content-authoring.md#the-recorded-dictionary-check). |

The browser tests use the built app, so run `scripts/test-stack.sh up` again after you change the app.

## How the test stack works

- **Your own database and port.** `scripts/dev-env.sh` takes the first 8 hex characters of the sha1 of your worktree's path. The database is `lh_<those characters>`, inside the shared container `pg-dev` on port 5433. The port is between 3100 and 3899. Never stop or remove `pg-dev`, because other agents are using it.
- **If the port is taken**, `test-stack.sh` stops and says so. Choose a free one and use it for every command: `export LH_PORT=3950`.
- **Test mode.** The stack is the built app with `NODE_ENV=test`. In that mode a request with the header `X-Forwarded-User: someone@example.com` is signed in as that person, and the account is created if needed. Production ignores the header, and must keep ignoring it. The stack listens only on this machine.
- **Visitors.** A request without the header is a visitor. `dev-env.sh` sets `DEV_USER_EMAIL`, which signs you in under `npm run dev`; the test stack removes it, because it would sign every visitor in.
- **Draft lessons are imported**, so the fixture lesson `a1-smoke-test` exists. Production never imports drafts.
- **The administrator** is `admin@example.com` (`ADMIN_EMAILS`). Specs import it as `ADMIN_EMAIL` from `./helpers/admin`. Never write a real address in a test.
- **Sign-in throttling is off** (`AUTH_RATE_LIMIT=off`). In production, more than 8 sign-ins from one address that are being checked at the same instant are refused, even with the right password (a whole class signing in at once).
- **The whole site's daily AI limit is off** (`AI_GLOBAL_DAILY_LIMIT`). The limits per account still apply.
- **Sign-up needs two seconds.** The server treats a faster form as a script: it makes no account and asks the person to try again. The page waits by itself, so sign up through the page in tests, not with `request.post`.
- **Passkeys** use Chromium's virtual authenticator. See `app/e2e/passkeys.spec.ts`.
- **Checks at start.** `up` waits for `/health`, then proves that the header signs in and that the fixture lesson opens.
- **Files.** The process id is in `.lh-test-stack.pid`, and the output in `.lh-test-stack.log`. Look there first when a page answers 500.
- **`verify.sh` names every failed test**, with the first line of its error, under its summary table. Keep those lines when you report a failure.
- **Imports take turns.** `import-content.js`, `dict:import` and `dict:levels` wait for each other in one database (`app/scripts/import-lock.mjs`), on the production site too. A new script that writes the same tables calls `takeImportTurn` before its `BEGIN`.
- **`verify.sh` fails if any test was skipped.** Database tests skip themselves when `DATABASE_URL` is not set, and a skipped test looks like a passing one.
- **The browser tests have a network of their own.** Chromium drops every open request (`net::ERR_NETWORK_CHANGED`) when a network interface of the machine comes or goes, which happens whenever anyone starts or stops a container. It has no setting against that. So `npm run test:e2e` runs Playwright through `app/scripts/private-network.mjs`, in a Linux network namespace where it cannot see the machine's interfaces. It needs no `sudo`. Two things follow:
  - Only the test stack and the database can be reached from a browser test, both at their usual `localhost` addresses. A server that a spec starts itself also works. The internet does not.
  - `npx playwright test` skips all this. Use `npm run test:e2e -- <options>`.

  If the script prints that the machine does not allow a private network, the tests still run, but a container can fail them. Nothing is retried: a failed or flaky test is a failure.
- **Arial or Roboto must be installed** (`sudo apt-get install -y fontconfig fonts-roboto`). `fonts.spec.ts` measures the fonts that show until Inter has loaded, which come from the machine. `dev-setup.sh` checks for one of them.
- **Firefox** runs only `story-audio.spec.ts` and `offline-audio.spec.ts`; everything else runs in Chromium (`projects` in `app/playwright.config.ts`). For one browser: `npm run test:e2e -- --project=firefox`.
- **Six unit test workers** (`app/vite.config.ts`), for the same reason as the four browser workers below. If a unit test times out, look for a wait or for too much work; do not raise its limit.
- **Four browser workers.** More are no faster, and with several worktrees testing at once they make tests time out. To use another number: `LH_E2E_WORKERS=2 scripts/verify.sh`. For the same reason a test may take 60 seconds, and one `expect` 15.
- **No sound, and no sound device.** Browsers in tests are muted: `--mute-audio` and `--disable-audio-output` for Chromium, and `media.volume_scale` set to `0.0` for Firefox, all in `app/playwright.config.ts`. In Firefox `e2e/helpers/test.ts` also mutes each audio element, because volume 0 still opens a device. The tests pass on a machine that has none. A spec that sets its own `launchOptions` replaces those, so it must repeat them, as `speaking.spec.ts` does. Tests run without a visible window. Do not add `--headed` on a machine someone is using.

`docker-compose.yml` is something else: a production-mode stack that checks the image builds and starts. The browser tests cannot pass against it.

### Outside services are mocked

No test may call a real service or need a key.

| Service | How it is mocked | What the mock answers |
|---|---|---|
| AI tutor | `AI_PROVIDER=mock` | A fixed reply starting with `MOCK_TUTOR_REPLY`. For `writing_feedback`, a fixed marking as JSON |
| Speech recognition | `STT_PROVIDER=mock` | `MOCK_TRANSCRIPT`, or the text sent in the form field `mockTranscript` |
| Email | The stack removes `SMTP_PASS` | Nothing is sent |
| Language service | `NLP_BASE_URL` unset (never in production) | Words split on spaces, lemma = the lowercased word, no spelling mistakes |
| Pronunciation service | `PRON_BASE_URL=mock` (off in production; unset is off everywhere) | Every word of a sound pair was said as the other one. A sentence was judged and gets no remark. |
| Spoken replies (ElevenLabs) | `ELEVENLABS_API_KEY` unset (never in production) | Half a second of silence, MP3 |

`npm run dev` uses the real language service when `dev-setup.sh --with-nlp` has one running. `verify.sh` and `test-stack.sh` unset `NLP_BASE_URL` and `ELEVENLABS_API_KEY`, and set `PRON_BASE_URL=mock`, so tests always use the mocks. If you run `npm run test:unit` or `npm run test:e2e` by hand, `unset NLP_BASE_URL ELEVENLABS_API_KEY` after sourcing `dev-env.sh`.


Audio and images are not mocked. The app serves them from `app/static/`. Audio outside git (see `content-authoring.md`, "Audio") is fetched with `npm run audio:pull`. **Only one `audio:generate` run at a time, across all worktrees:** runs spend from the same ElevenLabs allowance and the quota guard cannot see the other one. The importer only needs `app/audio-manifest.json`.

## Merging a content branch

Only when your branch conflicts with `main` (see [The pull request](#the-pull-request), step 2), and then once.
From the repository root, run `git fetch origin && git merge origin/main`.
If Git stops on `app/audio-manifest.json`, run `(cd app && npm run audio:merge)`
before staging the file. Check the counts. A clash leaves the file untouched.
Resolve any clashes and other conflicts first (see [Audio](content-authoring.md#audio)).

After reviewing the merge, run:

```bash
git add app/audio-manifest.json
git commit
cd app && npm run audio:pull && npm run audio:verify
```

## Adding a content type

New kinds of content (stories, drills and so on) are registered in `app/scripts/content-types.mjs`. Follow [Adding a content type](content-authoring.md#adding-a-content-type).

## Using the dictionary

Read [word-engine/README.md](word-engine/README.md) first. Entry ids are stable across imports and
rows are retired, not deleted. Homographs with one part of speech share an entry, so anything that
needs a particular sense must wait for a sense-level key. Never show a form with `uncertain` set as fact.
Read words and forms through `app/src/lib/server/dict/live.ts`, so that retired words are never found.
To look a word up, call `resolve` or `GET /api/word`: [Looking a word up](word-engine/README.md#looking-a-word-up).
Only `certain: true` is fact: a reading the language model chose (`chosenByModel`) is a suggestion, to be shown with the alternatives.
Each reading says what its endings mean (`labels`) and, where that is certain for the reading, how the word divides (`parts`): [Explaining the endings](word-engine/README.md#explaining-the-endings).

## Adding a migration

Only packages labelled `schema` do this, and they are merged one at a time.

1. Edit `app/src/lib/server/db/schema.ts`. Only add. Never drop or rename anything that is on `main`.
2. Run `source scripts/dev-env.sh && cd app && npm run db:generate`. Commit the new files in `app/drizzle/`, including those in `app/drizzle/meta/`. Do not edit them by hand.
3. Run `scripts/dev-setup.sh` to apply it.

A table that stores anything about a user:

- has a `user_id` column with `onDelete: 'cascade'`;
- is registered in `app/src/lib/server/db/user-data.ts`, as exported (with its columns), excluded with a reason, or kept with a reason. `user-data.integration.test.ts` fails if a table is missing or its delete rule does not match. A column you add to an exported table is only exported once you list it there;
- is described in the privacy section of the About page.

A table that holds an email address instead of a `user_id` (because the address may have no account) is registered with `byEmail`. It is then exported and deleted by address. Name the column `email`, or something containing it: that is how the test finds such tables.

An answer is sent as an event: make it with `newAnswerEvent(accountId)` from `app/src/lib/engine/send-answer.ts` when the learner answers, keep it unchanged however late it is sent, and read it on the server with `readEventOptions` from `app/src/lib/server/progress/attempt-log.ts`. `accountId` is the signed-in user's id. `sendAnswer` keeps it on the device until the server has answered, and `sendWaiting` sends what is left on the next page and when the connection returns, so send anything a learner answers through it. An event made in another account is refused with 409 and the code `wrong_account`, and the page that sent it drops it. Events are self-reported: a learner can invent ids, results and times for their own account, so statistics, streaks and exams must not treat them as proof.

`/api/attempts` takes an answer to an exercise (`exerciseId`) or to a drill item (`ref`). See [How an answer is recorded](content-authoring.md#how-an-answer-is-recorded). Whatever stores another kind of answer calls `logEvent`, then `updateSkills` with its skill tags and `reviewItems` with its cards, in one transaction, as `drills/record.ts` does.

Answers given without an account stay in the browser (`app/src/lib/guest-progress.ts`): a page that records answers calls `addGuestEvent` instead of `sendAnswer` when nobody is signed in. `GuestMerge.svelte`, in the root layout, hands them to `/api/progress/merge` after sign-up or sign-in, and asks first when the account already has answers. The first account to see the list owns it. Anything that ends a session calls `endSessionCookie`, whose marker cookie makes the store clear itself on its next read. What the browser keeps is described on the About page.

A review card is one row of `user_srs_state`: a learner, an item, a skill, a modality (`text` or `audio`) and a direction. Only `scheduleReview` in `app/src/lib/server/progress/schedule-review.ts` may move a due date. Call it after `logEvent`, in the same transaction; it also writes `review_log`. The dates come from FSRS-6 in `app/src/lib/engine/scheduler.ts`, where `PRACTISES` says which modality and direction each exercise type trains.

Rows with `scheduler` = `sm2` date from before FSRS. Each is converted the first time it is reviewed, and keeps its old due date until then. Old rows all say `text`, although listening and speaking exercises wrote some of them. The two cannot be separated after the fact, so they stay as they are, and new audio answers get a row of their own. That happens only for items with audio to play: a grammar item in a listening exercise stays a `text` card.

`scheduleReview` also sets a card aside (`suspended_at`) at a wrong answer from its eighth lapse on, and gives an item with audio a card by ear once its text card holds for a week. Whatever lists due cards must leave set-aside items out with `notSetAside`. A card by ear needs a recording of exactly its text (`heardAsWritten`), and the numbers Today and `/review` show come from `dueToday`.

A small preference of one learner needs no table: use `getSetting` and `setSetting` in `app/src/lib/server/settings.ts`.

**Merge `main` into your branch only when the two conflict, once, just before the pull request merges. Never rebase.** Migrations are numbered, so two branches that each add one will conflict. The check in [The pull request](#the-pull-request), step 2, tells you. If it prints `1`:

```bash
git fetch origin && git merge origin/main
```

If `app/drizzle/` conflicts:

1. Take `main`'s copy of that folder, which also deletes the files you generated:

   ```bash
   git rm -rfq --cached app/drizzle && rm -r app/drizzle
   git checkout origin/main -- app/drizzle
   ```

2. Resolve any conflict in `schema.ts`, keeping both changes.
3. Generate yours again: `source scripts/dev-env.sh && (cd app && npm run db:generate)`.
4. Your old migration may already be applied to your database, so recreate it, then check everything:

   ```bash
   scripts/dev-setup.sh --reset-db && scripts/verify.sh
   ```

5. Stage the files by name and finish the merge with `git commit`.

`verify.sh` compares the database with `app/drizzle/` first, and tells you if you forgot step 4. It also stops if the dictionary in the database is older than the checkout: another sample file or, for the full dictionary, another importer revision.

## Pages and caching

The root layout includes the learner's address. `app/src/hooks.server.ts` overrides route headers with
`private, no-store` on signed-in responses and any response setting a cookie. Only successful visitor HTML
for the lesson, story, dictionary and grammar routes in `PUBLIC_PAGES` gets shared caching, varying by cookie.
Keep personalised routes out of that list. See the [runbook](runbooks/hal-deploy.md#caching-proxy-owner-step).

## Without a connection

`app/src/lib/offline/` and `app/src/service-worker/index.ts`, switched on by `offline` in `PUBLIC_FEATURES` (see "Switching on an area of the menu"). The worker keeps the site's scripts, styles, fonts and icons, and otherwise only what the learner saved with `SaveOffline.svelte`. **Never let it store a page or an answer of the API because someone opened it.**

- **Saved pages** are in IndexedDB (`lh-offline`) with their owner, the account's marker or `none`, and the worker shows them only to that owner. It never decides itself who that is: it sends `askPage` (`fallback.ts`), which holds nothing private, reads the cookie, asks the worker for that account's copy and looks once more before it shows it. It writes only an answer with the worker's own header (`SAVED_ANSWER`), never something from the network. Do not read cookies in the worker: Firefox gives it old values there. The page saves them, not the worker, because browsers stop a worker that takes long. Recordings and pictures are in the cache `lh-files`. To make another kind of page savable, put `SaveOffline` on it and add its content version to `/api/offline` (a page that goes with another, as a story's dictation does, only goes in that one's `also`): a saved page is saved again when that version or the build changes.
- **A saved page also has a language**, that of the site when it was saved, and so has its title (`titleLang`). It is shown and listed whatever is chosen now; where the two differ, the worker writes above the page in which language it was saved, and the lists say it beside the title. `refreshPages` saves it again in the language chosen, with its title. What is chosen now is always the cookie `lh_lang` (`SHOWN_LANG_COOKIE`, which the server keeps right), never what an open tab shows; `askPage` sends it to the worker with the account.
- **The texts of `fallback.ts`** go through `t('…')` like the rest of the interface, but the worker cannot ask the server for them: `vite.config.ts` puts their translations into it at build time. The page that asks has its own message in every language and picks one by the cookie; in its `<noscript>` nothing can be read, so that stays in English.
- **Leaving nothing behind**: whatever ends a session calls `endSessionCookie`. The next page sees its cookie and removes saved pages, unsent answers and visitor progress (`swept` in `sweep.ts`). Anything new you keep on the device goes into `wipe` in `db.ts`, and on the About page. Work that takes long reads `generation` first and stores with `putPage`, so that nothing comes back after a wipe.
- **Answers that wait** (`queue.ts`): only the addresses in `CAN_WAIT`, whose server side must count the same event once. One that can be neither sent nor kept stays in the open page, which says so (`$unsaved`). One tab sends at a time.
- **`$offline`** (`status.ts`) is true when the browser says so and the site cannot be reached. Where a request can fail because of that, say `NEEDS_CONNECTION`. A page that is useless without the server goes in the list in `Offline.svelte`; do not promise there something that is switched off.
- The worker may not import `$app/...` or `$env/dynamic/...`, also not through another module.
- **Tests run without the worker** (`serviceWorkers: 'block'` in `app/playwright.config.ts`), so no test can pass because of a stored page. `offline.spec.ts`, `offline-audio.spec.ts` and one test of `help.spec.ts` allow it. `npm run dev` has none either. In Firefox `context.setOffline` does not reach the worker: stop the server instead.
- A recording from another host (`PUBLIC_AUDIO_BASE_URL`) can be saved only if that host sends `Access-Control-Allow-Origin`. Firefox passes one to the worker only if the `<audio>` has `crossorigin`, so a new player sets it from `$savedHere`, as `AudioButton.svelte` does.

## Adding an endpoint

`app/src/hooks.server.ts` already protects every POST, PUT, PATCH and DELETE against other sites, before the user is looked up. Never repeat the check in an endpoint or a form action. It refuses:

- with 403, a request whose `Origin` is missing or is not the site's own (`url.origin`, which is the `ORIGIN` setting in the built app, never the `Host` or a forwarded header). In production without `ORIGIN` it refuses every such request, and the log says so;
- with 415, a request with the wrong content type. For a `+server` file that is anything but `application/json`; for a page's form actions, anything but a form;
- with 403 and a line in the log, a request to a page that has no `+page.server` file.

So:

1. Send `Content-Type: application/json` from the page, even for a request without a body.
2. An endpoint that takes something else, as `/api/speech` takes a multipart upload, goes in `NOT_JSON` in the hook.
3. A GET must not change anything: the hook lets it through.
4. Add the action or method to `app/e2e/helpers/state-changing.ts`, and a case for it to `CASES` in `app/e2e/origin-check.spec.ts`. A unit test and a browser test fail until you have.

**Neither a page nor an endpoint needs a check of its own that the page's account is still the signed-in one.** Someone may have signed out, or in to another account, in another tab. A loaded page belongs to one account until it is unloaded:

- **The server is the boundary.** `AccountCheck.svelte`, in the root layout, puts the marker of the page's account on every POST, PUT, PATCH and DELETE made with `fetch` (header `x-account`) and in every form (field `lh_account`). `hooks.server.ts` refuses one that differs from the account signed in now, with 409 and the code `wrong_account`, before any handler runs. A request that carries no marker goes through, so that pages work without scripts. Do not use `sendBeacon`, which carries none. Requests that change who is signed in are exempt: a new one goes in `CHANGES_ACCOUNT` (`app/src/lib/account-marker.ts`).
- **The browser's check is a convenience.** It compares the page's account with the cookie `lh_account`, which goes with the session cookie, when the tab is looked at and before anything is sent. If they differ, `fetch` answers 412 with a `message` and a form is not sent. Handle both like any other refusal: say it was not saved, and keep what was typed.
- **Then the whole page is loaded again**, which also ends anything the old page had queued, unless a text field has been changed. In that case the learner gets a notice first, and loads the page themselves. If a page holds something else that is lost on a reload, such as a conversation, put `data-unsaved` on its element while it does.

The endpoint still checks `locals.user`. Answer events keep their `accountId`, because they can be stored and sent from a later page.

## Temporary test files

Use `mkdtempSync(join(tmpdir(), 'descriptive-name-'))` for a test's files. Vitest and Playwright share a setup script that gives each run its own `lh-tests-*` directory under the system temporary directory. They remove it after the workers finish, including on test failure. Keep failure reports outside that directory.

`scripts/verify.sh` puts all steps under one `lh-verify-*` directory in `$TMPDIR` (normally `/tmp`). It counts entries in its private temporary directory before and after the tests, fails if any remain, and removes its directory on exit, including on interrupt. A forced kill can leave that run's directory behind.

## Adding a test

New logic gets a test.

| What | Where |
|---|---|
| Pure code | `*.test.ts` beside the code |
| Database code | `*.integration.test.ts` beside the code |
| Anything a visitor can see | `app/e2e/<name>.spec.ts` |

For a browser test:

```ts
import { test, expect } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';

// A new address on every run: the database keeps what earlier runs did.
test.use({ extraHTTPHeaders: { 'X-Forwarded-User': `e2e-stories-${crypto.randomUUID()}@example.com` } });

test('a story opens', async ({ page }) => {
  await page.goto('/stories');
  await expect(page.getByRole('heading', { name: 'Stories' })).toBeVisible();
});

test('/stories is accessible', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/stories');
  await expectNoA11yViolations(page);
});
```

- Import `test` from `./helpers/test`, not from Playwright. Its `page.goto` waits until the page's scripts are attached. Without that, a click can be lost, and the test fails now and then on a busy machine.
- For a page you open with `browser.newContext()`, call `waitForHydration(page)` after `goto`.
- Leave the header out to test as a visitor.
- The app refuses a post without the site's own `Origin`. `request` and `page.request` from `./helpers/test` send it for you; for a context you open yourself, call `sendOrigin(context.request, baseURL)` first. Never write a port in a test.
- Every new page gets an accessibility test tagged `@a11y`. `verify.sh` runs those as their own step. They fail on any violation of impact "serious" or "critical".
- Wait for something visible or for a response. Do not add a fixed delay.
- **All unit and database test files of a run use one database at the same time.** Write only rows of your own there (`crypto.randomUUID()` in the id), and never count or change rows that other files add or read, not even in a transaction that is rolled back: until then it locks them. A test that must do so calls `useOwnDatabase('<name>')` (`app/src/lib/server/db/own-database.ts`) in its `describe`. Give a word you add to the dictionary `sourceUrl: 'x'`: what a killed run leaves is removed by that. The content is imported once, before the first test file (`app/scripts/test-content.mjs`): do not import it in a test file.
- A test must pass however often it ran before. The database is kept, and accounts have limits (5 suggestions an hour, 100 tutor messages a day), so use a new address on every run for anything counted, never `ADMIN_EMAIL`. Make it with `crypto.randomUUID()`, not from the time: with `--repeat-each`, several workers start in the same millisecond.
- A test must pass on a slow machine. Never require it to finish something before a real deadline. Move the clock instead: `page.clock` for the page, and the stored start time for the server, as `exams.spec.ts` does.
- After a form that loads a new page, call `waitForHydration(page)` before the next click. Only `goto` does it for you.
- Never use `test.skip`. `verify.sh` fails on it.

## Screenshots

Anything visible gets a picture at 390 px and 1280 px wide, committed and shown in the pull request. Call the helper in a browser test, once the page shows what you want:

```ts
import { shots } from './helpers/screens';

await shots(page, 'R03', 'story'); // docs/screens/R03/story-390.png and story-1280.png
```

- A picture that already exists is **kept**, so that your test run does not change other packages' pictures. After you change your page, retake yours by naming your spec: `npm run test:e2e -- stories.spec.ts --update-snapshots`.
- Look at each picture before you commit it.
- To show one in a pull request, use its address on your branch: `https://raw.githubusercontent.com/jaypaulb/learninghungarian/<commit>/docs/screens/<package id>/<name>-390.png`.

## Hungarian text

- Follow [content-authoring.md](content-authoring.md). It has the lesson format, the traps already found and the review by a second model.
- Bump a lesson's `version` whenever its content changes. The importer refuses changed content with an old version.
- Never set `community_verified`. Only a native speaker's review can.
- Do not invent Hungarian in code or tests. Reuse text that has been reviewed.
- The project owner does not read Hungarian. In issues, pull requests and reports write it as `magyar szó` (english meaning).

## Switching on an area of the menu

The main areas (Read, Practice, Dictionary and so on) and their labels are in `app/src/lib/features.ts`. An area that is not always on stays out of the menu, and its address and everything under it (`/read`, `/read/<story>`) answer 404 even when the routes exist, until its name is in the environment variable `PUBLIC_FEATURES`, for example `PUBLIC_FEATURES=read,practice`.

The package that builds an area:

1. creates its real route, for example `app/src/routes/read/+page.svelte`, which replaces the "not built yet" page by itself;
2. adds its name to `PUBLIC_FEATURES` in `scripts/dev-env.sh`, so that every worktree and test sees it;
3. says in the release notes that `NYOLC_PUBLIC_FEATURES` in the production `.env` needs the name too.

**One switch that is no area: `offline`.** Saving pages for use without a connection has no place in the menu, but `PUBLIC_FEATURES` switches it too (`OFFLINE` in `features.ts`). Without the name no service worker is registered, and one a browser still has is removed; no page offers "Save for offline"; `/offline` answers 404; the manual and the About page leave it out. `scripts/dev-env.sh` has it on, so tests see the feature. A registered worker stays in a visitor's browser, which is why it has its own switch: production gets `offline` in `NYOLC_PUBLIC_FEATURES` only once the app has been tried on the devices it is for (issue 349).

**The other one: `languages`.** The choice of another language for explanations and interface (`LANGUAGES` in `features.ts`, see "Text in another language"). Without the name nobody is offered a choice, one made before counts for nothing, `/language` answers 404, and the manual and the About page leave it out. `scripts/dev-env.sh` has it off, as in production: a browser test that needs it takes `test` or `WITH_LANGUAGES` from `e2e/helpers/languages.ts`.

The value is read when the app starts, so changing it needs a restart, not a build. To try one without editing anything: `PUBLIC_FEATURES=read scripts/test-stack.sh up`. A browser test that depends on a particular setting starts its own copy of the app, as `app-shell.spec.ts` does.

The guard is `app/src/hooks.ts`, and works by address. It does not cover routes outside the area's own address, such as `/api/...`: an endpoint that must stay dark calls `isSwitchedOff('/read')` from `#lib/features.ts` and answers 404.

## Library imports

Inside `app/`, use the `#lib/*` subpath defined in `app/package.json` for files under `app/src/lib/`. Include the file extension and name directory entry points explicitly, for example `#lib/server/db/index.ts`. Node scripts, SvelteKit and tests use the same mapping. Tools outside the package use relative paths.

## Text in another language

The interface and the explanations of lessons can be shown in the languages that have a folder in `app/i18n/` (German at present). [content-authoring.md](content-authoring.md), "Other languages", says what the files look like. In code:

- **Text of the interface goes through `$t` from `#lib/i18n.ts`:** `$t('Show answer')`, `$t('Step {n} of {total}', { n, total })`. The English text is the key, so there is nothing to register, and a text without a translation appears in English. Write the text out in the call, never a variable or a ternary inside it (`done ? $t('Saved') : $t('Save')`), because `npm run i18n:check` finds the texts by reading the source. Where a text is defined away from its call, put the comment `/* i18n */` directly before it, as in `features.ts`.
- **On the server** `await translatorFor(locals.lang)` gives the same function. Pass it on as `t`, as the Today cards do; a function with other callers takes `t = english`. What the browser keeps, such as the steps of a Today session, holds what a text is made from and never the text: the language can change before it is shown (`stepName` in `session.ts`).
- **Every text says what language it is in.** `$t.own` is the `lang` for what `$t` gives inside something in another language: put it on the outermost element of a component that untranslated pages use too. `$t.of(textLang)` is the `lang` for a text of the course: the server gives a title, a teaching block or an exercise `textLang` when it is translated, and without it the text is English. `Marked.svelte` shows a text that can be Hungarian with notes in brackets, and `around()` splits a sentence of the interface that has a text in another language in it. All of them give nothing for a reader of English.
- **A part in English on a translated page says so there** (`InEnglish.svelte`): blocks, exercises, titles with objectives, questions of a worksheet.
- **Hungarian is never put through it**, and neither is what a learner typed.
- **A page whose own text is translated is added to `TRANSLATED` in `app/src/lib/i18n.ts`.** Every page says at the top that a machine did the translation; the others add that they are not translated yet, and are marked as English for screen readers. The pages still in English are the ones not in that list.
- **English readers download no translations.** The messages come with a page only for somebody who chose another language, and such a page is sent `private, no-store`.
- **A page with translated texts from the server returns `...(await pageLanguage(event))` in its data.** The browser keeps the root layout's data as it was when the tab was opened, while the language can change in another tab. With this the page brings its controls and the label with it. A request that depends on what the learner sees sends `$t.lang` and checks it with `isLang`, as "Explain this" does.
- After you change an English text, run `npm run i18n:check`: the translation of the old text no longer belongs to anything. Remove it, and leave the new one missing if you cannot write it: nothing fails, and the text is shown in English.

## Adding a Today card

The cards on the signed-in home page are files that the page finds by itself. Add one file and change nothing shared:

1. Create `app/src/lib/server/today/cards/<id>.ts`. The file's name is the card's id. Its default export says which area it belongs to, where it goes and how to load it:

   ```ts
   import type { TodayCardSource } from '..';

   export default {
     area: 'read',
     order: 30,
     async load(db, userId, t) {
       const story = await nextStory(db, userId);
       return story && { title: t('A story at your level'), action: story.title, href: `/read/${story.id}` };
     }
   } satisfies TodayCardSource;
   ```

2. `area` is an id from `app/src/lib/features.ts`, and the card must link into that area. While the area is switched off, the card is neither loaded nor shown.
3. `order` sorts the cards, lowest first, and the first one shown gets the large button when there is no session to start. The lesson is 10 and reviews are 20. Two cards with the same order are sorted by id.
4. `load` returns `null` when there is nothing for this learner to do.
5. Test it in your own browser spec: the card is `page.getByTestId('card-<id>')`.

## The Today session

`composeSession` (`app/src/lib/server/today/compose.ts`) makes the plan on the home page: reviews, the next part of the current lesson, a story, a phrase to say. The session itself is in the browser tab (`app/src/lib/session/session.ts`), and its steps are ordinary pages with `?session=<id>` in their address. The root layout then shows `SessionBar.svelte` with "Next", so a page needs no code for it. A new kind of step needs only an address of its own: the bar finds the step by the page's path.

`user_daily` holds one row per learner and day (UTC). What each answer, finished story, lesson and drill round adds to it is in `app/src/lib/server/habit/activity.ts` (`logEvent` calls it, so a new kind of answer is counted by itself). `recordSession` (`app/src/lib/server/today/daily.ts`) adds the time of a session beyond that. The browser sends when the learner was at work, all stretches since the start. The server cuts them to the time since it started the session itself, which it knows from the signed `start` it gave out, adds only time after `counted_until`, and counts reviews and exercises in its own tables, so a request sent twice or from two tabs adds nothing twice. `minutes` is computed by the database from `active_ms`: add to that one. A row with `active_ms` 0 is a session that was started and left.

## Public pages

A public page is one a visitor can open without signing in and that search engines should find. Do all four.

1. **Sitemap.** Add one file, `app/src/lib/server/seo/sources/<name>.ts`. `/sitemap.xml` finds it by itself:

   ```ts
   import { registerSitemapSource } from '../sitemap';

   registerSitemapSource('stories', {
     under: '/read',
     count: () => countPublishedStories(),
     page: async (offset, limit) => (await publishedStories(offset, limit)).map((s) => ({ path: `/read/${s.id}` }))
   });
   ```

   A source gives three things. A child file of a large sitemap loads only its own source, so none of them may load everything:

   - `under`: the address its pages are under. While that area is switched off, neither function is called.
   - `count()`: how many addresses, counted in the database (`select count(*)`), not by loading the rows.
   - `page(offset, limit)`: that slice, with `.offset()` and `.limit()` in the query and an `orderBy` on a unique column.

   Both functions must use the same filter, and list published things only. `lastmod` (`2026-12-31`) is optional.

2. **Title and description.** Put `Meta` (`#lib/seo/Meta.svelte`) in the page, once. Never write `<title>`, a description or `og:` tags yourself, and never in a layout:

   ```svelte
   <Meta title="{data.story.title} · Magyarul" description={data.story.summary} path="/read/{data.story.id}" />
   ```

   Also takes `image` (default `/og-default.png`), `jsonLd` (structured data, without `@context`) and `noindex`. A private or placeholder page uses `Meta` with `noindex`.

3. **Budget.** In the page's browser test, as a visitor: `await page.goto(path); await expectWithinBudget(page);` (`./helpers/perf`). Under 200 kB of compressed JavaScript and fewer than 25 requests. If it fails, make the page lighter; never raise the budget. Load nothing before it is needed (audio is `preload="none"`).

4. **Accessibility.** An `expectNoA11yViolations` test tagged `@a11y` (see "Adding a test").

`scripts/lighthouse.sh <path>` prints Lighthouse's four scores from the running test stack. Release packages use it.

## The pull request

One issue, one worktree, one branch, one pull request. New pull requests start from `.github/pull_request_template.md`.

1. Do exactly the package. Fix small problems in files you are already changing, and list them under "Also fixed". List anything bigger under "Needs a new issue", and do not start it.
2. Run `scripts/verify.sh`. It must pass. Then check whether your branch conflicts with `main`:

   ```bash
   git fetch -q origin && git merge-tree --write-tree origin/main HEAD > /dev/null; echo $?
   ```

   `0`: leave your branch as it is. **Do not merge `main` into it to keep it current**, here or in a later fix round. The merge check tests your branch together with `main`, and the pull request is squash-merged, so those merges add nothing but commits. `1`: merge `main` once, now (`git fetch origin && git merge origin/main`, see "Adding a migration" and "Merging a content branch" for the two files that usually conflict), then run `scripts/dev-setup.sh` and `scripts/verify.sh` again. Merge `main` as well if your work needs something that landed there after you branched, and say what in the pull request.
3. Check that GitHub Actions is off, **before every push**:

   ```bash
   gh api repos/jaypaulb/learninghungarian/actions/permissions --jq .enabled
   ```

   It must print `false`. If it prints `true`, or fails, stop and report.

4. Stage files by name, commit with a Conventional Commit message, for example `feat(reader): interlinear story reader`, and push with `git push -u origin HEAD`. A plain `git push` does not work the first time, because the new branch still follows `main`.
5. Open the pull request against `main`:
   - the title is a Conventional Commit;
   - the body starts with `Closes #<issue>`;
   - it contains the summary that `verify.sh` printed, and the screenshots;
   - it ends with the issue's "Done when" list, each item ticked with its evidence.
6. Do not merge it yourself unless you were told to. Whoever merges uses the squash method, the only one the repository allows: one pull request becomes one commit on `main`, with the pull request's title as its subject. After that `git branch -d` no longer sees the branch as merged; check the pull request's state on GitHub instead.
7. Never open a pull request against another pull request's branch. A squash merge breaks every branch built on top of it, so if you need another package's work, wait until it is on `main`.

## Never

- Never run, enable or re-run GitHub Actions. Its cost is not approved.
- Never use `git add .` or `--no-verify`, and never rebase, amend a pushed commit or force-push.
- Never deploy or connect to the production host. Each phase ends with a release package, which needs the owner's go-ahead.
- Never put a key, password, token, email address or host detail in code, commits, logs, issues or pull requests. The repository is public. In tests use `@example.com` addresses.
- Never make production trust `X-Forwarded-User`, import drafts or use a mock.
- Never drop or rename a column or table that is on `main`.
- Never touch the root `index.md`, `_layouts/`, `lessons/` or `docs/*.html`. They are the old site.
- Never stop or remove `pg-dev`, or another worktree's database.
- Never skip, delete or loosen a test to make `verify.sh` pass.

## When something fails

Stop. Do not retry the same thing more than once, do not widen the task, and do not guess. Comment on your issue:

```markdown
**Blocked: <one line>**

What I ran: `<command>`, on commit <sha>

Raw error:

    <the first error, not only the last lines; remove any secret>

Likely cause: <what you think, and whether you checked it or are assuming it>

Proposal: <what you would do next, or the question you need answered>

State of the work: <branch, what is pushed, what is not>
```
