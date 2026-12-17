# AGENTS.md: Magyarul

Reviewer map. The fuller guide is `CLAUDE.md`; `README.md` has the overview.

| Path | What it is | Review focus |
|---|---|---|
| `app/src/routes/` | SvelteKit pages and API routes | auth (`locals.user`), quotas on `/api/tutor`, speech guard in production |
| `app/src/lib/engine/` | Exercise components and answer validation | accent-aware grading, one defensible answer per free-response item |
| `app/src/lib/server/` | DB, content import, progress, AI and speech adapters | drift guard, idempotent import, metering |
| `app/content/` | Lesson and assessment YAML (A1 to B2) | Hungarian accuracy, answer keys, honest status labels |
| `app/static/audio/` | ElevenLabs (eleven_v3) MP3s in `f/` and `m/` (female Vica, male Miklós) plus `manifest.json` | every audio string present, no orphans |
| `docs/` | Authoring guide and deploy runbook | accuracy against the code |
| `index.md`, `_layouts/`, `lessons/` | Original static GitHub Pages site | legacy, leave alone |
