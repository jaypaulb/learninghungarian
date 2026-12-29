#!/usr/bin/env bash
# No database or network: the off-site storage is an rclone crypt remote over a local folder. 2025-01-19 is a Sunday.
set -euo pipefail
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp "${SCRIPT:-$(dirname "$0")/backup-nyolc.sh}" "$work/backup-nyolc.sh" # its lock file lies beside it
export RCLONE_CONFIG="$work/rclone.conf" BACKUP_REMOTE=vault:site
cat >"$RCLONE_CONFIG" <<CONF
[store]
type = alias
remote = $work/store
[vault]
type = crypt
remote = store:
password = $(rclone obscure test)
[open]
type = crypt
remote = store:
password = $(rclone obscure test)
no_data_encryption = true
CONF
date() { if [[ $* == '-u +%F' ]]; then echo "${TODAY:-2025-01-19}"; else command date "$@"; fi; }
docker() {
  case "$*" in
    'exec postgresql pg_dump -U nyolc -Fc -Z 6 nyolc') sleep "${SLOW:-0}"; echo "${DUMP:-dump}" ;;
    'exec -i postgresql pg_restore --list') grep -q dump ;;
    *) return 1 ;;
  esac
}
# FAIL="<rclone command> <daily|weekly>" breaks that step in that folder; a broken `cat` gives back other bytes.
rclone() {
  if [[ -n ${FAIL:-} && $1 == "${FAIL% *}" && "$*" == *"/${FAIL#* }/uploading-"* ]]; then
    [[ $1 == cat ]] && echo damaged && return
    return 1
  fi
  command rclone "$@"
}
export -f date docker rclone

fresh() { # more than both limits already there, and names that are not copies of ours
  rm -rf "$work/store" "$work/seed"; mkdir -p "$work"/seed/{daily,weekly}
  touch "$work"/seed/{daily,weekly}/nyolc-2025-01-{01..16}.dump "$work"/seed/daily/{other,nyolc-2099-01-01,nyolc-2024-02-30,uploading-nyolc-2025-01-02}.dump
  command rclone copy "$work/seed" vault:site
}
names() { command rclone lsf "vault:site/$1"; }
count() { names "$1" | grep -c '^nyolc-2025' || true; }
is() { [[ $(command rclone cat "vault:site/$1/nyolc-2025-01-19.dump") == "$2" ]]; }
absent() { ! names "$1" | grep -q "$2"; }
check() { local what=$1; shift; "$@" || { echo "FAILED: $what" >&2; exit 1; }; }
refused() { # [words in the message]: the run fails and says so in one line of its own, with the date
  if bash "$work/backup-nyolc.sh" 2>"$work/err"; then echo "FAILED: ended well, expected: ${1:-a refusal}" >&2; exit 1; fi
  check "one line with '${1:-}', got: $(cat "$work/err")" test "$(grep -c "^backup-nyolc 2025-01-[0-9]*: failed at .*${1:-}" "$work/err")" = 1
}

fresh
bash "$work/backup-nyolc.sh"
check '14 daily copies' test "$(count daily)" = 14
check '8 weekly copies' test "$(count weekly)" = 8
check 'the oldest daily copy' eval 'names daily | grep -qx nyolc-2025-01-04.dump'
check 'the oldest weekly copy' eval 'names weekly | grep -qx nyolc-2025-01-10.dump'
for kept in other nyolc-2099-01-01 nyolc-2024-02-30; do check "$kept is left alone" eval "names daily | grep -qx $kept.dump"; done
check 'what a killed run left is gone' absent daily uploading-
# shellcheck disable=SC2016 # eval expands it
check 'the storage holds no readable name' eval '! find "$work/store" -name "*nyolc*" | grep -q .'
check 'the weekly copy' is weekly dump

# A second dump on the same date is refused, and the first one stays as it is.
DUMP=dump2 refused 'daily/nyolc-2025-01-19.dump exists already'
check 'the first daily copy' is daily dump

# Nothing counted is touched by an upload that fails or that comes back damaged, and the run can be repeated.
for step in 'copyto upload' 'cat verify' 'moveto rename'; do
  fresh
  FAIL="${step% *} daily" refused "daily ${step#* }"
  check "daily copies after a failed ${step#* }" test "$(count daily)" = 16
  check "no rest of a failed ${step#* }" absent daily uploading-nyolc-2025-01-19
  bash "$work/backup-nyolc.sh"
  check "a run after a failed ${step#* }" is weekly dump
done

# The weekly copy failed on a Sunday: the next run fills it from the daily copy and makes no new dump.
fresh
FAIL='copyto weekly' refused 'weekly upload'
check 'the daily copy is there' is daily dump
check 'weekly copies are untouched' test "$(count weekly)" = 16
DUMP=dump2 bash "$work/backup-nyolc.sh"
check 'the weekly copy is the daily one' is weekly dump
check 'the daily copy stays' is daily dump
check '8 weekly copies' test "$(count weekly)" = 8

# A weekly copy that is there already is not replaced.
fresh
echo other >"$work/other"; command rclone copyto "$work/other" vault:site/weekly/nyolc-2025-01-19.dump
refused 'weekly/nyolc-2025-01-19.dump exists already'
check 'the weekly copy stays' is weekly other
check 'the daily copy was made' is daily dump

# On another day there is no weekly copy.
fresh
TODAY=2025-01-20 bash "$work/backup-nyolc.sh"
check 'weekly copies on a Monday' test "$(count weekly)" = 16

# Two at once: one makes the copy, the other says why it does not.
fresh
SLOW=2 bash "$work/backup-nyolc.sh" & first=$!
sleep 1
refused 'another run is at work'
wait "$first"
check 'the copy of the first run' is daily dump

# Only an encrypted remote will do.
fresh
for bad in "$work/plain" store:site ':local:/tmp/x' open:site vault:; do BACKUP_REMOTE=$bad refused; done
check 'nothing was written' test "$(count daily)" = 16
echo 'backup-nyolc: all checks passed'
