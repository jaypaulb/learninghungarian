#!/usr/bin/env bash
# Run nightly on the stack host. BACKUP_REMOTE is a folder on an rclone crypt remote, such as vault:nyolc-site.
set -euo pipefail
umask 077
unset DOCKER_HOST # a login shell may set it for the stack's containers
stage=start day='' reason='' work='' unfinished=''
finish() {
  local status=$?
  [[ -z $unfinished ]] || rclone deletefile "$unfinished" 2>/dev/null || true
  [[ -z $work ]] || rm -rf "$work"
  ((status == 0)) || echo "backup-nyolc $day: failed at $stage: ${reason:-exit status $status}" >&2
}
trap finish EXIT
trap 'reason=stopped; exit 143' HUP INT TERM
fail() { reason=$1; exit 1; }

day=$(date -u +%F)
weekday=$(date -u -d "$day" +%u)
work=$(mktemp -d)
file="nyolc-$day.dump"

stage=lock
exec 9>"$(dirname "$0")/.backup-nyolc.lock"
flock -n 9 || fail 'another run is at work'

# The About page says that the storage company cannot read the copies.
stage=settings
remote=${BACKUP_REMOTE:-}
[[ $remote == ?*:?* ]] || fail 'set BACKUP_REMOTE to remote:folder'
name=${remote%%:*}
rclone listremotes --long >"$work/remotes"
awk -v name="$name:" '$1 == name && $2 == "crypt" { found = 1 } END { exit !found }' "$work/remotes" || fail "$name is not an rclone crypt remote"
plain=$(rclone config show "$name" | sed -n 's/^no_data_encryption *= *//p')
[[ -z $plain || $plain == false ]] || fail "$name does not encrypt (no_data_encryption)"
remote="$name,no_data_encryption=false:${remote#*:}" # wins over any RCLONE_… variable that says otherwise

list() { rclone lsf --files-only --max-depth 1 "${remote%/}/$1" >"$work/$1"; }
has() { grep -Fxq "$file" "$work/$1"; }

# Uploads under a name that does not count, reads it back, renames it, then removes the oldest copies.
publish() {
  local kind=$1 keep=$2 folder="${remote%/}/$1" old date
  stage="$kind upload"
  unfinished="$folder/uploading-$file"
  rclone copyto "$work/$file" "$unfinished"
  stage="$kind verify"
  # A crypt remote need not expose checksums.
  rclone cat "$unfinished" | cmp "$work/$file" - || fail 'the stored copy is not the same as the dump'
  # Renaming would replace a copy that has come in the meantime.
  stage="$kind list"
  list "$kind"
  if has "$kind"; then fail "$kind/$file exists already: not replaced"; fi
  stage="$kind rename"
  rclone moveto "$unfinished" "$folder/$file"
  unfinished=''
  stage="$kind list"
  list "$kind"
  has "$kind" || fail "$file is not in the list after the upload"

  stage="$kind pruning"
  # What a killed run left. This run holds the lock, so nobody is uploading.
  while IFS= read -r old; do
    if [[ $old == uploading-nyolc-*.dump ]]; then rclone deletefile "$folder/$old"; fi
  done <"$work/$kind"
  # A date in the future, or one that does not exist, is not one of our copies: neither counted nor removed.
  while IFS= read -r old; do
    [[ $old =~ ^nyolc-([0-9]{4}-[0-9]{2}-[0-9]{2})\.dump$ ]] || continue
    date=${BASH_REMATCH[1]}
    if [[ ! $date > $day && $(date -u -d "$date" +%F 2>/dev/null) == "$date" ]]; then echo "$old"; fi
  done <"$work/$kind" | LC_ALL=C sort -r | tail -n "+$((keep + 1))" >"$work/remove"
  while IFS= read -r old; do rclone deletefile "$folder/$old"; done <"$work/remove"
}

stage='daily list'
rclone mkdir "${remote%/}/daily"
list daily
if [[ $weekday == 7 ]]; then
  stage='weekly list'
  rclone mkdir "${remote%/}/weekly"
  list weekly
fi

stage=check
# Run again on a Sunday whose weekly copy failed, it makes that copy from a dump of its own.
if has daily && { [[ $weekday != 7 ]] || has weekly; }; then fail "daily/$file exists already: not replaced"; fi

stage=dump
docker exec postgresql pg_dump -U nyolc -Fc -Z 6 nyolc >"$work/$file"
docker exec -i postgresql pg_restore --list <"$work/$file" >/dev/null
has daily || publish daily 14
if [[ $weekday == 7 ]]; then has weekly || publish weekly 8; fi
