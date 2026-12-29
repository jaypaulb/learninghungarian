#!/usr/bin/env bash
# Runs the built app in test mode on this worktree's own port and database.
#   scripts/test-stack.sh up|down|status
set -euo pipefail

cd "$(dirname "$0")/.."
# shellcheck source=scripts/dev-env.sh
source scripts/dev-env.sh
# Tests use the mock, even when dev-env.sh found a running service.
unset NLP_BASE_URL ELEVENLABS_API_KEY
export PRON_BASE_URL=mock

PID_FILE="$LH_ROOT/.lh-test-stack.pid"
LOG_FILE="$LH_ROOT/.lh-test-stack.log"

die() { printf '\ntest-stack.sh: %s\n' "$*" >&2; exit 1; }

# Prints the process id if this worktree's stack is running. The directory check
# means a recycled process id is never mistaken for it, and never killed.
running_pid() {
  local pid
  pid="$(cat "$PID_FILE" 2>/dev/null)" && [ -n "$pid" ] || return 1
  [ "$(readlink "/proc/$pid/cwd" 2>/dev/null)" = "$LH_ROOT/app" ] || return 1
  echo "$pid"
}

down() {
  local pid
  if pid="$(running_pid)"; then
    kill "$pid" 2>/dev/null || true
    for _ in $(seq 50); do
      running_pid >/dev/null || break
      sleep 0.1
    done
    if running_pid >/dev/null; then kill -9 "$pid" 2>/dev/null || true; fi
    echo "Test stack stopped (process $pid)."
  else
    echo "Test stack is not running."
  fi
  rm -f "$PID_FILE"
}

fail_up() {
  printf '\n--- last lines of %s ---\n' "$LOG_FILE" >&2
  tail -n 30 "$LOG_FILE" >&2 || true
  down >&2
  die "$*"
}

# get <path> [curl options]: prints the status code, and leaves the page in $page.
get() {
  local path="$1"
  shift
  curl -s --noproxy '*' --max-time 10 -o "$page" -w '%{http_code}' "$@" "$ORIGIN$path" || true
}

up() {
  [ -d app/node_modules ] || die "the packages are not installed. Run: scripts/dev-setup.sh"
  if running_pid >/dev/null; then down; fi

  local holder pid code signed_in
  holder="$(ss -ltnH "sport = :$LH_PORT")"
  [ -z "$holder" ] || die "port $LH_PORT is already in use by something else:
$holder
Choose a free port and use it for every command, for example:
  export LH_PORT=3950"

  cd app
  npm run build
  # Not passed on: DEV_USER_EMAIL would sign every visitor in, SMTP_PASS would send
  # real email, and PUBLIC_UMAMI_* would count test visits.
  # ADMIN_EMAILS: the same address as app/e2e/helpers/admin.ts.
  # HOST: this mode trusts a header for sign-in, so it must not be reachable from the network.
  env -u DEV_USER_EMAIL -u SMTP_PASS -u PUBLIC_UMAMI_URL -u PUBLIC_UMAMI_SITE_ID \
    ADMIN_EMAILS=admin@example.com NODE_ENV=test HOST=127.0.0.1 \
    nohup node build >"$LOG_FILE" 2>&1 </dev/null &
  pid=$!
  echo "$pid" >"$PID_FILE"
  cd ..

  page="$(mktemp)"
  trap 'rm -f "$page"' EXIT
  code=
  local deadline=$((SECONDS + 60))
  while [ "$SECONDS" -lt "$deadline" ]; do
    kill -0 "$pid" 2>/dev/null || fail_up "the app stopped while starting. Its output is above."
    code="$(get /health)"
    [ "$code" != 200 ] || break
    sleep 0.5
  done
  [ "$code" = 200 ] || fail_up "GET /health did not return 200 within 60 seconds (last answer: $code).
503 means the app cannot reach its database. Run: scripts/dev-setup.sh"

  signed_in="$(get /account -H 'X-Forwarded-User: check@example.com')"
  if [ "$signed_in" != 200 ] || ! grep -q 'check@example.com' "$page"; then
    fail_up "the X-Forwarded-User header did not sign in (GET /account answered $signed_in).
The browser tests depend on it. If the log above names a missing table or column, run: scripts/dev-setup.sh
Otherwise read app/src/lib/server/auth/resolve-user.ts: the header only works when NODE_ENV is not production."
  fi

  code="$(get /learn/a1-smoke-test)"
  [ "$code" = 200 ] || fail_up "GET /learn/a1-smoke-test answered $code. The draft test lesson is not in $LH_DB. Run: scripts/dev-setup.sh"

  echo "Test stack is up: $ORIGIN (process $pid, database $LH_DB, log $LOG_FILE)"
}

status() {
  local pid origin
  pid="$(running_pid)" || { echo "Test stack is not running."; exit 1; }
  # Its own address, which differs from $ORIGIN if it was started with another LH_PORT.
  origin="$(tr '\0' '\n' <"/proc/$pid/environ" | sed -n 's/^ORIGIN=//p')"
  echo "Test stack is running: $origin (process $pid, database $LH_DB, log $LOG_FILE)"
}

case "${1:-}" in
  up) up ;;
  down) down ;;
  status) status ;;
  *) die "usage: scripts/test-stack.sh up|down|status" ;;
esac
