#!/usr/bin/env bash
# Every check a pull request must pass. Stops at the first failure.
#   scripts/verify.sh         everything
#   scripts/verify.sh --fast  no browser steps
set -euo pipefail
# Playwright sets FORCE_COLOR. With NO_COLOR too, Node appends a warning to live-check output.
unset NO_COLOR

cd "$(dirname "$0")/.."
# shellcheck source=scripts/dev-env.sh
source scripts/dev-env.sh
# Tests use the mock, even when dev-env.sh found a running language service. The content checks
# use the real one.
nlp_url="${NLP_BASE_URL:-}"
unset NLP_BASE_URL ELEVENLABS_API_KEY
export PRON_BASE_URL=mock

steps=(setup types unit content stack browser a11y)
fast=0
case "${1:-}" in
  '') ;;
  --fast) fast=1; steps=(setup types unit content) ;;
  *) echo "verify.sh: unknown option '$1'. Usage: scripts/verify.sh [--fast]" >&2; exit 1 ;;
esac

declare -A label=(
  [setup]='Setup is current'
  [types]='Type check'
  [unit]='Unit and database tests'
  [content]='Content checks'
  [stack]='Test stack'
  [browser]='Browser tests'
  [a11y]='Accessibility tests'
)
declare -A result=() detail=()
tmp="$(mktemp -d -t lh-verify-XXXXXXXX)"

finish() {
  local code=$? s
  trap - EXIT INT TERM
  if [ "$fast" = 0 ]; then scripts/test-stack.sh down || true; fi
  local failures=''
  [ ! -s "$tmp/failures" ] || failures="$(cat "$tmp/failures")"
  rm -rf "$tmp"
  printf '\nverify.sh summary (database %s, port %s, commit %s)\n\n' \
    "$LH_DB" "$LH_PORT" "$(git describe --always --dirty --exclude '*')"
  printf '| %-23s | %-7s | %s\n' Step Result Detail
  printf '|-------------------------|---------|-------\n'
  for s in "${steps[@]}"; do
    printf '| %-23s | %-7s | %s\n' "${label[$s]}" "${result[$s]:-not run}" "${detail[$s]:-}"
  done
  if [ "$code" = 0 ]; then
    [ "$fast" = 0 ] && printf '\nPASSED\n' || printf '\nPASSED (fast: the browser steps were not run)\n'
    [ "${result[content]:-}" != PARTIAL ] || echo 'The content checks are PARTIAL: that step proves only what it says it checked.'
  elif [ "$code" = 130 ] || [ "$code" = 143 ]; then
    printf '\nINTERRUPTED: this run proves nothing. Run it again.\n'
  else
    [ -z "$failures" ] || printf '\nFailed tests:\n%s\n' "$failures"
    printf '\nFAILED: the first error is above the summary.\n'
  fi
  exit "$code"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Count only this run's files. Other worktrees create and remove theirs at the same time.
export TMPDIR="$tmp/work"
export NODE_COMPILE_CACHE="$tmp/node-cache" PWTEST_CACHE_DIR="$tmp/playwright-cache" JITI_CACHE=false
mkdir "$TMPDIR"
entries() { find "$TMPDIR" -mindepth 1 -maxdepth 1 -printf . | wc -c; }
before="$(entries)"

run() { # run <step> <command...>
  local s="$1" start=$SECONDS
  shift
  printf '\n==> %s\n' "${label[$s]}"
  result[$s]=FAILED
  "$@"
  result[$s]=passed
  detail[$s]="${detail[$s]:+${detail[$s]}, }$((SECONDS - start)) s"
}

# failed_tests <step>: keeps the names and first errors of the step's failed tests for the end.
failed_tests() {
  (cd app && node scripts/failed-tests.mjs "$tmp/$1.json" "$tmp/$1.log") | sed "s/^/  ${label[$1]}: /" >> "$tmp/failures" || true
}

# counts <step> <report> <expression giving [passed, failed, skipped]>
# Fails if a test was skipped or none ran: a silent skip looks like a pass.
counts() {
  local passed failed skipped
  read -r passed failed skipped < <(node -e '
    const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    console.log(eval(process.argv[2]).join(" "));' "$2" "$3")
  detail[$1]="$passed passed, $failed failed, $skipped skipped"
  if [ "$skipped" != 0 ]; then
    echo "verify.sh: $skipped tests were skipped. Database tests skip when DATABASE_URL is not set; other tests must not be skipped." >&2
    return 1
  fi
  [ "$passed" != 0 ] || { echo "verify.sh: no test ran." >&2; return 1; }
}

setup_current() {
  scripts/dev-env.test.sh
  [ -d app/node_modules ] || { echo "verify.sh: the packages are not installed. Run: scripts/dev-setup.sh" >&2; return 1; }
  (cd app && node scripts/check-dev-db.mjs)
}

unit() {
  local status=0
  npm --prefix app run test:unit -- --reporter=default --reporter=json --outputFile.json="$tmp/unit.json" 2>&1 | tee "$tmp/unit.log" || status=$?
  [ "$status" = 0 ] || failed_tests unit
  [ -s "$tmp/unit.json" ] || return 1
  counts unit "$tmp/unit.json" '[r.numPassedTests, r.numFailedTests, r.numPendingTests + r.numTodoTests]'
  return "$status"
}

content() {
  local status=0 url=''
  if [ -n "$nlp_url" ] && curl -sf -m 5 -o /dev/null "$nlp_url/health"; then
    url="$nlp_url"
  else
    echo "content checks: language service not running, spelling is skipped (scripts/dev-setup.sh --with-nlp starts it)"
  fi
  result[content]=FAILED
  NLP_BASE_URL="$url" npm --prefix app run content:qa || status=$?
  # 2: no error in what was checked, but not everything was. It does not fail the run, nor pass.
  case "$status" in
    0) result[content]=passed ;;
    2)
      result[content]=PARTIAL
      detail[content]='not everything was checked, see the PARTIAL lines above'
      ;;
    *) return "$status" ;;
  esac
}

playwright() { # playwright <step> <playwright options...>
  local s="$1" status=0
  shift
  PLAYWRIGHT_JSON_OUTPUT_NAME="$tmp/$s.json" npm --prefix app run test:e2e -- --reporter=list,json "$@" 2>&1 | tee "$tmp/$s.log" || status=$?
  [ "$status" = 0 ] || failed_tests "$s"
  [ -s "$tmp/$s.json" ] || return 1
  counts "$s" "$tmp/$s.json" '[r.stats.expected, r.stats.unexpected + r.stats.flaky, r.stats.skipped]'
  return "$status"
}

run setup setup_current
run types npm --prefix app run check
run unit unit
printf '\n==> %s\n' "${label[content]}"
content
if [ "$fast" = 0 ]; then
  run stack scripts/test-stack.sh up
  run browser playwright browser --grep-invert @a11y
  run a11y playwright a11y --grep @a11y
fi

after="$(entries)"
echo "Temporary entries in this run: $before before, $after after"
if [ "$after" != "$before" ]; then
  find "$TMPDIR" -mindepth 1 -maxdepth 1 >&2
  exit 1
fi
