#!/bin/sh
set -e
echo "Applying database migrations..."
node scripts/migrate.js
echo "Importing content..."
KEEP_REFUSED_CONTENT=1 node scripts/import-content.js
echo "Starting server..."
exec node build
