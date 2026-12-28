#!/usr/bin/env bash
# Runs on the host, in the stack's folder:  on "bash -s -- '$COMPOSE_FILE' umami" < deploy/hal/add-include.sh
# Adds the service's compose file to the include list, once, above the marker the stack's tools use.
# The path is written the way postgresql's is.
set -euo pipefail
file="${1:?usage: add-include.sh <main compose file> <service>}" service="${2:?no service}"
folder="$(sed -n 's|^  - \(.*\)/postgresql\.yml$|\1|p' "$file")"
[ -n "$folder" ] || { echo "add-include.sh: postgresql.yml is not in the include list of $file" >&2; exit 1; }
line="  - $folder/$service.yml"
if grep -qxF -- "$line" "$file"; then echo "Already included: $service"; exit; fi
marker='  # SERVICE-PLACEHOLDER-DO-NOT-DELETE'
[ "$(grep -cxF -- "$marker" "$file")" = 1 ] || { echo "add-include.sh: no marker in $file" >&2; exit 1; }
sed -i "s|^$marker\$|$line\n&|" "$file"
echo "Included: $line"
