#!/usr/bin/env bash
# Lighthouse, at phone settings (its default), against this worktree's running test stack.
#   scripts/test-stack.sh up && scripts/lighthouse.sh /learn
# Prints the four scores out of 100. Uses Playwright's Chromium unless CHROME_PATH is set.
set -euo pipefail

cd "$(dirname "$0")/.."
# shellcheck source=scripts/dev-env.sh
source scripts/dev-env.sh

path="${1:?usage: scripts/lighthouse.sh <path>, for example /learn}"
export CHROME_PATH="${CHROME_PATH:-$(cd app && node -e 'console.log(require("@playwright/test").chromium.executablePath())')}"
report="$(mktemp)"
trap 'rm -f "$report"' EXIT

npx --yes lighthouse@12 "$ORIGIN$path" --quiet --output=json --output-path="$report" \
  --chrome-flags='--headless=new --mute-audio'

# The ${...} below is JavaScript, so the single quotes are meant.
# shellcheck disable=SC2016
node -e '
  const report = JSON.parse(require("fs").readFileSync(process.argv[1]));
  if (report.runtimeError) { console.error(report.runtimeError.message); process.exit(1); }
  const scores = Object.values(report.categories).map((c) => `${c.title} ${Math.round(c.score * 100)}`);
  console.log(`${process.argv[2]}: ${scores.join(", ")}`);
' "$report" "$path"
