=== X01
## Goal
The site can be installed like an app. Lessons and stories a learner has downloaded can be read and heard with no connection, and answers given offline are sent when the connection returns.

## Why
The main learner studies in spare moments, on a phone, including on a commute with patchy signal. Offline reading and listening is the part of offline use that matters most and can be done safely. Reviews stay online in this package, because scheduling them offline needs conflict handling that is a stretch package.

## Read first
- `app/src/lib/guest-progress.ts` and `POST /api/progress/merge` (the idempotent event path from G06 and G08)
- `app/src/routes/learn/[lessonId]/`, `app/src/routes/read/[storyId]/`, `app/src/lib/read/StoryPlayer.svelte`
- `app/audio-manifest.json`, `app/svelte.config.js`
- SvelteKit's documentation on service workers
- Master plan section 7.6, item 3

## Steps
1. **Install.** Add `app/static/manifest.webmanifest` (name, short name, the theme colours from `DESIGN.md`, `display: standalone`, start address `/`) and icons at 192, 512 and a maskable 512. Link it from the layout. Make the icons from the site's wordmark.
2. **Service worker** at `app/src/service-worker.ts`:
   - On install, precache the app shell: the built JavaScript and CSS, the fonts and an offline page.
   - Page requests: network first, falling back to the cache, then to the offline page.
   - Built assets: cache first.
   - Never cache `/api/`, `/admin`, `/account`, or any response to a signed-in request other than those the learner chose to download.
3. **Download for offline.** On each lesson and story page, a button "Save for offline (2.4 MB)". It asks the service worker to fetch and store that page, its data and every audio file it uses in the learner's chosen voice. Show progress and the result. A page `/offline` lists what is saved, with sizes and a remove button for each, and shows the storage used.
4. **Answers offline.** When a request to `/api/attempts` fails because there is no connection, store the event (it already has an `eventId` and `occurredAt`) in IndexedDB. When the connection returns (the `online` event, and on every page load), send the stored events to the merge address and clear those that were accepted. Because events are idempotent, sending twice is harmless.
5. **Honest states.** Offline, pages that need the server (review, tutor, speaking checks, conversation, writing feedback, exams) show "This needs a connection", not an error. A small "offline" mark appears in the header.
6. **Updates.** When a new service worker is waiting, show one line: "A new version is ready", with a Reload button. Version the caches so that old ones are removed.
7. Content changes: a saved lesson or story stores its content version. When the learner is online and the version has changed, refresh it quietly.
8. Tests with Playwright's offline mode: save a story, go offline, open it and play a sentence; answer a lesson exercise offline, go online, and the answer is recorded once; an unsaved page shows the offline page; the review page shows the "needs a connection" state. Run them in Chromium. State in the pull request what you could and could not check in Firefox and Safari.
9. Add `/offline` to the "More" page. Run `scripts/lighthouse.sh /` and report the installability result.

## Done when
- The tests pass.
- Lighthouse reports the site as installable.
- Screenshots of the save button, the saved list and the offline states at phone width are in `docs/screens/X01/`.
- Signing out removes all saved pages and stored events from the device (test).

## Not in this package
Offline reviews (stretch package Z11). Push notifications. App-store packages (Z06).

=== X02
## Goal
Learners see their progress in real terms and can keep a gentle daily habit, and the owner can see whether people come back.

## Why
`PRODUCT.md` rules out points, hearts and guilt, and asks that progress signals map to real learning. The plan's reach targets (30-day return rate, session length) cannot come from the cookieless analytics, which keeps no identities, so they are computed from the site's own activity records.

## Read first
- `PRODUCT.md` (anti-references)
- `app/src/lib/server/db/schema.ts` (`user_daily`, `attempt_log`, `user_story_progress`), `app/src/lib/server/settings.ts`
- `app/src/lib/server/words/state.ts`, `app/src/lib/server/progress/skills.ts`
- `app/src/routes/+page.svelte` (Today), `app/src/routes/admin/feedback/+page.server.ts` (admin guard)

