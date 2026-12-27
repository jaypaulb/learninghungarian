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

## 6.5 Speech service (`nyolc-tts`)

Needed only once a feature speaks AI replies. Built and shipped like the app:

```bash
IMG=ghcr.io/jaypaulb/learninghungarian-tts
docker build -t $IMG:latest services/tts
docker save $IMG:latest | ssh hal 'DOCKER_HOST= docker load'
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
