# Magyarul: learn Hungarian, free, zero to B2

A complete Hungarian course as a web app: structured lessons from the alphabet to B2, nine exercise types, spaced repetition, audio on every Hungarian line, speaking practice and an AI tutor. Live at https://magyarul.nyolc.cc.

Lessons are drafted by an AI model and cross-checked by a second model. A native speaker has not reviewed them yet; each lesson carries an honest status label and a "Suggest a correction" form.

## What is here

- `app/`: the SvelteKit app (Postgres, Drizzle, Tailwind), tests (vitest and Playwright) and the lesson content in `app/content/<tier>/<module>/*.yaml`.
- `docs/content-authoring.md`: how to write and validate lessons.
- `docs/runbooks/hal-deploy.md`: how it is built and shipped.
- `PRODUCT.md`, `DESIGN.md`: who it is for and how it should look and sound.
- The root `index.md`, `_layouts/`, `lessons/` and `docs/*.html` are the original static GitHub Pages site, kept live at https://jaypaulb.github.io/learninghungarian/.

## Run it locally

```bash
docker run --rm -d --name pg-dev -e POSTGRES_USER=hungarian -e POSTGRES_PASSWORD=hungarian \
  -e POSTGRES_DB=hungarian -p 5433:5432 postgres:16
cd app && npm ci
export DATABASE_URL=postgres://hungarian:hungarian@localhost:5433/hungarian DEV_USER_EMAIL=you@example.com
npm run db:migrate && npm run content:import && npm run dev
```

Tests: `npm run test:unit`, and `npm run test:e2e` against a running build (`docker compose up --build`). CI is not used; everything runs locally.

## Status

Content is complete from A1 to B2. Accounts are email and password, handled in the app (scrypt hashes, `session` cookie). There is no email sending: a forgotten password goes through the `/forgot` form, and the admin sets a new one at `/admin/resets` and emails it by hand (`app/scripts/set-password.mjs` does the same from the command line). There is no Google sign-in, on purpose.

## Licence

See `LICENSE`.