## Steps
1. **Daily goal.** A setting `dailyGoalMinutes` (5, 10, 20 or 30; default 10), chosen on the account page. The Today page shows today's minutes against the goal as a plain bar.
2. **Record activity outside sessions too.** `user_daily` is filled by Today sessions (P16). Also add to it from lessons, reviews, stories and drills done on their own: count an answered exercise as 60 seconds, a review as 15 seconds and a finished story as its `minutes`. Put the rule in one function and call it where events are recorded.
3. **A forgiving streak.** Show "Active 5 of the last 7 days", and a run of days that is not broken by one missed day in any seven. Never show a broken streak as a loss, never send or show anything about a missed day, and never offer anything to "repair" a streak.
4. **Progress page** `/progress`, signed-in: words you know (from `knownEntryIds`), words you are learning (in review), lessons completed per level, stories read, minutes this week and in total, your three strongest and three weakest grammar points by plain name (each weak one linking to its drill), and the can-do statements ticked. Numbers only, no badges.
5. **Weekly summary.** On the first visit of a new week, one card on Today: last week's days active, minutes, new words and stories, and one suggestion for this week, taken from the weakest skill.
6. **Reminder without infrastructure.** On the account page, "Add a daily study reminder to my calendar" downloads a calendar file (`.ics`) with a repeating event at a time the learner picks, linking to the site. No server-side reminders and no push notifications.
7. **Owner statistics** at `/admin/stats`, admin only: sign-ups per week; the share of each week's new accounts that were active again 7 and 30 days later; median active minutes per active day; counts of lessons, stories and drills completed per week. Compute them from `users.created_at` and `user_daily`. Show counts only. No names, no email addresses.
8. Update the privacy text: daily activity totals are stored.
9. Tests: the streak rule with fixtures (one gap in seven keeps the run; two gaps end it); the return-rate arithmetic; the progress page numbers for a fixture learner; the calendar file is valid (parse it); `/admin/stats` is refused to a learner.

## Done when
- The tests pass.
- Screenshots of the goal bar, the progress page and the weekly card at both widths, and of `/admin/stats`, are in `docs/screens/X02/`.
- `git grep -n -i "streak" app/src` shows no wording about losing or breaking one.

## Not in this package
Push notifications, email, leaderboards, badges.

=== X03
## Goal
Learners and teachers can take the material away: word decks for Anki, printable lesson sheets, and downloads of the project's open data, each carrying its credits.

## Why
Many learners already use Anki and many teachers want paper. Each download is also a way for people to find the site. Exports are text only: generated audio is not placed in open bundles (see `docs/licences.md`).

## Read first
- `docs/licences.md`, `NOTICE.md`, `app/src/routes/credits/+page.svelte`
- `app/src/lib/server/dict/examples.ts`, `app/content/wordlists/levels.tsv`
- `app/src/routes/learn/[lessonId]/+page.svelte`
- Anki's manual on importing text files (the header lines `#separator`, `#html`, `#columns`, `#deck`, `#tags`)

## Steps
1. **Anki decks as text files,** which Anki imports directly and which need no new dependency. Address `/data/anki/<level>.txt` for each of A1 to B2: a tab-separated file with Anki's header lines, one row per word with a level, with columns Hungarian, English, part of speech, example sentence, example translation, and credit (the example's author and "tatoeba.org, CC BY 2.0 FR" where there is one, and "Wiktionary, CC BY-SA" for the meaning). Also `/data/anki/course-<level>.txt` with the course's own vocabulary cards by lesson, using the lesson id as a tag.
2. A page `/data/anki` explains in five steps how to import a file into Anki, with screenshots of Anki's import dialog. If you cannot run Anki, write the steps from its manual and say they were not tried.
3. **Printable lessons.** A print stylesheet for lesson and grammar pages: no navigation, no buttons, exercises shown with blank lines for answers and an answer key on a final page, the page address in the footer. A "Print" button on each. No PDF generation on the server: the browser's own print-to-PDF does it.
4. **Open data page** `/data`: download links, each with its licence and what it is, for `levels.tsv`, `grammar-levels.yaml`, `skills.yaml` and the example sentences (with authors). Add a line that dictionary data is from Wiktionary under CC BY-SA and that these files keep that licence.
5. Every file carries its credits inside it, as header comment lines or as a column, so that the credit travels with the copy.
6. `Meta` and sitemap entries for `/data` and `/data/anki`.
7. Tests: each Anki file has the header lines, the right number of columns in every row, and no tab or newline inside a field; every row with an example has a credit; the print stylesheet hides navigation (check computed styles under print media); `expectNoA11yViolations` on `/data`.

