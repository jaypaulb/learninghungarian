#!/usr/bin/env bash
# Runs on the host, in the stack's folder, through `backup` (deploy.env.example).
# Keeps what is running now, before an upgrade or a rollback, in a new folder nyolc-<stamp>: the site's
# compose file, the main one, .env, a database dump and the name of the image, which also gets the tag
# before-<stamp>. The dump leaves out the kept clips of spoken replies (up to 200 MB): they are bought again when
# asked for. Never writes into a folder that exists. Prints the stamp, and nothing else, on success.
set -euo pipefail
main="$1" services="$2" backups="$3" image="$4"
umask 077
stamp="$(date +%F-%H%M%S)"
folder="$backups/nyolc-$stamp"
mkdir -p "$backups"
mkdir "$folder" # fails if it is there already: another backup in the same second
if docker image inspect "$image:before-$stamp" >/dev/null 2>&1; then echo "backup.sh: $image:before-$stamp exists already" >&2; exit 1; fi
running="$(docker inspect nyolc --format '{{.Image}}')"
cp "$services/nyolc.yml" "$main" .env "$folder/"
docker exec postgresql pg_dump -U nyolc --exclude-table-data=speech_clips nyolc >"$folder/nyolc.sql.unfinished"
grep -q 'PostgreSQL database dump complete' "$folder/nyolc.sql.unfinished"
mv "$folder/nyolc.sql.unfinished" "$folder/nyolc.sql"
docker tag "$running" "$image:before-$stamp"
{
  echo "image: $running"
  docker image inspect "$running" --format 'revision: {{index .Config.Labels "org.opencontainers.image.revision"}}'
} >"$folder/image.txt"
chmod a-w "$folder"/* "$folder/.env" "$folder"
echo "Backup $stamp of this running site:" >&2
cat "$folder/image.txt" >&2
echo "$stamp"
