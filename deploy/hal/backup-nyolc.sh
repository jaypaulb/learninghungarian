#!/usr/bin/env bash
# Run nightly on the stack host. BACKUP_REMOTE is a dedicated rclone remote and path.
set -euo pipefail
umask 077
: "${BACKUP_REMOTE:?set BACKUP_REMOTE to the off-site rclone destination}"
[[ $BACKUP_REMOTE == ?*:* ]] || { echo 'Expected remote:path' >&2; exit 1; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
day=$(date -u +%F)
file="nyolc-$day.dump"
docker exec postgresql pg_dump -U nyolc -Fc -Z 6 nyolc >"$work/$file"
docker exec -i postgresql pg_restore --list <"$work/$file" >/dev/null

save() {
  local folder="${BACKUP_REMOTE%/}/$1" keep=$2 old
  # `copyto --immutable` replaces a single file all the same (rclone 1.60 and 1.75), so look first.
  rclone mkdir "$folder"
  rclone lsf --files-only --max-depth 1 "$folder" >"$work/list"
  if grep -Fxq "$file" "$work/list"; then echo "$1/$file exists already: not replaced" >&2; exit 1; fi
  rclone copyto "$work/$file" "$folder/$file"
  # A crypt remote need not expose checksums. Read the stored bytes back before pruning.
  rclone cat "$folder/$file" | cmp "$work/$file" -
  rclone lsf --files-only --max-depth 1 "$folder" >"$work/list"
  grep -Fxq "$file" "$work/list"
  grep -Ex 'nyolc-[0-9]{4}-[0-9]{2}-[0-9]{2}\.dump' "$work/list" | LC_ALL=C sort -r | tail -n "+$((keep + 1))" |
    while IFS= read -r old; do rclone deletefile "$folder/$old"; done
}

save daily 14
if [[ $(date -u -d "$day" +%u) == 7 ]]; then save weekly 8; fi