## Done when
- The tests pass.
- One Anki file was imported into Anki and a screenshot of the result is in `docs/screens/X03/`, or the pull request says it could not be tried.
- A PDF printed from one lesson is attached to the pull request.

## Not in this package
Audio in exports. Anki's package format. Exporting a learner's own review history (the account export already covers their data).

=== X04
## Goal
A learner can sign in with a passkey instead of a password, has one-time recovery codes for the day they lose access, and the sign-up form resists automated abuse without any outside service.

## Why
The project does not send email for account flows and does not use Google sign-in, both by decision. So today a forgotten password means the owner sets a new one by hand. Passkeys cannot be forgotten, and recovery codes let a learner get back in without the owner. Both keep to those decisions.

## Read first
- `app/src/lib/server/auth/` (every file), `app/src/routes/login/`, `signup/`, `account/`, `forgot/`, `admin/resets/`
- `app/src/lib/server/db/user-data.ts` (the registry: secrets are excluded from export)
- `app/e2e/accounts.spec.ts`, `password-reset.spec.ts`
- SimpleWebAuthn's documentation: https://simplewebauthn.dev

## Steps
1. `cd app && npm install @simplewebauthn/server @simplewebauthn/browser`, pinned.
2. Schema: `passkeys` (`id` uuid, `user_id` cascade, `credential_id` text unique, `public_key` bytea, `counter` bigint, `transports` text[], `name` text, `created_at`, `last_used_at`); `recovery_codes` (`id` uuid, `user_id` cascade, `code_hash` text, `used_at` nullable); `webauthn_challenges` (`id` uuid, `user_id` nullable cascade, `challenge` text, `expires_at`). Register all three in the user-data list as excluded, with the reason "sign-in secret".
3. The relying-party id and origin come from `ORIGIN`. Challenges expire after five minutes and are single use.
4. **Account page:** "Add a passkey" (registration ceremony, with a name for the device), the list of passkeys with last-used dates, and remove. Removing the last passkey from an account that has no password is refused with an explanation.
5. **Sign-in page:** a "Sign in with a passkey" button using discoverable credentials, beside the existing form. The existing rate limits apply.
6. **Recovery codes.** "Create recovery codes" on the account page makes eight codes of 10 characters from an unambiguous alphabet, shows them once with a download-as-text button, and stores only their scrypt hashes (reuse `hashPassword`). Creating new codes invalidates the old ones. On the sign-in page, "Use a recovery code" takes email and code; on success the code is marked used, the learner is signed in and is sent straight to set a new password. Limit attempts per email and per address as for passwords.
7. On the forgot-password page, mention recovery codes first and keep the existing request form.
8. **Sign-up protection,** with no outside service: a hidden field that people do not fill in and scripts do; a refusal of forms submitted less than two seconds after the page was rendered (a signed timestamp in a hidden field); and the existing per-address limit. A refused attempt gets the same generic response as a success, so a script learns nothing.
9. Sessions, cookies and password handling stay exactly as they are. Admin addresses still cannot be registered through the form.
10. Tests: Playwright with a virtual authenticator in Chromium for register, sign in and remove; recovery code success, reuse refused, and regeneration invalidating old codes; the hidden-field and timing checks; the registry test; all existing account tests still pass unchanged.

## Done when
- The tests pass.
- Screenshots of the account page's passkey section, the recovery codes screen and the sign-in page are in `docs/screens/X04/`.
- The pull request states which browsers were tried with a real passkey, or that only the virtual authenticator was used.

## Not in this package
Email of any kind. Removing passwords. Third-party sign-in.

=== X05
## Goal
The site is backed up off-site every night, watched for outages, protected against overload, cached in front of the home connection, and its capacity is known.

## Why
The site runs on one server on a home connection. Before anyone is invited to it in numbers, losing the server must not lose learners' progress, and a busy day must not take it down. This runs after the phase 5 release so that every service and page exists to be measured.

