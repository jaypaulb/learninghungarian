#!/usr/bin/env bash
# Prepares this worktree for development and tests. Safe to run repeatedly, and
# safe when several worktrees run it at the same moment.
#   scripts/dev-setup.sh             tools, Postgres, database, packages, content, dictionary sample, browsers
#   scripts/dev-setup.sh --reset-db  the same, but drops this worktree's database first
#   scripts/dev-setup.sh --with-nlp  also builds and starts the language service (port: LH_PORT + 5000)
#   scripts/dev-setup.sh --with-pron also builds and starts the pronunciation service (port: LH_PORT + 6000)
#   scripts/dev-setup.sh --with-dictionary  imports the full dictionary (44 MB, from the private assets repository)
#   scripts/dev-setup.sh --raw-dictionary   the same from the raw 3 GB extract, for a newer source
set -euo pipefail

cd "$(dirname "$0")/.."
# shellcheck source=scripts/dev-env.sh
source scripts/dev-env.sh

die() { printf '\ndev-setup.sh: %s\n' "$*" >&2; exit 1; }
step() { printf '\n==> %s\n' "$*"; }

reset=0
dictionary=sample
with_nlp=0
with_pron=0
for option in "$@"; do
  case "$option" in
    --reset-db) reset=1 ;;
    --with-dictionary) dictionary=full ;;
    --raw-dictionary) dictionary=raw ;;
    --with-nlp) with_nlp=1 ;;
    --with-pron) with_pron=1 ;;
    *) die "unknown option '$option'. Usage: scripts/dev-setup.sh [--reset-db] [--with-dictionary] [--raw-dictionary] [--with-nlp] [--with-pron]" ;;
  esac
done

# ---- tools ----
step "Checking tools"
missing=0
need() { # need <command> <install command>
  command -v "$1" >/dev/null && return
  printf 'MISSING  %-11s install it with: %s\n' "$1" "$2" >&2
  missing=1
}
need git        "sudo apt-get install -y git"
need gh         "sudo apt-get install -y gh"
need docker     "sudo apt-get install -y docker.io && sudo usermod -aG docker \$USER   (then sign in again)"
need node       "nvm install 24"
need npm        "nvm install 24"
need python3    "sudo apt-get install -y python3"
need ffmpeg     "sudo apt-get install -y ffmpeg"
need shellcheck "sudo apt-get install -y shellcheck"
need curl       "sudo apt-get install -y curl"
need ss         "sudo apt-get install -y iproute2"
need flock      "sudo apt-get install -y util-linux"
# fonts.spec.ts measures the fonts that show until Inter has loaded, and those come from the machine.
if [ -z "$(fc-list :family=Arial 2>/dev/null; fc-list :family=Roboto 2>/dev/null)" ]; then
  printf 'MISSING  %-11s install it with: %s\n' "Roboto font" "sudo apt-get install -y fontconfig fonts-roboto   (or install Arial)" >&2
  missing=1
fi
if [ "$missing" = 1 ]; then
  die "install what is listed above, then run this again.
If sudo answers \"no new privileges\", put this in front of the command instead of sudo:
  systemd-run --user --pipe --wait --quiet --collect sudo -n"
fi

case "$(node -p 'process.versions.node.split(".")[0]')" in
  24) ;;
  *) die "Node $(node -v) is not supported. Install Node 24: nvm install 24 && nvm use 24" ;;
esac
gh auth token >/dev/null 2>&1 || die "gh is not signed in. Run: gh auth login"
docker info >/dev/null 2>&1 || die "Docker is not running, or you may not use it. Run: docker info
If it is stopped: sudo systemctl start docker
If permission is denied: sudo usermod -aG docker \$USER   (then sign in again)"

# ---- database ----
step "Postgres container pg-dev and database $LH_DB"
[ "$reset" = 0 ] || scripts/test-stack.sh down

