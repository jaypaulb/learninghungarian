# shellcheck shell=bash
# Per-worktree development environment. Source it, do not run it:
#   source scripts/dev-env.sh
#
# The database name and the port both come from the worktree's path, so agents
# working in different worktrees never share either. To choose another port, set
# LH_PORT first:
#   LH_PORT=3950 scripts/verify.sh

LH_ROOT="$(git -C "$(dirname "${BASH_SOURCE[0]:-$0}")" rev-parse --show-toplevel)" || return 1
LH_SLUG="$(printf '%s' "$LH_ROOT" | sha1sum | cut -c1-8)"

# An LH_PORT that this file itself exported earlier (perhaps for another
# worktree, in the same shell) is not an override. Anything else is.
if [ -z "${LH_PORT:-}" ] || [ "$LH_PORT" = "${LH_PORT_AUTO:-}" ]; then
  LH_PORT=$((3100 + 16#$(printf '%s' "$LH_SLUG" | cut -c1-3) % 800))
  LH_PORT_AUTO=$LH_PORT
fi

export LH_ROOT LH_SLUG LH_PORT LH_PORT_AUTO
export LH_DB="lh_$LH_SLUG"
export DATABASE_URL="postgres://hungarian:hungarian@localhost:5433/$LH_DB"
export PORT="$LH_PORT"
# ORIGIN must equal the address the browser uses, or form posts fail the app's origin check.
export ORIGIN="http://localhost:$LH_PORT"
export SMOKE_BASE_URL="$ORIGIN"
# The language service, if `dev-setup.sh --with-nlp` has it running for this worktree.
# Without the variable the app uses its mock.
LH_NLP_ADDR="$(docker port "lh-nlp-$LH_SLUG-nlp-1" 8001 2>/dev/null | head -n 1)" || LH_NLP_ADDR=
if [ -n "$LH_NLP_ADDR" ]; then export NLP_BASE_URL="http://$LH_NLP_ADDR"; else unset NLP_BASE_URL; fi
# Hints on single sounds: `mock`, or the service, if `dev-setup.sh --with-pron` has it running. Unset is off, as in production.
LH_PRON_ADDR="$(docker port "lh-nlp-$LH_SLUG-pron-1" 8002 2>/dev/null | head -n 1)" || LH_PRON_ADDR=
export PRON_BASE_URL="${LH_PRON_ADDR:+http://$LH_PRON_ADDR}"
export PRON_BASE_URL="${PRON_BASE_URL:-mock}"
# Signs `npm run dev` in. test-stack.sh removes it, because the tests need visitors.
export DEV_USER_EMAIL=dev@example.com
export AI_PROVIDER=mock STT_PROVIDER=mock AUTH_RATE_LIMIT=off IMPORT_DRAFTS=1
# The whole site's AI requests in a day. Test runs share a database and add up, so there is no limit here.
export AI_GLOBAL_DAILY_LIMIT=1000000000
# The areas that are switched on in the menu, comma-separated (app/src/lib/features.ts). A package
# that builds one adds its name after the dash: "${PUBLIC_FEATURES-read,practice}".
export PUBLIC_FEATURES="${PUBLIC_FEATURES-read,exams,practice,speak,write,grammar,dictionary,offline,classes,languages}"
# An inherited NODE_ENV=production would make `npm ci` skip the dev dependencies.
unset NODE_ENV
