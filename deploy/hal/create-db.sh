#!/usr/bin/env bash
# Runs on the host, in the stack's folder:  on 'bash -s -- umami' < deploy/hal/create-db.sh
# Creates a role and a database of that name in the shared postgresql, and secrets/<name>.env with the
# DATABASE_URL (and for umami its APP_SECRET). Prints no secret, and refuses to run twice.
set -euo pipefail
name="${1:?usage: create-db.sh nyolc|umami}"
case "$name" in nyolc | umami) ;; *) echo "create-db.sh: unknown name $name" >&2; exit 1 ;; esac
file="secrets/$name.env"
[ ! -e "$file" ] || { echo "create-db.sh: $file exists already, nothing done" >&2; exit 1; }
umask 077
password="$(openssl rand -hex 24)"
docker exec -i postgresql sh -c 'psql -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres' <<SQL
CREATE ROLE $name LOGIN PASSWORD '$password';
CREATE DATABASE $name OWNER $name;
SQL
echo "DATABASE_URL=postgresql://$name:$password@postgresql:5432/$name" >"$file"
[ "$name" != umami ] || echo "APP_SECRET=$(openssl rand -hex 32)" >>"$file"
echo "Created: role and database $name, $file"