pg_exists() { docker container inspect pg-dev >/dev/null 2>&1; }
pg_psql() { docker exec pg-dev psql -v ON_ERROR_STOP=1 -qtA -U hungarian -d hungarian -c "$1"; }
db_exists() { [ "$(pg_psql "SELECT 1 FROM pg_database WHERE datname = '$LH_DB'")" = 1 ]; }

# One setup at a time from here to the unlock, so two agents cannot both create the container.
exec 9>"${TMPDIR:-/tmp}/lh-pg-dev-$(id -u).lock"
flock 9

if ! pg_exists; then
  holder="$(ss -ltnH 'sport = :5433')"
  # Something outside this lock may have created it a moment ago.
  if [ -n "$holder" ] && ! pg_exists; then
    die "port 5433 is in use, but not by the shared pg-dev container:
$holder
See what it is with: docker ps --filter publish=5433   or: sudo ss -ltnp 'sport = :5433'
Stop it, then run this again."
  fi
  # Loopback only, because the password is public. Extra connections, because every worktree shares it.
  docker run -d --name pg-dev -e POSTGRES_USER=hungarian -e POSTGRES_PASSWORD=hungarian \
    -e POSTGRES_DB=hungarian -p 127.0.0.1:5433:5432 postgres:16 -c max_connections=400 \
    -c max_wal_size=8GB -c checkpoint_timeout=30min -c synchronous_commit=off \
    -c max_parallel_workers_per_gather=0 -c max_parallel_maintenance_workers=0 >/dev/null ||
    pg_exists || die "could not create pg-dev. Docker's message is above."
fi
if [ "$(docker container inspect -f '{{.State.Running}}' pg-dev)" != true ]; then
  docker start pg-dev >/dev/null || die "pg-dev exists but will not start. Docker's message is above.
If it says port 5433 is already allocated, find the holder with: docker ps --filter publish=5433"
fi
docker port pg-dev 5432 2>/dev/null | grep -q ':5433$' ||
  die "a container called pg-dev is running but does not publish port 5433. It is not the shared one.
Look at it with: docker container inspect pg-dev
Rename it with: docker rename pg-dev pg-dev-other   then run this again."

# -h 127.0.0.1: while the image initialises, a temporary server answers on the socket only.
ready=0
for _ in $(seq 60); do
  if docker exec pg-dev pg_isready -q -h 127.0.0.1 -U hungarian -d hungarian; then ready=1; break; fi
  sleep 1
done
[ "$ready" = 1 ] || die "pg-dev did not accept connections within 60 seconds. Look at: docker logs --tail 50 pg-dev"

# Concurrent dictionary imports need room between checkpoints. This test data is rebuildable.
# Parallel dictionary queries can exhaust Docker's default 64 MB of shared memory.
settings="$(pg_psql "SELECT current_setting('max_wal_size'), current_setting('checkpoint_timeout'), current_setting('synchronous_commit'),
  current_setting('max_parallel_workers_per_gather'), current_setting('max_parallel_maintenance_workers')")"
if [ "$settings" != '8GB|30min|off|0|0' ]; then
  pg_psql "ALTER SYSTEM SET max_wal_size = '8GB'"
  pg_psql "ALTER SYSTEM SET checkpoint_timeout = '30min'"
  pg_psql "ALTER SYSTEM SET synchronous_commit = off"
  pg_psql "ALTER SYSTEM SET max_parallel_workers_per_gather = 0"
  pg_psql "ALTER SYSTEM SET max_parallel_maintenance_workers = 0"
  [ "$(pg_psql 'SELECT pg_reload_conf()')" = t ] || die "could not reload pg-dev settings"
fi

if [ "$reset" = 1 ]; then
  echo "Dropping $LH_DB"
  pg_psql "DROP DATABASE IF EXISTS $LH_DB WITH (FORCE)"
fi
if ! db_exists; then
  pg_psql "CREATE DATABASE $LH_DB" || db_exists || die "could not create $LH_DB. The error is above."
fi
flock -u 9
exec 9>&-

