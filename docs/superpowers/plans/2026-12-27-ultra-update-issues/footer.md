---

## Rules for every package

**Before you start**

1. Check that every issue listed under "Blocked by" is closed. If one is open, stop.
2. Read `docs/build-agent-handbook.md`. Create your worktree and branch as it says, run `scripts/dev-setup.sh`, then `scripts/verify.sh`. Verify must pass before you change anything. If it does not, report that on this issue and stop. (Package G01 creates these files. If you are doing G01, follow its own steps instead.)
3. Read every file under "Read first" in full.

**While you work**

- Do exactly this package. Small problems you find in files you are already changing (a bug, a stale comment, a wrong count) are fixed in the same pull request and listed under "Also fixed". Anything bigger is listed under "Needs a new issue". Do not start it.
- New logic gets a test: `*.test.ts` beside pure code, `*.integration.test.ts` for database code, `app/e2e/*.spec.ts` for anything a visitor can see.
- Database changes: edit `app/src/lib/server/db/schema.ts`, run `npm run db:generate`, commit the generated files in `app/drizzle/`. Only add. Never drop or rename anything that exists on `main`. A table that stores anything about a user has a `user_id` with `onDelete: 'cascade'`, is registered in `app/src/lib/server/db/user-data.ts` (exported, or excluded with a reason), and is described in the privacy section of the About page. Before merge, merge `main` into your branch (never rebase). If `app/drizzle/` conflicts, take `main`'s copy of that folder, delete your generated files, run `npm run db:generate` again, then `scripts/dev-setup.sh --reset-db` and `scripts/verify.sh`.
- A new kind of public page registers itself in the sitemap and sets a title and description (handbook, "Public pages").
- Hungarian text follows `docs/content-authoring.md`. Bump `version` when imported content changes. Never set `community_verified`. In issues and pull requests write Hungarian as `magyar szó` (english meaning), because the project owner does not read Hungarian.
- Visible changes get Playwright screenshots at 390 px and 1280 px wide, saved under `docs/screens/<package id>/` and shown in the pull request.
- The repository is public. No keys, passwords, tokens, email addresses or host details in code, commits, issues or pull requests. Keys come from the password store through the `secret` skill and are passed as environment variables.
- Do not touch the root `index.md`, `_layouts/`, `lessons/` or `docs/*.html`. They are the old site.
- Do not deploy, and do not connect to the production host.

**Before you open the pull request**

1. `scripts/verify.sh` passes. Paste its summary into the pull request.
2. `gh api repos/jaypaulb/learninghungarian/actions/permissions --jq .enabled` prints `false`. If it prints `true`, or fails, stop and report. GitHub Actions must never run for this project.
3. Stage files by name. Never `git add .`, never `--no-verify`, never rewrite history.
4. Branch name is `type/short-description` (type is one of feat, fix, docs, style, refactor, perf, test, build, chore). The pull request title is a Conventional Commit, for example `feat(reader): interlinear story reader`. The body starts with `Closes #<this issue>` and ends with the "Done when" list, each item ticked with its evidence.

**If something fails or does not match**

Stop. Comment on this issue with the raw error, what you think caused it and what you propose. Do not retry the same thing more than once, do not widen the task and do not guess. If these instructions disagree with the code you find, the code is right: say what differs and ask.