## Read first
- `docs/runbooks/hal-deploy.md` (sections 7 and 8), every file in `deploy/hal/`
- `app/src/lib/server/auth/rate-limit.ts`, and every address under `app/src/routes/api/`
- `deploy/hal/nyolc-static.yml` and its nginx configuration

## Extra setup
k6, from Grafana's package repository: follow https://grafana.com/docs/k6/latest/set-up/install-k6/ for Debian and Ubuntu.

## Steps
1. **Backups.** Write `deploy/hal/backup-nyolc.sh`: dump the site's database with `pg_dump` in custom format, compress it, name it with the date, copy it to an off-site location with `rclone` (the remote's name is a placeholder variable), and keep 14 daily and 8 weekly copies. Write the matching restore steps and a timer or cron entry. Add all of this to the runbook. The release package installs it. You do not run it on the production host.
2. **Restore drill.** Extend the runbook's drill so that it restores the latest off-site copy into a scratch database and compares row counts of `users`, `attempt_log` and `user_srs_state` with the live ones. Add a place to record the date and result.
3. **Watching.** `deploy/hal/uptime-kuma.yml`: an Uptime Kuma service following the other stack files, with a documented list of checks to create (`/health`, the home page, one lesson, one story, one audio file, `/sitemap.xml`, and each of the helper services' health addresses). Notifications go to a channel the owner chooses; leave a placeholder.
4. **Rate limits.** List every public address under `/api/` with its current limit. Add a limit to any that has none. Public read addresses (`/api/word`, search) get 120 a minute per address; anything that calls a helper service gets 30. Put the table in the runbook and a test for each new limit.
5. **Caching.** Set `Cache-Control` headers: built assets, immutable for a year; audio and images in nginx, a year; public pages that are the same for every visitor (lessons, stories, dictionary and grammar pages for signed-out visitors), `public, max-age=300, s-maxage=3600`; anything for a signed-in learner, `private, no-store`. Add a test that a signed-in response is never cacheable. Document in the runbook how to put the site behind Cloudflare's proxy with these headers, as a step for the owner, since it changes DNS settings on his account.
6. **Load test.** `tools/load/k6-visitors.js`: a script modelling visitors (home, `/learn`, a lesson, word look-ups, a story with audio) and signed-in learners (answering exercises, a review session). Run it against the **local test stack only**, stepping up from 10 to 200 virtual users. Record requests per second, the 95th-percentile response time and the first point of failure in `docs/ops/load-test-<date>.md`, with the workstation's specification, and say plainly that the production host will differ.
7. Add to the runbook a short section "Before a launch": run the load test against production in a quiet hour with the owner's go-ahead, and what numbers to look for.
8. Fix what the local load test finds: missing database indexes (show the slow queries and the plan before and after) and any address that reads the whole of a large table.

## Done when
- The backup script, restore steps, watching service file, limits table and caching rules are merged, with tests for the limits and the cache headers.
- The load-test report is committed, with any fixes it led to.
- Nothing was run against the production host.

## Not in this package
Installing any of this on the production host (the release package does). Changing DNS.

=== X06
## Goal
Every lesson ends with what to do next for that topic: a story to read, a grammar page, a drill, a conversation. The nine lessons with no speaking exercise each gain one.

## Why
This is what makes the site one joined-up place: a lesson on the accusative leads to a story that uses it, the page that explains it, a drill on it and a conversation that needs it. Today lessons end with a link to the next lesson only.

## Read first
- Every lesson file in `app/content/` (titles, objectives, skills)
- The story, grammar, drill and scenario catalogues: `app/content/stories/`, `grammar/`, `drills/`, `scenarios/`
- `docs/content-authoring.md`, `app/scripts/content-schema.mjs`
- `app/src/routes/learn/[lessonId]/+page.svelte`

## Extra setup
The language service, the full dictionary, ffmpeg and the ElevenLabs key.

## Steps
1. Lessons gain an optional `links` section in YAML: `stories`, `grammar`, `drills` and `scenarios`, each a list of ids. Validation fails on an unknown id. Links are not part of the hashed content, so adding them needs no version bump (confirm this as P02 did for tags, and add them to the same exclusion).
2. **Build the mapping.** Create `docs/lesson-links.md`: a table with one row per lesson (all 58) giving its one to three stories at the same level that use its grammar or vocabulary, its grammar topics, its drills and its scenario if one fits. Choose by reading the content, not by title alone. For stories, check that the story really contains the lesson's point (search the story's tokens for the forms). Have the table reviewed by Codex and Gemini with the instruction to open each linked item and say whether it fits.
3. Write the mapping into the lesson files.
4. On the lesson page, after the last exercise, a section "Keep going" with up to four cards: Read, Look it up, Practise, Speak. A card appears only if the lesson has a link of that kind and that feature is switched on.
5. **Speaking exercises.** Find the nine published lessons with no `speaking` exercise (`grep -L "type: speaking"` over the lesson files). Add one to each: a phrase of two or more words from that lesson's own validated material. This is a content change: bump each lesson's `version`, generate the audio, run the second-model check, and keep each lesson at ten exercises or fewer by the guide's rule (if a lesson already has ten, replace its weakest recognition exercise and say which).
6. Tests: validation of unknown ids; the section renders only the available kinds; a lesson with no links shows no empty section.

