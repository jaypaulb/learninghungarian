# HAL deploy runbook — nyolc (Learning Hungarian)

Deploys `ghcr.io/jaypaulb/learninghungarian` into HAL's deployrr stack
(`hal:~/docker/`, docs in `~/docker/docs/`). The app is Traefik-only (no host
port) and uses HAL's shared `postgresql` service.

## 0. Port discipline

HAL's host-port registry is the `*_PORT` vars in `hal:~/docker/.env`
(template: `env.template`). `nyolc` deliberately exposes **no host port** —
Traefik reaches it by container name on `t3_proxy`. If a host port is ever
needed, check the registry for a free port and register `NYOLC_PORT` there
first.

## 1. DNS — already in place

`nyolc.cc` is HAL's primary stack domain (`DOMAINNAME_1` in `hal:~/docker/.env`).
The apex A record and `*.nyolc.cc` wildcard already point at HAL (verified
2026-07-05: apex → 81.183.239.115), and Traefik's `dns-cloudflare` resolver
issues certificates automatically. **No Cloudflare work needed.** The site is
routed at the apex via `Host(`{{env "DOMAINNAME_1"}}`)`; no prior router
claimed the apex.

## 1.5 GHCR auth (already in place)

The package `ghcr.io/jaypaulb/learninghungarian` is **private** (GHCR default
on first CI push — kept deliberately). Pulls on HAL use the existing `ghcr.io`
login in the user's `~/.docker/config.json` (a PAT with `read:packages`; the
same one that pulls the private `baby-tracker`). Owner account = automatic
access to the new package; nothing to grant.

Caveats:
- The `dc*` aliases run `sudo docker compose` → root context, which has **no**
  ghcr login. If a pull 401s via an alias, run once:
  `sudo docker login ghcr.io -u jaypaulb` (same PAT).
- If pulls ever start failing with 401/denied, the PAT has expired —
  regenerate with `read:packages` and `docker login ghcr.io` again.

## 2. Database bootstrap (once)

```bash
openssl rand -hex 24        # -> NYOLC_PG_PASSWORD
```

Add to `hal:~/docker/.env`:

```
NYOLC_TAG=latest
NYOLC_PG_PASSWORD=<generated>
NYOLC_BASE_URL=https://magyarul.nyolc.cc
```

Then run `deploy/hal/bootstrap-db.sql` (substitute the real password first):

```bash
scp deploy/hal/bootstrap-db.sql hal:/tmp/
ssh hal 'DOCKER_HOST= docker exec -i postgresql psql -U "$POSTGRES_USER" -d postgres < /tmp/bootstrap-db.sql && rm /tmp/bootstrap-db.sql'
```

## 3. Stack files

```bash
scp deploy/hal/nyolc.yml hal:~/docker/compose/hal2020/nyolc.yml
scp deploy/hal/app-nyolc.yml hal:~/docker/appdata/traefik3/rules/hal2020/app-nyolc.yml
```

Add the include line to `hal:~/docker/docker-compose-hal2020.yml` ABOVE the
`# SERVICE-PLACEHOLDER-DO-NOT-DELETE` marker:

```yaml
  - compose/$HOSTNAME/nyolc.yml
```

Traefik watches the rules directory and reloads automatically.

## 4. Start

```bash
ssh hal 'cd ~/docker && DOCKER_HOST= docker compose -f docker-compose-hal2020.yml up -d nyolc'
```

Migrations run automatically on container start (entrypoint runs
`node scripts/migrate.js` before serving).

## 5. Verify

```bash
curl -f https://magyarul.nyolc.cc/health
# -> 200 {"status":"ok","db":"ok"}
```

## 6. Upgrade

GitHub Actions is disabled (cost not approved), so the image is built locally
and copied to HAL. From a clean checkout of `main`:

```bash
IMG=ghcr.io/jaypaulb/learninghungarian
docker build --label org.opencontainers.image.revision=$(git rev-parse HEAD) -t $IMG:latest app
ssh hal "DOCKER_HOST= docker tag $IMG:latest $IMG:previous"   # rollback point
docker save $IMG:latest | ssh hal 'DOCKER_HOST= docker load'
ssh hal 'cd ~/docker && DOCKER_HOST= docker compose -f docker-compose-hal2020.yml up -d --pull never nyolc'
```

Roll back by tagging `:previous` as `:latest` on HAL and running the last line again.

### Rolling back the FSRS release

Going back to an image from before FSRS (pull request 212) needs one more step. The
old review page shows every card but always grades the `text` one, so an `audio`
card would stay due for ever. With the app stopped, run this before starting the old image:

