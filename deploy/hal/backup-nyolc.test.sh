#!/usr/bin/env bash
# No database or network. A Sunday dump, with more than both retention limits already present.
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export RCLONE_CONFIG=/dev/null BACKUP_REMOTE=":local:$work"
mkdir "$work"/{daily,weekly}
touch "$work"/{daily,weekly}/nyolc-2025-01-{01..16}.dump "$work/daily/other.dump"
date() { if [[ $* == '-u +%F' ]]; then echo 2025-01-19; else command date "$@"; fi; }
docker() {
  case "$*" in
    'exec postgresql pg_dump -U nyolc -Fc -Z 6 nyolc') echo "${DUMP:-dump}" ;;
    'exec -i postgresql pg_restore --list') grep -q dump ;;
    *) return 1 ;;
  esac
}
export -f date docker
bash backup-nyolc.sh
[[ $(find "$work/daily" -name 'nyolc-*.dump' | wc -l) == 14 && -f $work/daily/other.dump ]]
[[ $(find "$work/weekly" -name '*.dump' | wc -l) == 8 ]]
[[ -f $work/daily/nyolc-2025-01-04.dump && -f $work/weekly/nyolc-2025-01-10.dump ]]
grep -qx dump "$work/weekly/nyolc-2025-01-19.dump"
# A second dump on the same date is refused, and the first one stays as it is.
if DUMP=dump2 bash backup-nyolc.sh 2>"$work/refused"; then echo 'a second dump replaced the first' >&2; exit 1; fi
grep -q 'nyolc-2025-01-19.dump exists already' "$work/refused"
grep -qx dump "$work/daily/nyolc-2025-01-19.dump"
