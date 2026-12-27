#!/usr/bin/env bash
# Checks the port rules in dev-env.sh. verify.sh runs this first.
set -euo pipefail
cd "$(dirname "$0")"

# shellcheck disable=SC2016 # the inner shell expands them
port_with() { env -u LH_PORT -u LH_PORT_AUTO "$@" bash -c 'source ./dev-env.sh && echo "$LH_PORT $ORIGIN $SMOKE_BASE_URL"'; }
expect() { [ "$1" = "$2" ] || { echo "dev-env.test.sh: $3: expected '$2', got '$1'" >&2; exit 1; }; }

own="$(port_with)"
port="${own%% *}"
if [ "$port" -lt 3100 ] || [ "$port" -gt 3899 ]; then
  echo "dev-env.test.sh: port $port is outside 3100-3899" >&2
  exit 1
fi
expect "$own" "$port http://localhost:$port http://localhost:$port" "ORIGIN and SMOKE_BASE_URL follow the port"
expect "$(port_with LH_PORT=3950)" "3950 http://localhost:3950 http://localhost:3950" "an LH_PORT set by hand wins"
expect "$(port_with LH_PORT=3951 LH_PORT_AUTO=3951)" "$own" "a port derived for another worktree is not reused"
