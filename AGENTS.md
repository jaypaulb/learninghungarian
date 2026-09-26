# AGENTS.md — Learning Hungarian

<!-- READ FIRST: Reviewer/agent orientation for this repo. -->
<!-- Note: a comprehensive CLAUDE.md also exists at root (authoring conventions,
     commit format, styling guide). This AGENTS.md is the reviewer-facing map;
     CLAUDE.md is the fuller authoring guide. They intentionally overlap. -->

## What this repo is

An interactive educational **static website** for learning Hungarian. Jekyll +
GitHub Pages, published at https://jaypaulb.github.io/learninghungarian/. There
is almost **no executable application code** — the substance is content:
HTML lesson pages, SVG images, Markdown, and YAML site config.

## Layout (what to review where)

| Path | Contents | Review focus |
|------|----------|--------------|
| `lessons/*.html` | Self-contained lesson pages (alphabet, vowelsounds, verb_to_be). Each embeds its own `<style>` and inline `<script>` (vanilla JS exercises). Tailwind + fonts via CDN. | The only real "code" — inline JS exercise logic, answer-checking correctness, accessibility, Hungarian-content accuracy. |
| `index.md` | Landing page; hand-maintained list of lesson links. | Must stay in sync with actual files in `lessons/`. |
| `index.html` | Alternative entry point. | Consistency with `index.md`. |
| `_layouts/default.html` | Base Jekyll layout. | — |
| `_config.yml` | Jekyll config (minima theme, default layout). | Small; breaking it breaks the build. |
| `favicon.svg` / `favicon.html` | Site favicon assets. | — |
| `images/alphabet/` | SVG images for the alphabet lesson. | — |
| `devdocs/`, `agent-os/` | Planning docs (curriculum-plan, roadmap, mission, task-list, issues). Not published site content. | Non-code; consistency only. |
| `gh_pages_*.json`, `gh_repo_info.json` | Cached GitHub API dumps. Not site content; safe to ignore. | — |

## Conventions (see CLAUDE.md for detail)

- Lessons are **self-contained**: inline `<style>` and inline `<script>`; **no
  external JS/CSS files**. Dependencies come from CDN only (Tailwind, Google
  Fonts `Inter`).
- Styling: Tailwind utility classes, slate/teal palette, `max-w-3xl mx-auto`
  container, mobile-first `md:` breakpoint.
- Lesson filenames: `snake_case.html`. Markdown docs: `kebab-case.md`.
- No build step, no npm/bundler, no test framework. Verification is manual:
  Jekyll builds clean, no console errors, exercises validate answers, links work.

## Known inconsistencies worth checking during review

- **Stale README**: `README.md` describes lessons living in `/docs` and a
  `_posts` directory — neither exists. Actual lessons are in `lessons/`. If a
  change touches structure, README likely needs correcting.
- `index.md` lesson links are maintained by hand — verify every linked
  `lessons/*.html` exists and every existing lesson is linked.
- Two landing pages (`index.md` and `index.html`) can drift apart.

## Out of scope / do not

- Don't introduce external JS/CSS files, npm, or a bundler.
- Don't break Jekyll/GitHub-Pages build compatibility (Liquid, `_config.yml`).
- Don't add unsolicited documentation files.
