#!/usr/bin/env bash
# No database or network: the off-site storage is an rclone crypt remote over a local folder. 2025-01-19 is a Sunday.
set -euo pipefail
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp "${SCRIPT:-$(dirname "$0")/backup-nyolc.sh}" "$work/backup-nyolc.sh" # its lock file lies beside it
export work RCLONE_CONFIG="$work/rclone.conf" BACKUP_REMOTE=vault:site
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
  local kind
  # HIDE=<daily|weekly>: the first list of that folder lacks today's copy, as if it came a moment later.
  if [[ $1 == lsf && -n ${HIDE:-} && "$*" == *"/$HIDE" && ! -e $work/hidden ]]; then
    touch "$work/hidden"; command rclone "$@" | grep -v nyolc-2025-01-19; return
  fi
  # LIST=<daily|weekly>: the second list of that folder, the one before the rename, fails.
  if [[ $1 == lsf && -n ${LIST:-} && "$*" == *"/$LIST" ]]; then
    kind=$(cat "$work/lists" 2>/dev/null || true); echo "x$kind" >"$work/lists"; [[ $kind != x ]] || return 7
  fi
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
# Not `names | grep -q`: grep stops reading at once, and the broken pipe would count as an answer.
there() { grep -Fxq "$2" <<<"$(names "$1")"; }
absent() { ! grep -Fq "$2" <<<"$(names "$1")"; }
check() { local what=$1; shift; "$@" || { echo "FAILED: $what" >&2; exit 1; }; }
refused() { # [words in the message]: the run fails and says so in one line of its own, with the date
  if bash "$work/backup-nyolc.sh" 2>"$work/err"; then echo "FAILED: ended well, expected: ${1:-a refusal}" >&2; exit 1; fi
  check "one line with '${1:-}', got: $(cat "$work/err")" test "$(grep -c "^backup-nyolc 2025-01-[0-9]*: failed at .*${1:-}" "$work/err")" = 1
}

fresh
bash "$work/backup-nyolc.sh"
check '14 daily copies' test "$(count daily)" = 14
check '8 weekly copies' test "$(count weekly)" = 8
check 'the oldest daily copy' there daily nyolc-2025-01-04.dump
check 'the oldest weekly copy' there weekly nyolc-2025-01-10.dump
for kept in other nyolc-2099-01-01 nyolc-2024-02-30; do check "$kept is left alone" there daily "$kept.dump"; done
check 'what a killed run left is gone' absent daily uploading-
check 'the storage holds no readable name' test -z "$(find "$work/store" -name '*nyolc*')"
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

# The weekly copy failed on a Sunday: the next run makes it from a dump of its own.
fresh
FAIL='copyto weekly' refused 'weekly upload'
check 'the daily copy is there' is daily dump
check 'weekly copies are untouched' test "$(count weekly)" = 16
DUMP=dump2 bash "$work/backup-nyolc.sh"
check 'the weekly copy is a fresh dump' is weekly dump2
check 'the daily copy stays' is daily dump
check '8 weekly copies' test "$(count weekly)" = 8

# A weekly copy that is there already is not replaced.
fresh
echo other >"$work/other"; command rclone copyto "$work/other" vault:site/weekly/nyolc-2025-01-19.dump
bash "$work/backup-nyolc.sh"
check 'the weekly copy stays' is weekly other
check 'the daily copy was made' is daily dump
DUMP=dump2 refused 'daily/nyolc-2025-01-19.dump exists already'

# A copy that appears after the first list is not replaced by the rename, and a failed list is called one.
for kind in daily weekly; do
  fresh; rm -f "$work/hidden"
  command rclone copyto "$work/other" "vault:site/$kind/nyolc-2025-01-19.dump"
  HIDE=$kind refused "$kind list: $kind/nyolc-2025-01-19.dump exists already"
  check "the $kind copy that came first" is "$kind" other
  check "no rest in $kind" absent "$kind" uploading-nyolc-2025-01-19
done
fresh; rm -f "$work/lists"
LIST=daily refused 'daily list: exit status 7'
check 'daily copies after a failed list' test "$(count daily)" = 16

# No setting from outside switches the encryption off.
for name in RCLONE_CONFIG_VAULT_NO_DATA_ENCRYPTION RCLONE_CRYPT_NO_DATA_ENCRYPTION; do
  fresh
  DUMP='dump readable-words' env "$name=true" bash "$work/backup-nyolc.sh"
  check "$name: the stored bytes are not readable" test -z "$(grep -rl readable-words "$work/store")"
  check "$name: the copy can be read back" is daily 'dump readable-words'
done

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