```bash
ssh hal 'DOCKER_HOST= docker stop nyolc'
ssh hal 'DOCKER_HOST= docker exec postgresql pg_dump -U nyolc nyolc' > nyolc-before-fsrs-rollback.sql
ssh hal 'DOCKER_HOST= docker exec -i postgresql psql -U nyolc -d nyolc -v ON_ERROR_STOP=1' <<'SQL'
BEGIN;
-- An audio card beside a text card of the same item: the text card carries on.
DELETE FROM user_srs_state a USING user_srs_state t
WHERE a.modality = 'audio' AND t.modality = 'text'
  AND (t.user_id, t.srs_item_id, t.skill, t.direction) = (a.user_id, a.srs_item_id, a.skill, a.direction);
-- An audio card on its own becomes the text card the old version would have made.
UPDATE user_srs_state SET modality = 'text' WHERE modality = 'audio';
-- The old version ignores these. Cleared, so that a later FSRS release converts every card afresh.
UPDATE user_srs_state
SET scheduler = 'sm2', stability = NULL, difficulty = NULL, fsrs_state = NULL, last_review_at = NULL
WHERE scheduler = 'fsrs';
COMMIT;
SQL
```

Leave the added columns, `review_log` and Drizzle's migration journal alone: the old
version ignores them, and the next release needs them. Running the SQL again does no harm.

What a learner loses: the separate schedule of a word they also practise as text, and
FSRS's estimate of how well they know each word. Every word keeps a card. Text cards,
recognition cards included, keep their due date, interval, repetitions and lapses, and
so does an audio card without a text sibling. Reviews done before the rollback stay in
`review_log`; the old version adds none.

## 6.5 Audio and image files

`nyolc-static` (nginx) serves `/audio/` and `/img/` of the site from a volume;
the app image still contains `static/`, so the site works without it. **Once it
is in place, copy the files before every release**, or new clips answer 404.

On the workstation, from `app/` (`audio:pull` needs `gh` with access to the
private assets repository):

```bash
npm run audio:pull
npm run assets:pull -- img
npm run audio:verify          # must pass: every clip present, with its checksum
npm run assets:verify -- img  # the same for the pictures
ssh hal 'mkdir -p ~/docker/appdata/nyolc-static/files/audio ~/docker/appdata/nyolc-static/files/img'
rsync -a --info=progress2 static/audio/ hal:docker/appdata/nyolc-static/files/audio/
[ ! -d static/img ] || rsync -a --info=progress2 static/img/ hal:docker/appdata/nyolc-static/files/img/
```

First time only, after the copy above:

```bash
scp deploy/hal/nyolc-static.nginx.conf hal:docker/appdata/nyolc-static/nginx.conf
scp deploy/hal/nyolc-static.yml hal:docker/compose/hal2020/nyolc-static.yml
# add "- compose/$HOSTNAME/nyolc-static.yml" to the include list, as in section 3
ssh hal 'cd ~/docker && DOCKER_HOST= docker compose -f docker-compose-hal2020.yml up -d nyolc-static'
scp deploy/hal/app-nyolc-static.yml hal:docker/appdata/traefik3/rules/hal2020/app-nyolc-static.yml
```

Before copying it, make the middlewares in `app-nyolc-static.yml` the same as
the live app router's, whatever they are at that time. Then verify (a byte range must answer 206):

```bash
curl -s -o /dev/null -w '%{http_code}\n' -r 0-99 https://magyarul.nyolc.cc/audio/f/<a clip id>.mp3
```

To go back, delete `app-nyolc-static.yml` from the rules directory: the app
serves the files again.

## Language service (when a feature needs it)

`deploy/hal/nyolc-nlp.yml` runs HuSpaCy and hunspell on the internal network only.
Build it here and copy it over, as for the app:

```bash
docker build -t nyolc-nlp:latest services/nlp
docker save nyolc-nlp:latest | ssh hal 'DOCKER_HOST= docker load'
scp deploy/hal/nyolc-nlp.yml hal:~/docker/compose/hal2020/nyolc-nlp.yml
```

Include `compose/$HOSTNAME/nyolc-nlp.yml` as in section 3, set
`NYOLC_NLP_BASE_URL=http://nyolc-nlp:8001` in `~/docker/.env`, copy the current
`nyolc.yml` across, and start both services.

## Speech service (`nyolc-tts`)

Needed only once a feature speaks AI replies. Built and shipped like the app:

```bash
docker build -t nyolc-tts:latest services/tts
docker save nyolc-tts:latest | ssh hal 'DOCKER_HOST= docker load'
scp deploy/hal/nyolc-tts.yml hal:~/docker/compose/hal2020/nyolc-tts.yml
```