## Done when
- All 58 lessons have at least a grammar link and a drill link, and every lesson from A1 to B1 has at least one story. The pull request shows a count by kind.
- `grep -L "type: speaking"` over published lessons returns nothing.
- `docs/lesson-links.md` is committed with the review record.
- Screenshots of the "Keep going" section at both widths are in `docs/screens/X06/`.

## Not in this package
Writing new stories, grammar pages or drills to fill a gap. List the gaps under "Needs a new issue".

=== X07
## Goal
A person has gone through every kind of page with a keyboard and a screen reader, the problems found are fixed, and the automated accessibility test covers every page type.

## Why
The product commits to WCAG 2.1 AA. Automated checks catch about a third of real problems. The rest need someone to actually try.

## Read first
- `PRODUCT.md` (Accessibility and inclusion), `DESIGN.md`
- `app/e2e/a11y.spec.ts`, `app/e2e/helpers/a11y.ts`
- The WCAG 2.1 quick reference: https://www.w3.org/WAI/WCAG21/quickref/

## Extra setup
A screen reader: Orca on Linux (`sudo apt-get install -y orca`), in a headless or nested session so that it does not speak through the workstation's speakers at night. If a Mac is reachable, VoiceOver with Safari as well.

## Steps
1. List every page type in the app (walk `app/src/routes`): about 40. Extend `a11y.spec.ts` to load one example of each, signed in where needed, and fix anything it reports.
2. **Keyboard pass,** every page type: reach and use every control with Tab, Shift+Tab, Enter, Space, Escape and the arrow keys; focus is always visible; focus order follows reading order; nothing traps focus; popovers and panels return focus when closed. Record each failure with the page, the element and what happened.
3. **Screen reader pass,** on these flows at least: sign up; a lesson with each exercise type; a review session; a story in both reader modes with audio; the dictionary search and a word table; a drill round; a mock exam section with the clock; the writing lab result. Check that every control has a name, that answers and feedback are announced, that the exam clock is announced at sensible intervals and not every second, and that Hungarian text is marked with `lang="hu"` so it is pronounced as Hungarian.
4. **Visual checks:** text contrast of at least 4.5 to 1 for every colour pair in use (compute them from the colour variables); the page at 200% zoom and at 320 px wide with no loss of content; `prefers-reduced-motion` honoured everywhere; the accented letters `ő`, `ö`, `ű`, `ü` distinguishable at the smallest size used for Hungarian.
5. **Touch targets** of at least 44 px for every control on a phone, except words inside running text.
6. Write `docs/accessibility-audit-<date>.md`: the method, the table of findings with severity, and what was fixed.
7. Fix every finding that blocks a task or fails AA. Smaller ones are listed under "Needs a new issue".

## Done when
- `a11y.spec.ts` covers every page type and passes.
- The audit document is committed and every blocking finding is fixed, with before and after noted.
- The pull request states which screen reader and browser combinations were actually used.

## Not in this package
Redesigning pages. WCAG AAA.

=== X08
## Goal
Everything needed to tell people about the site is drafted and waiting for Jaypaul: announcement posts, a message to teachers, a message to possible native reviewers, a set of screenshots, and a public changelog page.

