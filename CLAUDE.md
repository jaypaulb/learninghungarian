# Magyarul (learninghungarian)

A free Hungarian course, zero to B2, as a SvelteKit web app at https://magyarul.nyolc.cc. Read `README.md` first, then `PRODUCT.md` and `DESIGN.md` before touching UI.

## Layout

- `app/`: SvelteKit + Postgres (Drizzle) + Tailwind. Tests: vitest and Playwright. Run `scripts/dev-setup.sh` once, then `scripts/verify.sh` (`--fast` skips the browser steps). It starts the app in test mode on this worktree's own port and database; the `docker compose` stack cannot run the browser tests.
- Inside `app/`, import from `app/src/lib/` with the package subpath and file extension, for example `#lib/engine/validate.ts`.
- `services/nlp/`: Python language service (HuSpaCy lemmas and tags, hunspell spelling); the app calls it through `app/src/lib/server/nlp/client.ts`.
- `services/pron/`: Python pronunciation service, a hint on one sound of a recording, never a mark. Off unless `PRON_BASE_URL` is set. Which contrasts it judges is a setting; its limits come from `tools/pron-lab` (`docs/pron-lab/`).
- `app/content/<tier>/<module>/*.yaml`: lessons (A1 to B2, and the first module of C1) and `app/content/<tier>/_assessment.yaml` checkpoints. Audio is generated with ElevenLabs (two voices, `f/` and `m/`, which visitors choose between; `n/` for single-voice audio) and listed in `app/audio-manifest.json`. New MP3s stay out of git, in bundles on a private assets repository. Needs `ELEVENLABS_API_KEY`; `npm run audio:generate` skips clips in the manifest (see `docs/content-authoring.md`, "Audio").
- `app/content/drills/*.yaml`: the drills of `/practice`, sentence frames with fillers whose forms come from the dictionary (`docs/content-authoring.md`, "Drills").
- `app/content/grammar/*.yaml`: the pages of `/grammar`; table forms are checked against the dictionary on import, and a `reviewed` page needs the pass `npm run grammar:check` records (`docs/content-authoring.md`, "Grammar guide pages").
- `app/i18n/<language>/*.yaml`: explanations and interface text in other languages than English (German for A1), behind `languages` in `PUBLIC_FEATURES`. New interface text goes through `$t('…')` (`docs/build-agent-handbook.md`, "Text in another language"; `docs/content-authoring.md`, "Other languages").
- `android/`: the Android app, a Trusted Web Activity of the live site; how to build and test it is in `android/README.md`.
- `docs/build-agent-handbook.md`: setup, the test stack, migrations and the pull request rules. Read it before changing code.
- `app/src/lib/offline/`, `app/src/service-worker/index.ts`: the installable app, saved pages and answers kept until they are sent (`docs/build-agent-handbook.md`, "Without a connection").
- `docs/ai-routing.md`: which model each AI job may use and the monthly money cap. Every paid call to a language model goes through `chat()` with a `job`; spoken replies (ElevenLabs) have a monthly character limit of their own.
- `docs/story-authoring.md`: how to write a story (`stories:new`, `stories:tokens`, `stories:review-prompt`), the story file (`app/content/stories/<level>/`, series bibles in `_series/`), and `npm run stories:check`, the level check a story must pass before `status: reviewed`.
- `docs/content-authoring.md`: how to write and validate lessons (Codex cross-check before `status: reviewed`).
- `docs/runbooks/hal-deploy.md`: build locally and ship to hal.
- The root `index.md`, `_layouts/`, `lessons/` and `docs/*.html` are the original Jekyll site on GitHub Pages. Leave them alone.

## Rules

- Never use GitHub Actions (cost not approved). Build and test locally; confirm Actions is disabled before pushing.
- Bump a lesson's `version` on any content change once it has been imported anywhere real; run `npm run audio:generate -- --bundle <name>` before `npm run content:import`. Draft lessons (the `a1-smoke-test` fixture the e2e tests use) are only imported when `IMPORT_DRAFTS=1`, which `npm run content:import` sets; the production entrypoint does not, so they never ship.
- Accounts are in-app: email + password (scrypt) with a `session` cookie, no email sending. Forgot password = public `/forgot` form that stores a request; the admin opens `/admin/resets`, clicks "New password" (random, shown once) and emails it by hand to the address (`app/scripts/set-password.mjs` is the CLI route). Learners can add passkeys and one-time recovery codes on `/account`; both are extra ways in, never a replacement for the password. Changing them needs the password or a passkey again (`hasProof('confirmed')`), and both reset routes remove them. The passkeys belong to the host name in `ORIGIN`: changing it makes every one of them useless. No Google/OAuth sign-in by decision (Jaypaul does not want to manage a Google Cloud client). `X-Forwarded-User` / `DEV_USER_EMAIL` are honoured only outside production (tests and dev); never trust the header in production. Admin addresses (`ADMIN_EMAILS`) cannot be registered through the form.
- Commits: Conventional Commits (`feat(lessons): ...`).