Then follow the header of `deploy/hal/nyolc-tts.yml`, add
`- compose/$HOSTNAME/nyolc-tts.yml` to the include list, start `nyolc-tts`, and
recreate `nyolc` so it picks up `NYOLC_TTS_BASE_URL`. Roll back by unsetting that
variable: speaking then answers 503 and nothing else changes.

## 7. Backup

```bash
ssh hal 'DOCKER_HOST= docker exec postgresql pg_dump -U nyolc nyolc' > nyolc-$(date +%F).sql
```

HAL's existing postgres backup regime also covers the shared volume.

## 8. Restore drill

Run once and record the result here.

```bash
ssh hal 'DOCKER_HOST= docker exec postgresql psql -U "$POSTGRES_USER" -d postgres -c "CREATE DATABASE nyolc_restore OWNER nyolc"'
ssh hal 'DOCKER_HOST= docker exec -i postgresql psql -U nyolc -d nyolc_restore' < nyolc-<date>.sql
ssh hal 'DOCKER_HOST= docker exec postgresql psql -U nyolc -d nyolc_restore -c "\dt"'   # expect app_meta
ssh hal 'DOCKER_HOST= docker exec postgresql psql -U "$POSTGRES_USER" -d postgres -c "DROP DATABASE nyolc_restore"'
```

- [ ] Restore drill performed on: ____ (result: ____)

## 9. Visit counting (Umami)

Done by a release, once. The app counts nothing until both variables in step 5
are set.

1. Secrets. `openssl rand -hex 24` twice; add to `hal:~/docker/.env` as
   `UMAMI_PG_PASSWORD` and `UMAMI_APP_SECRET`.
2. Database: put the real password into a copy of
   `deploy/hal/bootstrap-umami-db.sql`, run it as in section 2, delete the copy.
3. Stack files, then add `- compose/$HOSTNAME/umami.yml` above the placeholder
   marker in `docker-compose-hal2020.yml`:

   ```bash
   scp deploy/hal/umami.yml hal:~/docker/compose/hal2020/umami.yml
   scp deploy/hal/app-umami.yml hal:~/docker/appdata/traefik3/rules/hal2020/app-umami.yml
   ssh hal 'cd ~/docker && DOCKER_HOST= docker compose -f docker-compose-hal2020.yml up -d umami'
   ```

4. Open `https://stats.<domain>` (behind the Google sign-in). Sign in as `admin`
   with Umami's documented first password and **change it at once**. Add the
   website `magyarul.<domain>` and copy its website ID.
5. In `hal:~/docker/.env` set, then install the new `nyolc.yml` (section 3) and
   recreate `nyolc` (section 4):

   ```
   NYOLC_UMAMI_URL=https://stats.<domain>
   NYOLC_UMAMI_SITE_ID=<website ID>
   ```

6. Verify, signed out of Google (a private window):
   `curl -f https://stats.<domain>/script.js` answers, `https://stats.<domain>/`
   asks for sign-in, and a visit to the site shows up in the dashboard.

To switch counting off, empty the two `NYOLC_UMAMI_*` values and recreate `nyolc`.
Back up with `pg_dump -U umami umami`, as in section 7.

## 10. Dictionary data

The dictionary is not loaded at container start (it is over two million rows). The release
that first ships it, or any release that changes the data or the importer, runs once after
the deploy:

```bash
ssh hal 'DOCKER_HOST= docker exec nyolc node scripts/dict/import-kaikki.mjs --url https://kaikki.org/dictionary/raw-wiktextract-data.jsonl.gz'
```

It streams about 3 GB, takes several minutes, needs about 0.5 GB of memory and prints its
counts at the end. It runs in one transaction, so a failure leaves the old data in place.
Running it again with unchanged data and importer does nothing (`--force` imports anyway).

**Re-import needed:** a database filled by the first importer version holds wrong verb tags (false
causatives among them). After deploying the corrected importer, run the command above again; its new
revision makes it import even from the same file. Word ids, rank and level are kept.

**After any import, restart the app.** The word look-up caches its results and reads the dictionary
again only when it starts:

```bash
ssh hal 'DOCKER_HOST= docker restart nyolc'
curl -f https://magyarul.nyolc.cc/health
```

To load the exact copy this release was built with instead (see
[word-engine](../word-engine/README.md)):

```bash
gh release download data-wiktionary-hu-2026-10-30 -R jaypaulb/learninghungarian-assets -D /tmp/dict
scp /tmp/dict/wiktionary-hu-2026-10-30.jsonl.gz hal:/tmp/
ssh hal 'DOCKER_HOST= docker cp /tmp/wiktionary-hu-2026-10-30.jsonl.gz nyolc:/tmp/ && DOCKER_HOST= docker exec nyolc node scripts/dict/import-kaikki.mjs --file /tmp/wiktionary-hu-2026-10-30.jsonl.gz'
```