## Why
A site nobody hears about helps nobody. But announcements go out under the owner's name, so they are drafts only. Nothing in this package is sent or posted.

**Drafts only. Do not post, send or submit anything anywhere.**

## Read first
- `PRODUCT.md` (brand personality: momentum, warmth, honesty)
- `/help`, `/credits`, `docs/ops/load-test-*.md`, the coverage figures on `/admin/reviews`
- If the `humanizer` skill is available, run every draft through it.

## Steps
1. Create `docs/launch/` with one file per draft, in English:
   - `show-hn.md`: a title and a short first comment saying what it is, what is different, what is honest about it (AI-drafted, how much is native-checked, what is switched off), and what feedback is wanted.
   - `reddit-hungarian.md` and `reddit-languagelearning.md`: written for each community's rules. Read the rules first and note them at the top.
   - `teachers.md`: a short message to Hungarian teachers and university language departments, about the printable sheets, the graded stories and the correction form.
   - `reviewers.md`: a message asking native speakers to spend ten minutes in the review queue, explaining exactly what they would do and why it matters.
   - `one-page.md`: what the site is, in 200 words, with five facts and five screenshots.
2. Every claim in a draft must be true on the day and checkable: counts of lessons, stories and words from the database; what share is native-confirmed from the coverage page; nothing about exam requirements beyond `docs/exams/claims.md`. List each claim with where it comes from at the bottom of each file.
3. Take a fresh set of screenshots at phone and desktop widths of the ten best screens, into `docs/launch/screens/`.
4. **Changelog page** `/changelog`: a public page rendered from `app/content/changelog.yaml`, newest first, with one entry per release in plain words. Write the entries for the releases so far from the release issues. Add it to the footer, with `Meta` and the sitemap.
5. Add a "What's new" line on the Today page that links to the newest changelog entry for a week after each release.
6. Tests: the changelog renders; `expectNoA11yViolations`.

## Done when
- The six drafts and the screenshots are committed, each with its list of claims and sources.
- `/changelog` is live in the test stack.
- The pull request says clearly that nothing has been posted and that each draft waits for Jaypaul.

## Not in this package
Posting anything. Paid promotion. Social media accounts.

=== L6
## Goal
Phase 6 is live: the installable offline app, progress and habit pages, exports, passkeys, backups and monitoring, lesson links, the accessibility fixes, the changelog, and every content batch still outstanding.

## Why
This is the release at which the plan's targets are measured.

**This package changes the live site. It needs Jaypaul's go-ahead before step 7.**

## Read first
- `docs/runbooks/hal-deploy.md`
- Master plan section 4 (the targets)
- The release notes in every phase 6 pull request

## Steps
1. Confirm every blocking package is closed and merged, including the remaining story and grammar batches.
2. On a clean checkout of `main`: full setup and `scripts/verify.sh`.
3. `npm run audio:pull && npm run audio:verify`, the same for images, `npm run stories:check` on everything, and `npm run content:qa`.
4. `scripts/lighthouse.sh` on one page of every public type. All scores must be 95 or more.
5. **Measure the targets.** Write `docs/ultra-update-scorecard.md`: for each row of the table in section 4 of the master plan, the target, the measured figure, and where the figure comes from. Be exact about anything missed.
6. Update `/help` for everything new, and add the changelog entry. Post the release summary: the backup job, the watching service, the caching headers, the new variables, and the rollback.
7. After the go-ahead: back up, ship, copy the audio and images, install the backup job and the watching service, and run the restore drill once, recording the result in the runbook.
8. Check the live site with a headless browser: install prompt available, a saved story readable offline, the progress page, an Anki file download, sign in with a recovery code on a test account, the changelog. Save screenshots under `docs/screens/L6/live/`.
9. With the owner's go-ahead for a quiet hour, run the load test against production as the runbook describes, and record the result.

## Done when
- Live checks pass, with screenshots.
- The scorecard is committed.
- The restore drill is recorded.
- A comment records the image revision, the backup name and the time.

## Not in this package
Announcing the site: the drafts in `docs/launch/` wait for Jaypaul. Code changes other than the help page.