# ---- language service ----
if [ "$with_nlp" = 1 ]; then
  step "Language service (the first build downloads about 700 MB)"
  LH_NLP_PORT="${LH_NLP_PORT:-$((LH_PORT + 5000))}" docker compose -p "lh-nlp-$LH_SLUG" \
    -f docker-compose.yml -f docker-compose.nlp-local.yml up -d --build --wait nlp ||
    die "the language service did not start. Look at: docker logs lh-nlp-$LH_SLUG-nlp-1
If the port is taken, choose another: LH_NLP_PORT=8950 scripts/dev-setup.sh --with-nlp"
  # shellcheck source=scripts/dev-env.sh
  source scripts/dev-env.sh
fi

# ---- pronunciation service ----
if [ "$with_pron" = 1 ]; then
  step "Pronunciation service (the first build downloads about 3 GB)"
  LH_PRON_PORT="${LH_PRON_PORT:-$((LH_PORT + 6000))}" docker compose -p "lh-nlp-$LH_SLUG" \
    -f docker-compose.yml -f docker-compose.nlp-local.yml up -d --build --wait pron ||
    die "the pronunciation service did not start. Look at: docker logs lh-nlp-$LH_SLUG-pron-1
If the port is taken, choose another: LH_PRON_PORT=9950 scripts/dev-setup.sh --with-pron"
  # shellcheck source=scripts/dev-env.sh
  source scripts/dev-env.sh
fi

# ---- app ----
cd app
step "npm ci"
npm ci
step "Database migrations"
npm run db:migrate || die "the migrations failed.
If you regenerated a migration, the old one may already be applied here. Run: scripts/dev-setup.sh --reset-db"
step "Dictionary ($dictionary)"
cache="$HOME/.cache/magyarul"
if [ "$dictionary" = full ]; then
  release=data-wiktionary-hu-2026-10-30
  full="$cache/wiktionary-hu-2026-10-30.jsonl.gz"
  if [ ! -f "$full" ]; then
    mkdir -p "$cache"
    # Into its own folder first, so that no run ever reads a half-written file.
    part="$(mktemp -d "$cache/download.XXXXXX")"
    echo "Fetching the Hungarian extract (44 MB)"
    gh release download "$release" -R jaypaulb/learninghungarian-assets -p '*.jsonl.gz' -D "$part" ||
      die "the download failed. It needs gh with access to the private assets repository."
    mv "$part"/*.jsonl.gz "$full"
    rmdir "$part"
  fi
  npm run dict:import -- --file "$full"
elif [ "$dictionary" = raw ]; then
  full="$cache/raw-wiktextract-data.jsonl.gz"
  mkdir -p "$cache"
  if [ ! -f "$full" ]; then
    curl -fL --retry 3 -C - --progress-bar -o "$full.part" https://kaikki.org/dictionary/raw-wiktextract-data.jsonl.gz ||
      die "the download failed. Run this again to resume it."
    mv "$full.part" "$full"
  fi
  npm run dict:import -- --file "$full"
else
  npm run dict:import -- --file scripts/dict/sample-hu.jsonl --unless-full
fi
step "Example sentences (sample)"
npm run dict:sentences:import -- --file scripts/dict/sample-sentences.jsonl --unless-full
# After the dictionary, which the importer checks the drills against.
step "Content"
npm run content:import || die "the content import failed.
If it says the content changed but the version did not, bump 'version:' in that file.
If you were only trying things out in this worktree, run: scripts/dev-setup.sh --reset-db"
step "Playwright browsers"
npx playwright install chromium firefox
cd ..

cat <<MSG

Setup finished.
  Database: $LH_DB (container pg-dev, port 5433)
  Port:     $LH_PORT ($ORIGIN)
  Language: ${NLP_BASE_URL:-mock (start the service with --with-nlp)}
  Sounds:   $PRON_BASE_URL (start the service with --with-pron)
Next: scripts/verify.sh
MSG
