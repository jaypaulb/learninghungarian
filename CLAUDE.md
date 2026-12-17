# Magyarul (learninghungarian)

A free Hungarian course, zero to B2, as a SvelteKit web app at https://magyarul.nyolc.cc. Read `README.md` first, then `PRODUCT.md` and `DESIGN.md` before touching UI.

## Layout

- `app/`: SvelteKit + Postgres (Drizzle) + Tailwind. Tests: vitest (`npm run test:unit`) and Playwright (`npm run test:e2e`, needs a running build with `AI_PROVIDER=mock STT_PROVIDER=mock`).
- `app/content/<tier>/<module>/*.yaml`: lessons (A1 to B2) and `app/content/<tier>/_assessment.yaml` checkpoints. Audio is generated with ElevenLabs (two voices, `f/` and `m/`; the site lets visitors choose) and committed in `app/static/audio/`. Needs `ELEVENLABS_API_KEY`; `npm run audio:generate` skips files that exist.
- `docs/content-authoring.md`: how to write and validate lessons (Codex cross-check before `status: reviewed`).
- `docs/runbooks/hal-deploy.md`: build locally and ship to hal.
- The root `index.md`, `_layouts/`, `lessons/` and `docs/*.html` are the original Jekyll site on GitHub Pages. Leave them alone.

## Rules

- Never use GitHub Actions (cost not approved). Build and test locally; confirm Actions is disabled before pushing.
- Bump a lesson's `version` on any content change once it has been imported anywhere real; run `npm run audio:generate` before `npm run content:import`. Draft lessons (the `a1-smoke-test` fixture the e2e tests use) are only imported when `IMPORT_DRAFTS=1`, which `npm run content:import` sets; the production entrypoint does not, so they never ship.
- Sign-in is a gateway header (`X-Forwarded-User`) today; an in-app Google sign-in is the planned replacement before an open public launch.
- Commits: Conventional Commits (`feat(lessons): ...`).
