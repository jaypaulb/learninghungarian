Closes #

## What changed

## Verify summary

<!-- Paste the table that scripts/verify.sh prints. -->

## Screenshots

<!-- For anything a visitor can see: 390 px and 1280 px, from docs/screens/<package id>/. Otherwise write "Nothing visible changed". -->

## Also fixed

## Needs a new issue

## Checklist

- [ ] The title is a Conventional Commit, and the branch is `type/short-description`
- [ ] `scripts/verify.sh` passes, and `main` was merged into this branch only if the two conflicted (once, never rebased)
- [ ] The base is `main`, not another pull request's branch
- [ ] New logic has a test
- [ ] Migrations only add, and each new user table is registered and described in the privacy text
- [ ] Hungarian follows `docs/content-authoring.md`, `version` is bumped where content changed, and it is written here as `magyar szó` (english meaning)
- [ ] No keys, passwords, tokens, email addresses or host details in the code, the commits or this text
- [ ] GitHub Actions was confirmed off before every push
- [ ] Files were staged by name, hooks were not skipped, and history was not rewritten

## Done when

<!-- Copy the list from the issue. Tick each item and give its evidence. -->
