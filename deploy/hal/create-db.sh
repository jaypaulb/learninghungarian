#!/usr/bin/env bash
# Runs on the host, in the stack's folder:  on 'bash -s -- umami' < deploy/hal/create-db.sh
# Creates a role and a database of that name in the shared postgresql, and secrets/<name>.env with the
# DATABASE_URL (and for umami its APP_SECRET). Prints no secret, and refuses to run twice.
set -euo pipefail
name="${1:?usage: create-db.sh nyolc|umami}"
case "$name" in nyolc | umami) ;; *) echo "create-db.sh: unknown name $name" >&2; exit 1 ;; esac
file="secrets/$name.env"
for f in "$file" "$file.unfinished"; do
  [ ! -e "$f" ] || { echo "create-db.sh: $f exists already, nothing done" >&2; exit 1; }
done
umask 077
password="$(openssl rand -hex 24)"
# Written before the role is made: a password that only the database knows could not be recovered.
echo "DATABASE_URL=postgresql://$name:$password@postgresql:5432/$name" >"$file.unfinished"
[ "$name" != umami ] || echo "APP_SECRET=$(openssl rand -hex 32)" >>"$file.unfinished"
docker exec -i postgresql sh -c 'psql -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres' <<SQL
CREATE ROLE $name LOGIN PASSWORD '$password';
CREATE DATABASE $name OWNER $name;
SQL
mv "$file.unfinished" "$file"
echo "Created: role and database $name, $file"
