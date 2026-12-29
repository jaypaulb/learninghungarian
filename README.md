# Magyarul: learn Hungarian, free, zero to B2

A complete Hungarian course as a web app: structured lessons from the alphabet to B2, nine exercise types, spaced repetition, audio on every Hungarian line, speaking practice and an AI tutor. Live at https://magyarul.nyolc.cc.

Lessons are drafted by an AI model and cross-checked by a second model. A native speaker has not reviewed them yet; each lesson carries an honest status label and a "Suggest a correction" form.

## What is here

- `app/`: the SvelteKit app (Postgres, Drizzle, Tailwind), tests (vitest and Playwright) and the lesson content in `app/content/<tier>/<module>/*.yaml`.
- `docs/content-authoring.md`: how to write and validate lessons.
- `docs/build-agent-handbook.md`: how to set up, test and open a pull request.
- `docs/runbooks/hal-deploy.md`: how it is built and shipped.
- `PRODUCT.md`, `DESIGN.md`: who it is for and how it should look and sound.
- The root `index.md`, `_layouts/`, `lessons/` and `docs/*.html` are the original static GitHub Pages site, kept live at https://jaypaulb.github.io/learninghungarian/.

## Run it locally

You need git, `gh`, Docker, Node 24, npm, python3, ffmpeg and shellcheck. The setup script checks for them and prints the install command for anything missing.

```bash
scripts/dev-setup.sh     # shared Postgres container, this checkout's own database, packages, content, test browsers
scripts/verify.sh        # every check: types, unit and database tests, browser tests, accessibility
```

To work on the app with live reload:

```bash
source scripts/dev-env.sh && cd app && npm run dev -- --port "$PORT"
```

Each checkout gets its own database and port, worked out from its path, so several can run at once. `scripts/verify.sh --fast` skips the browser steps, and `scripts/test-stack.sh up|down|status` runs the app that the browser tests use. CI is not used; everything runs locally. `docs/build-agent-handbook.md` explains all of it, and the rules for contributing a change.

## Status

Content is complete from A1 to B2. Accounts are email and password, handled in the app (scrypt hashes, `session` cookie). There is no email sending: a forgotten password goes through the `/forgot` form, and the admin sets a new one at `/admin/resets` and emails it by hand (`app/scripts/set-password.mjs` does the same from the command line). Learners can also add passkeys, and recovery codes that let them set a new password themselves (`/account`). There is no Google sign-in, on purpose.

## Licence

Jaypaul Barrow reserves all rights to the [original course content](CONTENT-LICENSE.md) and generated audio, both outside the software’s [MIT licence](LICENSE).
Do not use the [ElevenLabs clips](docs/licences.md#elevenlabs-terms) to train a model.

[Outside sources and their licences](NOTICE.md)
