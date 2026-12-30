# Production deploy runbook

How the site gets to production, how to check it and how to go back. The repository is public, so host
names, paths and addresses are not in here: they are in a private settings file (section 1).

Rehearsed from start to finish on 2026-12-28, on a stand-in for the production stack (its own Docker, Traefik
in the live version, a shared Postgres): sections 2 to 7, 6.5 and 9, both ways back, and the restore drill. Not
rehearsed: real certificates, the stack's sign-in, and sections 10, "Language service" and "Spoken replies".

## 0. How production is arranged

- One Docker Compose stack for many services. A main compose file includes one file per service.
- **Traefik gets its routes from labels** in each service's compose file. Rule files hold only what
  services share, such as middlewares.
- **Passwords are in `secrets/<service>.env`**, which only that service loads (`env_file`). The stack's
  `.env` holds plain settings. A name under `environment:` wins over `env_file`, even when it is empty, so a
  secret must never be named in both.
- The site has no host port and no volume. Its database is in the stack's shared `postgresql` container,
  whose superuser is not called `postgres`: only the container knows the name (`$POSTGRES_USER`).
- The stack sets `DOCKER_HOST` for its containers, so every `docker` command needs it unset. The `on`
  command below does that.
- The files in `deploy/hal/` are templates that can be copied as they are. What differs per host comes from
  the stack's `.env`.
- Other services run from files outside the include list. Always name the service, and never use a bare
  `up` or `--remove-orphans`.

## 1. Settings (once per workstation)

```bash
install -m 600 deploy/hal/deploy.env.example ~/.config/magyarul-deploy.env
```

Fill it in. Every block below starts from the root of a checkout, in a bash shell that has run:

```bash
source ~/.config/magyarul-deploy.env
```

It defines `on` (run on the host), `compose` (the stack's Docker Compose), `put` (copy a file into the
stack), `admin_sql`, `backup` and `running` (which image the site runs). Stop at the first command that
fails.

## 2. Database bootstrap (first installation only)

Creates the role, the database and `secrets/nyolc.env`. It refuses to run if that file exists.

```bash
on 'bash -s -- nyolc' < deploy/hal/create-db.sh
```

If it was interrupted, `secrets/nyolc.env.unfinished` is left, with the generated password, and every new run
is refused because of it. See how far it came (for `umami` in section 9, use that name in these commands):

```bash
admin_sql <<<"SELECT 'role' FROM pg_roles WHERE rolname = 'nyolc' UNION ALL SELECT 'database' FROM pg_database WHERE datname = 'nyolc';"
```

- **Neither is listed:** `on 'rm secrets/nyolc.env.unfinished'`, and run the script again.
- **Only the role:** create the database with `admin_sql <<<'CREATE DATABASE nyolc OWNER nyolc;'`, then do as below.
- **Both:** the file is complete. This tries its password, and gives the file its proper name if it works:

  ```bash
  on 'docker exec --env-file secrets/nyolc.env.unfinished postgresql sh -c '\''psql -qAtc "SELECT 1" "$DATABASE_URL"'\'' && mv secrets/nyolc.env.unfinished secrets/nyolc.env'
  ```

  If the password is refused, the role was there before the script ran. Leave the role and the database alone,
  and find out what uses them.

Add the optional secrets named at the top of `deploy/hal/nyolc.yml` to `secrets/nyolc.env` by hand, and
`NYOLC_BASE_URL` (the public address) to the stack's `.env`. The address needs a DNS record that points to
the host; Traefik gets the certificate by itself.

## 3. Stack files (first installation only)

The middleware in `deploy/hal/middlewares-nyolc.yml` must be in one of the stack's Traefik rule files. Then:

```bash
on "test ! -e '$SERVICES/nyolc.yml' || { echo 'The site is there already: go to section 6' >&2; exit 1; }" &&
  put deploy/hal/nyolc.yml "$SERVICES/nyolc.yml" &&
  on "bash -s -- '$COMPOSE_FILE' nyolc" < deploy/hal/add-include.sh
```

## 4. Start (first installation only)

Do section 6 without step 2. Migrations and the lesson import run every time the container starts.

## 5. Verify

After every deploy and every rollback:

```bash
curl -fsS "$SITE/health"; echo                                   # {"status":"ok","db":"ok"}
on 'docker logs --tail 20 nyolc'                                 # "Migrations applied.", "Content import OK", "Listening on"
```

After every release, look for refused content: `on 'docker logs nyolc 2>&1 | grep -E "was NOT imported|REFUSED"'` must print nothing. A line `WARN /grammar/<id> was NOT imported` or `WARN /read/<id> was NOT imported` means the site started, but that grammar page ([why](../content-authoring.md#what-a-refusal-means)) or story ([why](../story-authoring.md#what-the-level-check-proves)) was not updated.

Then prove which image is running. This compares the container's image with the tag, not only names, and
fails if they differ. After a deploy:

```bash
running next                 # prints the revision, which must be that of your checkout, and "it is next"
```

After a rollback:

```bash
running "before-$STAMP"      # prints the older revision, and "it is before-…"
```

After a deploy, also in a browser. This signs up a throwaway account, answers an exercise, grades a review,
signs out and in again, and deletes the account. If it says that the account may still exist, delete it by hand:

```bash
(cd app && node ../scripts/live-check.mjs "$SITE" /tmp/live-check)
(cd app && PUBLIC_IP="$PUBLIC_IP" node ../scripts/live-check.mjs "$SITE" /tmp/live-check-public)   # the way in from outside
```

Each ends with "All live checks passed". Not after a rollback: an older version may lack some of these pages.

## 6. Upgrade

GitHub Actions is disabled (cost not approved), so the image is built here and copied over.

1. From a clean checkout of `main`, with everything passing:

   ```bash
   test -z "$(git status --porcelain)" && scripts/verify.sh
   (cd app && npm run audio:pull && npm run assets:pull -- img)
   (cd app && npm run audio:verify && npm run assets:verify -- img)
   ```

2. Keep what is running now: the image, the compose files and a database dump, all under one `STAMP`.

   ```bash
   STAMP=$(backup) && echo "STAMP=$STAMP"
   ```

   Write the stamp down with the revision it prints: going back needs it. Every call makes a new backup in a
   folder of its own and never touches an older one, so it is safe to repeat. **A backup made after the switch
   holds the new version.** To go back, use the one from before it. This lists them all:

   ```bash
   on "cd '$BACKUPS' && grep -H revision nyolc-*/image.txt"
   ```

3. Build the image and copy it over. Nothing changes for visitors yet.

   ```bash
   docker build --label org.opencontainers.image.revision="$(git rev-parse HEAD)" -t "$IMG:next" app
   docker save "$IMG:next" | on 'docker load'
   ```

4. Compare the compose file with the template. If the host has something the template lacks, find out why
   before you replace it.

   ```bash
   on "cat '$SERVICES/nyolc.yml'" | diff - deploy/hal/nyolc.yml || true
   put deploy/hal/nyolc.yml "$SERVICES/nyolc.yml"
   ```

5. Check the resolved configuration before the switch. It prints names, never values. If a line says
   `FAILED`, put the old compose file back and stop: the running site has not changed. That is
   `on "cp '$BACKUPS/nyolc-$STAMP/nyolc.yml' '$SERVICES/nyolc.yml'"`.

   ```bash
   compose config --format json nyolc | node deploy/hal/check-config.mjs "$SITE"
   ```

   Before switching, sync the verified media in section 6.5. For the first release with
   checksum URLs, follow [Install the operations files](#install-the-operations-files) as well.

6. Switch. The site is away for the few seconds the container takes to start.

   ```bash
   on "docker tag $IMG:next $IMG:latest"
   compose up -d --pull never nyolc
   ```

7. Verify (section 5). If anything fails, go back.

**When the release raises the dictionary importer's revision** (`IMPORTER` in
`app/scripts/dict/import-kaikki.mjs`; 10 for issue #361): after the switch, import the dictionary (section 10,
the pinned copy), then the sentence corpus (section 11), and only then restart the app.
Until the import finishes, lookups still use the previous tables.

**The release that brings the hints on sounds** (issue 189) needs two things on the host that an image alone does not bring:

- the new `nyolc.yml`, put in place in step 4 before the switch: it converts recordings in memory
  ([why](#where-recordings-are-converted)). Step 5 says `FAILED` while the old file is there;
- the [pronunciation service](#pronunciation-service-off-until-the-owner-decides), installed, started and healthy before
  `NYOLC_PRON_BASE_URL` names it. Without that setting the release runs with the hints off, and needs only the new file.

### Areas that wait for the owner

An image can hold more than the site shows. These stay out of `NYOLC_PUBLIC_FEATURES` until the owner decides. Off, their pages answer 404 and
no other page mentions them. Their tables come with the image all the same.

| Name | What it switches on | Before it goes on |
|---|---|---|
| `offline-reviews` | Saving the cards due now, and grading them without a connection | `offline` must be on too |
| `classes` | A teacher's classes, for ages 16 and up | The owner's decision |
| `podcast` | The story podcast and its feeds | `read` must be on; the audio is built and mounted first ([how](../story-authoring.md#story-podcast-draft-off-by-default)); a listening check |

The hints on sounds have [a setting of their own](#pronunciation-service-off-until-the-owner-decides), and so do [spoken replies](#spoken-replies).

### Going back

Migrations only add, so an older image can usually run on the newer database and nobody loses an answer.

**After a release that added grammar pages** (releases 3 and 4 did) one more step is needed, below, between
stopping the site and starting the old image.

Set `STAMP` to
the one from step 2, from before the switch, and look at what it holds:

```bash
on "cat '$BACKUPS/nyolc-$STAMP/image.txt' && docker image inspect '$IMG:before-$STAMP' --format 'tag:   {{.Id}}'"
```

The revision must be the version you want back, and the two ids the same. Then stop the site. (Back to an image
from before FSRS, use the next section for this step.)

```bash
on 'docker stop nyolc'
```

If the newer version added grammar pages, set the ones the old image does not have to draft. **The guard this
gets past is on purpose, do not remove it:** the content import refuses to start while the database holds a
published grammar page it has no file for, so that an address once published never vanishes by mistake.
Without this step the old site stays down. The old import then removes those rows and the next release brings
them back; no learner data hangs on them, and everything learners did stays.

```bash
ids=$(on "docker run --rm --entrypoint ls '$IMG:before-$STAMP' content/grammar" | sed -n 's/\.yaml$//p' | sed "s/.*/'&'/" | paste -sd,)
[ -n "$ids" ] && admin_sql <<SQL
\c nyolc
UPDATE grammar_topics SET status = 'draft' WHERE id NOT IN ($ids);
SQL
```

While the old version runs, what only the newer one has (its pages, new stories and drills) answers "not found".

Put back the audio and pictures the old image expects, before it starts. On the workstation, in a checkout of the old
revision (printed above), run the first five commands of section 6.5: a recording that was made again since gets its old
bytes back, and nothing is removed.

Put the old image and compose file back, and start:

```bash
on "docker tag '$IMG:before-$STAMP' '$IMG:latest' && cp '$BACKUPS/nyolc-$STAMP/nyolc.yml' '$SERVICES/nyolc.yml'" &&
  compose up -d --pull never nyolc
```

Then verify (section 5): the health check, the log, and `running "before-$STAMP"`. Compose starts the image the
compose file names. The template always names `:latest`, which is what this moves. An older compose file may
take the tag from `NYOLC_TAG` in the stack's `.env`: that must be `latest` or absent, and `running` fails if
another image came up.

Features of the newer version stop, and their data stays for the next release: passkeys, for example, cannot be
used until then, while passwords still can. Remove old `before-` images and backup folders once nobody needs them.

If the database itself is damaged, or the older image still refuses to start on it, put the dump back as well, after stopping the site and before starting
it. Everything since the dump is then lost to learners, new accounts included. The damaged database is kept
under a new name each time, so this can be repeated.

**If spoken replies are on**, first set `NYOLC_SPEECH_MONTHLY_CHARACTERS=0` in the stack's `.env`: the site must
start on the old dump with speech off. The old dump forgets characters that ElevenLabs has charged since, and the
month's allowance could be spent twice.

```bash
admin_sql <<SQL &&
ALTER DATABASE nyolc RENAME TO "nyolc_damaged_$(date +%Y%m%d_%H%M%S)";
CREATE DATABASE nyolc OWNER nyolc;
SQL
  on "docker exec -i postgresql psql -q -v ON_ERROR_STOP=1 -U nyolc -d nyolc < '$BACKUPS/nyolc-$STAMP/nyolc.sql' > /dev/null" &&
  on "docker exec postgresql psql -q -v ON_ERROR_STOP=1 -U nyolc -d nyolc -c 'SET client_min_messages = error' -c ANALYZE"
```

`ANALYZE` takes seconds. Without it the first start on a restored database takes over a minute, longer than the health
check waits (measured in the rehearsal of release 7).

Now start the old image as above. **If spoken replies are on**, reconcile the spending after that start. The hard stop
is the credit limit of the server's own key at ElevenLabs. As well as that:

1. Once the site is up, look up at ElevenLabs the credits that the server's key has used since the first of this
   month (UTC). `eleven_v4_turbo` was charged 48 credits for 200 characters, so this counts 4.2 characters for a credit:

   ```bash
   CREDITS=1234   # what ElevenLabs shows
   on 'docker exec -i postgresql psql -v ON_ERROR_STOP=1 -U nyolc -d nyolc' <<SQL
   INSERT INTO speech_months (month, characters) VALUES (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM'), $((CREDITS * 42 / 10)))
   ON CONFLICT (month) DO UPDATE SET characters = excluded.characters;
   SQL
   ```

2. Put the limit back in `.env` and recreate the site (`compose up -d --pull never nyolc`).

### Rolling back the FSRS release

Going back to an image from before FSRS (pull request 212) needs one more step. The
old review page shows every card but always grades the `text` one, so an `audio`
card would stay due for ever. Run this in place of stopping the site under
"Going back" above, then go on there. It first makes one more backup, in a folder of its own. If that fails,
nothing has changed and the site is still running: find out why, and run it again. It does not change `STAMP`:

```bash
backup && on 'docker stop nyolc' && on 'docker exec -i postgresql psql -q -v ON_ERROR_STOP=1 -U nyolc -d nyolc' <<'SQL'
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

If the SQL itself fails, it has changed nothing, but the site is stopped: run the block again, or start the
newer version again with `on 'docker start nyolc'`.

Leave the added columns, `review_log` and Drizzle's migration journal alone: the old
version ignores them, and the next release needs them. Running the SQL again does no harm.

What a learner loses: the separate schedule of a word they also practise as text, and
FSRS's estimate of how well they know each word. Every word keeps a card. Text cards,
recognition cards included, keep their due date, interval, repetitions and lapses, and
so does an audio card without a text sibling. Reviews done before the rollback stay in
`review_log`; the old version adds none.

## 6.5 Audio and image files

`nyolc-static` (nginx) serves `/audio/` and `/img/` from a folder. **Copy the files before
every release** from the same revision as the app, or new clips can answer 404 or cache old bytes
under the new version. Keep older files for saved pages. `audio:pull` needs `gh` with access to the private assets repository.

```bash
(cd app && npm run audio:pull && npm run assets:pull -- img)
(cd app && npm run audio:verify && npm run assets:verify -- img)     # must pass: every file present, with its checksum
on 'mkdir -p appdata/nyolc-static/files/audio appdata/nyolc-static/files/img'
rsync -ac --info=progress2 app/static/audio/ "$HOST:$STACK/appdata/nyolc-static/files/audio/"
[ ! -d app/static/img ] || rsync -a --info=progress2 app/static/img/ "$HOST:$STACK/appdata/nyolc-static/files/img/"
```

First time only, after the copy above. The configuration must be there before the start, or Docker makes a
folder of that name:

```bash
put deploy/hal/nyolc-static.nginx.conf appdata/nyolc-static/nginx.conf
put deploy/hal/nyolc-static.yml "$SERVICES/nyolc-static.yml"
on "bash -s -- '$COMPOSE_FILE' nyolc-static" < deploy/hal/add-include.sh
compose up -d nyolc-static
```

Keep the same middleware on both routers. The release manifest supplies the first 12 hex digits
of the file checksum in `?v=`. Paired female URLs also carry the male checksum after a dash.
The voice switch uses the male checksum alone. nginx looks up the path. Browsers cache the full URL.
Saved pages keep that same URL. Rebuild and reimport on a retake even when the text is unchanged.

### Install the operations files

Use the section 1 shell and the backup stamp from section 6. Start with the media sync above and
a running file server. Configure the encrypted remote and backup environment in section 7 and
the loopback settings under [Watching](#watching) first. Check that the selected port is free.

1. Copy the backup job and validate the new file server configuration in the pinned image.
   Keep the previous configuration beside it. Recreate only the file server so its single-file
   mount picks up the new inode.

   ```bash
   put deploy/hal/backup-nyolc.sh backup-nyolc.sh
   on 'chmod 700 backup-nyolc.sh && test -r secrets/backup.env && command -v rclone && command -v flock'
   put deploy/hal/nyolc-static.nginx.conf appdata/nyolc-static/nginx.next
   on "cd appdata/nyolc-static && cp -p nginx.conf 'nginx.conf.$STAMP'"
   on 'docker run --rm --network none -v "$PWD/appdata/nyolc-static/nginx.next:/etc/nginx/conf.d/default.conf:ro" nginx:1.30.6-alpine nginx -t'
   on 'mv appdata/nyolc-static/nginx.next appdata/nyolc-static/nginx.conf'
   compose up -d --no-deps --force-recreate nyolc-static
   ```

2. Check both responses for HTTP 206, a 100-byte range and CORS. Expect `max-age=31536000`
   on the versioned URL and `2592000` on the old link. If either fails, copy the stamped
   configuration back to `nginx.conf` and repeat the file server recreation before proceeding.

   ```bash
   CLIP=$(cd app && node --input-type=module -e "
     import { loadManifest } from './scripts/audio-manifest.mjs';
     import { clipUrl } from './scripts/clip-url.mjs';
     const m = loadManifest();
     const id = Object.keys(m).find(id => m[id].files.some(f => f.voice === 'f'));
     console.log(clipUrl(m, id, 'f'));
   ")
   curl -fsS -o /dev/null -D - -r 0-99 "$SITE$CLIP"
   curl -fsS -o /dev/null -D - -r 0-99 "$SITE${CLIP%%\?*}"
   ```

3. Install the cron entry from section 7 once, then start Kuma with its administrator and monitors, using the
   commands under [Watching](#watching). Add the alerts over the tunnel. Finish the app
   switch and checks in sections 6 and 5. Confirm the next daily upload and record the
   section 8 restore drill. Keep DNS changes separate.

On rollback, restore the matching release's verified media before the old image starts ("Going back", section 6).
Keep nginx running when the app lacks the files. Only if the app image has the complete
verified media can it take over both paths by removing the file server and its route.

```bash
compose rm -sf nyolc-static
on "sed -i '/\/nyolc-static\.yml\$/d' '$COMPOSE_FILE'"
```

## Language service (when a feature needs it)

`deploy/hal/nyolc-nlp.yml` runs HuSpaCy and hunspell on the internal network only.

```bash
docker build -t nyolc-nlp:latest services/nlp
docker save nyolc-nlp:latest | on 'docker load'
put deploy/hal/nyolc-nlp.yml "$SERVICES/nyolc-nlp.yml"
on "bash -s -- '$COMPOSE_FILE' nyolc-nlp" < deploy/hal/add-include.sh
compose up -d nyolc-nlp
```

Set `NYOLC_NLP_BASE_URL=http://nyolc-nlp:8001` in the stack's `.env` and recreate the site
(`compose up -d --pull never nyolc`).

## Pronunciation service (off until the owner decides)

`deploy/hal/nyolc-pron.yml` runs two speech models on the processor, on the internal network only. It gives a hint on
one sound of a recording ([findings](../pron-lab/findings-2026-12-29.md)). **Leave it off until the listening check
(issue 468) and the test with learners are decided.**

```bash
docker build -t nyolc-pron:latest services/pron
docker save nyolc-pron:latest | on 'docker load'
put deploy/hal/nyolc-pron.yml "$SERVICES/nyolc-pron.yml"
on "bash -s -- '$COMPOSE_FILE' nyolc-pron" < deploy/hal/add-include.sh
compose up -d nyolc-pron
```

- **The switch** is `NYOLC_PRON_BASE_URL=http://nyolc-pron:8002` in the stack's `.env`. Recreate the site
  (`compose up -d --pull never nyolc`). Empty means off: no hint, no text about it on Help, About or Credits.
- **Which contrasts are judged** is set by `NYOLC_PRON_WORDS` (single words) and `NYOLC_PRON_SENTENCES` in the same file,
  for example `e-é s-sz gy`. Empty means the lists at the top of `services/pron/app.py`; `none` means none. `a-á`, `gy`
  and `ny`, and `s-sz` in sentences, can be named but miss the bar in the findings. Recreate
  `nyolc-pron` after a change. The site notices within a minute.
- **What it needs:** 3.8 GB of disk (2.3 GB to send) and up to 3.2 GB of memory, measured on a desktop. On hal (29 December 2026,
  processor only, the template's limits) it was healthy after 12 seconds, and once warm a word took 0.15 s and a sentence 0.3 s.
- **On a small host**, leave `s-sz` out of both lists. The second model is then not loaded, and 2.0 GB of memory is enough.
- If the service stops, is busy or answers nonsense, the site goes on, and says that it could not check. The site works on four recordings at
  a time and so does the service. It keeps no access log.

## Where recordings are converted

A learner's recording is turned into a WAV before a speech service gets it: in lessons with ElevenLabs, for replies spoken
in a conversation or a mock exam, and for the hints on sounds. `nyolc.yml` gives the site a small file system in memory
for that, `/run/speech` (64 MB, `noexec`), and names it in `SPEECH_TMPDIR`. So no recording is written to the disk. Keep the two together: with the setting alone, recordings
fail; without either, they go through the container's `/tmp`, which is on the disk. After an upgrade that changes the file,
check it:

```bash
on 'docker exec nyolc sh -c "echo \$SPEECH_TMPDIR; grep /run/speech /proc/mounts"'   # /run/speech, and a line with tmpfs
```

A conversion removes its files when it ends. When the site starts, it removes what a killed one left, if it is older
than five minutes. Memory can be swapped out: if hal has swap, a recording could reach the disk that way.

## Speech to text

Use the stack's `.env` for the following switches. After each change, run the configuration check
above and recreate the site with `compose up -d --pull never nyolc`.

- For ElevenLabs, put the server's `ELEVENLABS_API_KEY` in `secrets/nyolc.env` with speech-to-text
  access. Set `NYOLC_STT_PROVIDER` to `elevenlabs` and `NYOLC_STT_MONTHLY_SECONDS` to the approved
  positive number of seconds. These supply `STT_PROVIDER` and `STT_MONTHLY_SECONDS`. A Whisper URL
  can stay in place for rollback. Check the recording notice on `/help#lessons`.
- Set `NYOLC_STT_DAILY_SECONDS_PER_LEARNER` (`STT_DAILY_SECONDS_PER_LEARNER`) to a positive
  whole number to change the default of 600 seconds per learner per UTC day. The deployment
  check rejects zero. Restarting the single server clears daily usage but preserves the monthly count.
- To return to Whisper, check that the service in `whisper.yml` is running, set `NYOLC_STT_BASE_URL`
  (`STT_BASE_URL`) to its internal address and clear `NYOLC_STT_PROVIDER`. Leave the key in place
  if spoken replies need it. To switch back, select ElevenLabs again.
- To stop paid transcription, set the seconds limit to zero. There is no automatic fallback.
  To disable all checking, clear both provider and URL. After restoring an older database, keep
  paid transcription off until the [monthly count](../ai-routing.md#speech-to-text) is reconciled.

## Spoken replies

ElevenLabs speaks the replies of the conversation partner and the examiner. Off until step 2 is done; what
the limit counts is in [ai-routing.md](../ai-routing.md#spoken-replies).

1. Remove the old speech container `nyolc-tts`, if it is there. Its image and `appdata/nyolc-tts` can go too:

   ```bash
   compose rm -sf nyolc-tts
   on "sed -i '/\\/nyolc-tts\\.yml\$/d' '$COMPOSE_FILE' && rm -f '$SERVICES/nyolc-tts.yml' && sed -i '/^NYOLC_TTS_BASE_URL=/d' .env"
   ```

2. Add `ELEVENLABS_API_KEY=…` to `secrets/nyolc.env` by hand (a key of its own with a credit limit, from
   the password store, never on a command line), and
   the characters a month, for example `NYOLC_SPEECH_MONTHLY_CHARACTERS=20000`, to the stack's `.env`. One person gets
   2,000 a day of them; `NYOLC_SPEECH_DAILY_CHARACTERS` changes that. Then recreate
   the site (`compose up -d --pull never nyolc`).

To switch it off, set the limit to 0 and recreate the site: speaking then answers 503 and nothing else changes.

## 7. Backup

```bash
backup
```

This is the backup of section 6, step 2. It never overwrites an older one.

The stack also dumps every database each night.

### Nightly off-site copy

The release operator installs `deploy/hal/backup-nyolc.sh` as an executable in the stack folder.
Run as the stack operator with Docker access, GNU date and rclone. Configure an encrypted rclone remote
on independent storage: the script refuses any other type of remote, because the About page says the storage company
cannot read the copies. Keep its credentials and encryption keys separately available for disaster recovery.
Set `BACKUP_REMOTE='<remote>:<dedicated-folder>'` in `secrets/backup.env` (mode 600, shell syntax).
On Google Drive, a copy the script removes stays in the trash for about 30 days, which also allows a wrong removal to be
undone. The About page says so. Option for the owner: `export RCLONE_DRIVE_USE_TRASH=false` in the same file removes
copies for good at once; the About page must then lose the words on the trash.

**Before the first release that turns this job on**, check what the host's own backup routine keeps of the database
(snapshots, copies on other machines, off-site copies, encrypted or not, for how long), and make the "Backups" section of
the About page say it.

Test the destination with that account. Allow temporary space for a full compressed database dump.
Add this to that operator's crontab, replacing the path, and route cron failures to the owner.

```cron
15 3 * * * cd '<stack-folder>' && . ./secrets/backup.env && export BACKUP_REMOTE && ./backup-nyolc.sh
```

The time is the host's own. The cron of Debian and Ubuntu has no time zone per job and ignores `CRON_TZ`
(`man 5 crontab`). In the EU the clocks change between 02:00 and 03:00 local time, so 02:15 is missing on one night in
spring and comes twice on one in autumn. 03:15 comes exactly once every night. In central Europe it is 02:15 or 01:15 UTC,
the same date as the one the script takes, which is in UTC.

The line that a failed run prints goes to cron's mail only. On a host with an alerting routine of its own, wrap the
command in it. A job that never ran prints nothing, so let the host's freshness check watch the age of the newest daily copy.

The job takes a full custom-format dump with built-in compression and checks its directory.
It uploads under a name that does not count (`uploading-…`), reads the copy back byte for byte, gives it its
final name, and only then prunes dated dumps in that folder. Daily keeps the latest 14 successful dates, weekly the
latest eight UTC Sundays. Names with a date in the future, or with one that does not exist, are neither counted nor removed.
The script holds a lock (`.backup-nyolc.lock`, beside it), so a run by hand and the nightly one never overlap.
Every failure ends with an error and one line, `backup-nyolc <date>: failed at <stage>: <reason>`.

- **A failed upload or read-back** changes no copy that counts. Find the cause and run the script again.
- **`daily/… exists already: not replaced`:** that day's copy is made. A second dump of the same date never replaces the first.
- **The weekly copy failed on a Sunday:** run the script again the same UTC day. It leaves that day's daily copy as it is and
  makes the weekly one from a fresh dump. On a later day fill the empty weekly place by hand from that Sunday's daily copy,
  while it is still kept (14 days). On the stack host, from the stack folder. Only `exit 0` means that it is done:

  ```bash
  sunday=<YYYY-MM-DD>
  (
    set -euo pipefail
    umask 077
    . ./secrets/backup.env
    exec 9>.backup-nyolc.lock
    flock -n 9 || { echo 'a backup is running' >&2; exit 1; }
    file="nyolc-$sunday.dump" weekly="$BACKUP_REMOTE/weekly"
    temp=$(mktemp -d)
    trap 'rm -rf "$temp"; rclone deletefile "$weekly/uploading-$file" 2>/dev/null || true' EXIT
    rclone copyto "$BACKUP_REMOTE/daily/$file" "$temp/daily"
    rclone copyto "$temp/daily" "$weekly/uploading-$file"
    rclone copyto "$weekly/uploading-$file" "$temp/stored"
    cmp "$temp/daily" "$temp/stored"
    names=$(rclone lsf --files-only "$weekly")
    if grep -Fxq "$file" <<<"$names"; then echo "weekly/$file exists already" >&2; exit 1; fi
    rclone moveto "$weekly/uploading-$file" "$weekly/$file"
  )
  echo "exit $?"
  ```
 This covers the database including speech clips. Keep the existing deployment backup
for images and configuration, and recover media from the asset bundles.

## 8. Restore drill

### Off-site drill

On the stack host as the backup operator, from the stack folder, run in a fresh Bash shell.
Check the printed date against the last scheduled run. The scratch name is unique and creation
must succeed before any restore. A failed restore leaves the scratch database for inspection.

```bash
set -euo pipefail
umask 077
unset DOCKER_HOST   # a login shell sets it for the stack's containers
. ./secrets/backup.env
daily="${BACKUP_REMOTE:?}/daily"
latest=$(rclone lsf --files-only --max-depth 1 "$daily" | grep -Ex 'nyolc-[0-9]{4}-[0-9]{2}-[0-9]{2}\.dump' |
  LC_ALL=C awk -v today="nyolc-$(date -u +%F).dump" '$0 <= today' | LC_ALL=C sort | tail -1)
scratch="nyolc_drill_$(date -u +%Y%m%d_%H%M%S)"
echo "$latest -> $scratch"
dump=$(mktemp)
trap 'rm -f "$dump"' EXIT
rclone copyto "$daily/$latest" "$dump"
docker exec -i postgresql pg_restore --list <"$dump" >/dev/null
docker exec postgresql sh -c 'createdb -U "$POSTGRES_USER" -O nyolc "$1"' sh "$scratch"
docker exec -i postgresql pg_restore --exit-on-error --no-owner -U nyolc -d "$scratch" <"$dump"
for db in "$scratch" nyolc; do
  docker exec postgresql psql -X -v ON_ERROR_STOP=1 -U nyolc -d "$db" -c '
    SELECT current_database(), (SELECT count(*) FROM users) AS users,
      (SELECT count(*) FROM attempt_log) AS attempt_log,
      (SELECT count(*) FROM user_srs_state) AS user_srs_state'
done
```

Record both sets of counts in the private operations log. Explain differences from activity or deletions
since the dump. Investigate unexplained differences before marking a pass. After checking the scratch
name, clean up in the same shell.

```bash
[[ $scratch =~ ^nyolc_drill_[0-9]{8}_[0-9]{6}$ ]] &&
  docker exec postgresql sh -c 'dropdb -U "$POSTGRES_USER" "$1"' sh "$scratch"
```

Drill record (the counts stay in the private operations log):

- 2026-12-29, rehearsal on a copy of the database, with a local folder as the storage: the off-site drill, the
  local drill and starting the release on the restored database passed.
- Production: date (UTC) 2026-12-29, dump date 2026-12-29 (the first off-site copy, made by hand a minute before,
  after release 6 went live), explanation of differences none (users, answers and cards counted the same in the
  restored copy and on the live database), result passed. The local drill passed too, on the backup taken right
  before the switch. Both scratch databases were removed.

**Disaster recovery requires owner approval.** Changes since the snapshot are lost. In this order:

1. Stop the site: `on 'docker stop nyolc'`. If spoken replies are on, set `NYOLC_SPEECH_MONTHLY_CHARACTERS=0` in the
   stack's `.env`.
2. If the whole database server is lost, run section 2 first. It makes the role, and also an empty database `nyolc`.
   It refuses while `secrets/nyolc.env` exists: if that file survived, `on 'mv secrets/nyolc.env secrets/nyolc.env.old'`
   first, and copy the optional secrets from it into the new one afterwards.
3. On the stack host, restore the newest copy into a scratch database with the first block of the drill above. Compare
   its counts with the live database, or with the last recorded ones. On an empty `nyolc` the second count ends with
   an error, which is expected: the first one is what matters. Do not run the clean-up.
4. Back in the workstation shell of section 1, move whatever is called `nyolc` now (the damaged database, or the empty
   one of step 2) out of the way, and put the scratch database in its place:

   ```bash
   SCRATCH=nyolc_drill_<date>_<time>   # the name that step 3 printed
   admin_sql <<SQL
   ALTER DATABASE nyolc RENAME TO "nyolc_damaged_$(date +%Y%m%d_%H%M%S)";
   ALTER DATABASE "$SCRATCH" RENAME TO nyolc;
   SQL
   on "docker exec postgresql psql -q -v ON_ERROR_STOP=1 -U nyolc -d nyolc -c 'SET client_min_messages = error' -c ANALYZE"   # or the start takes over a minute
   ```

5. Restore the matching media (section 6.5), configuration and image, start the site, and run section 5.
6. If spoken replies are on, reconcile the spending as at the end of "Going back" in section 6.

### Local deployment backup drill

Loads a dump into a database of its own and removes it again. The live database is not touched. The off-site drill ran
on the stack host: leave that shell, and run this one in the workstation shell of section 1.

```bash
admin_sql <<<'CREATE DATABASE nyolc_restore OWNER nyolc;'
DUMP=$(on "ls -t '$BACKUPS'/nyolc-*/nyolc.sql | head -n 1")
on "docker exec -i postgresql psql -q -v ON_ERROR_STOP=1 -U nyolc -d nyolc_restore < '$DUMP' > /dev/null"
on "docker exec postgresql psql -U nyolc -d nyolc_restore -Atc 'SELECT count(*) FROM lessons'"      # the number of lessons
admin_sql <<<'DROP DATABASE nyolc_restore;'
```

- [x] Restore drill performed in production on: 2026-12-28 (result: the dump taken before the phase 0 release loaded cleanly, 58 lessons and every account)

## 9. Visit counting (Umami)

Done by a release, once. The app counts nothing until both settings in step 4 are there. The address in
`STATS` needs a DNS record that points to the host.

1. Role, database and `secrets/umami.env`. Keep a copy of that file in the password store.

   ```bash
   on 'bash -s -- umami' < deploy/hal/create-db.sh
   ```

2. Start it, and wait until it answers:

   ```bash
   put deploy/hal/umami.yml "$SERVICES/umami.yml"
   on "bash -s -- '$COMPOSE_FILE' umami" < deploy/hal/add-include.sh
   compose up -d umami
   on 'for i in $(seq 60); do docker exec umami curl -fsS http://localhost:3000/api/heartbeat && exit; sleep 2; done; exit 1'
   ```

3. At once: replace Umami's documented first password and create the website. `UMAMI_PASSWORD` is a new
   random password of at least 16 characters, read from the password store. This prints the website ID.

   ```bash
   SITE_ID=$({ echo "$UMAMI_PASSWORD"; cat deploy/hal/umami-first-setup.mjs; } |
     on "read -r NEW_PASSWORD; export NEW_PASSWORD; docker exec -i -e NEW_PASSWORD -e SITE_HOST=${SITE#https://} umami node --input-type=module -")
   echo "$SITE_ID"
   ```

4. Switch it on in the site:

   ```bash
   [ -n "$SITE_ID" ] && on "[ -z \"\$(tail -c 1 .env)\" ] || echo >> .env; ! grep -q '^NYOLC_UMAMI_' .env && printf 'NYOLC_UMAMI_URL=%s\nNYOLC_UMAMI_SITE_ID=%s\n' '$STATS' '$SITE_ID' >> .env"
   compose up -d --pull never nyolc
   ```

5. Verify: the script is public, everything else asks for the stack's sign-in (307), and a visit is counted.
   Umami ignores headless browsers, so the live check does not count: open the site in an ordinary one.

   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' "$STATS/script.js"     # 200
   curl -s -o /dev/null -w '%{http_code}\n' "$STATS/"              # 307
   on "docker exec postgresql psql -U umami -d umami -Atc 'SELECT count(*) FROM website_event'"      # grows after a visit
   ```

To switch counting off, remove the two `NYOLC_UMAMI_*` lines from the stack's `.env` and recreate the site
(`compose up -d --pull never nyolc`). Back up with `pg_dump -U umami umami`, as in section 7.

## 10. Dictionary data

The dictionary is not loaded at container start (it is over two million rows). The release
that first ships it, or any release that changes the data or the importer, runs once after
the deploy:

```bash
on 'docker exec nyolc node scripts/dict/import-kaikki.mjs --url https://kaikki.org/dictionary/raw-wiktextract-data.jsonl.gz'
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
on 'docker restart nyolc'
curl -fsS --retry 10 --retry-all-errors "$SITE/health"
```

To load the pinned copy (revision `v10 sha256:d451d0aca42075ce`, see
[word-engine](../word-engine/README.md)):

```bash
gh release download data-wiktionary-hu-2026-10-30 -R jaypaulb/learninghungarian-assets -D /tmp/dict
on "docker exec -i nyolc sh -c 'cat > /tmp/dict.jsonl.gz'" < /tmp/dict/wiktionary-hu-2026-10-30.jsonl.gz
on 'docker exec nyolc node scripts/dict/import-kaikki.mjs --file /tmp/dict.jsonl.gz'
```

## 11. Example sentences

Not loaded at container start either. The release that first ships them, or ships a newer corpus, runs
this once after the deploy and **after the dictionary import of section 10** (words the dictionary lacks
are not linked):

**The release that carries importer revision 10** (issue #361) needs, in this order: the new image; the
dictionary import of section 10 from the pinned copy; this corpus import; the restart
(`docker restart nyolc`); then section 12. Between the two imports the word pages keep their examples, but every
link is only a suggestion.

**The dictionary must be the pinned copy** of section 10 (`data-wiktionary-hu-2026-10-30`, revision
`v10 sha256:d451d0aca42075ce`), not the download from kaikki.org: a link is certain only in the dictionary the
corpus was built with.

```bash
gh release download data-tatoeba-hu-en-2026-12-28-r10 -R jaypaulb/learninghungarian-assets -D /tmp/sentences
on "docker exec -i nyolc sh -c 'cat > /tmp/sentences.jsonl.gz'" < /tmp/sentences/tatoeba-hu-en-2026-12-28.jsonl.gz
on 'docker exec nyolc node scripts/dict/import-sentences.mjs --file /tmp/sentences.jsonl.gz'
```

The importer also takes `--url <address>` for a copy it can fetch without signing in (the assets
repository is private, hence the copy above). About 10,000 sentences (0.7 MB compressed), a few
seconds, one transaction. It prints how many sentences and word links it loaded. No restart needed.

The corpus and the dictionary go together. The import prints a second line, "certain links are suggestions
only", if the corpus was built with another dictionary revision: nothing then counts as a certain example,
so build a corpus against that dictionary (`docs/word-engine/README.md`). A later dictionary import of
another revision also turns every link into a suggestion until the corpus is imported again. The import
refuses a file with any pair that `content/wordlists/sentence-screening.tsv` does not pass as it stands.

## 12. Dictionary audio

The headword and example clips are ordinary audio files (section 6.5 copies them). The database says which
word and sentence has which clip, and is filled from `audio-manifest.json` in the image. No key, no downloads.
Run it after the deploy that first ships the clips, and again after **every** dictionary or sentence import:

```bash
on 'docker exec nyolc node scripts/dict/build-audio.mjs --link-only'
```

It prints how many words and sentences have audio, in one transaction. No restart needed.

**A new sentence corpus or dictionary release** can change which sentence is a word's first example. Before
the site is released with it, make the missing clips on the workstation (`docs/word-engine/README.md`,
"Audio and coverage": `dict:audio` with a new bundle name, `audio:qa`, `audio:push`, commit the manifest),
then deploy, copy the files (6.5), import (sections 10 and 11) and run the command above.

## The owner's checklist

`/admin/checks` lists what the owner has to check or decide. Each row has a Yes and a No button and an
optional note. The page is for administrators only, and no page links to it. The rows are in the table
`owner_checks`. Add them with SQL on the host, from a file kept outside this repository: the repository
is public and the list is not.

```bash
on 'docker exec -i postgresql psql -q -v ON_ERROR_STOP=1 -U nyolc -d nyolc' <<'SQL'
INSERT INTO owner_checks (id, section, position, question, detail, link) VALUES
  ('safari-audio', 'Try it yourself', 10, 'Do the recordings play in Safari?',
   'Open a lesson on an iPhone and play two recordings.', '/learn')
ON CONFLICT (id) DO UPDATE SET section = EXCLUDED.section, position = EXCLUDED.position,
  question = EXCLUDED.question, detail = EXCLUDED.detail, link = EXCLUDED.link;
SQL
```

- `id` is yours to choose and never changes. Loading the same file again keeps the answers.
- Sections appear in the order of their first row, and rows in the order of `position`.
- Write `question` so that Yes and No are both clear answers. `detail` is plain text, and its line breaks are kept.
- `link` is a path on the site or an `https://` address. Anything else is not shown as a link.

Read the answers:

```bash
on 'docker exec postgresql psql -U nyolc -d nyolc -c "SELECT id, answer, note, answered_at FROM owner_checks ORDER BY answered_at NULLS LAST, position"'
```

`answer` is `y`, `n` or empty. A row that is settled can be deleted: nothing else refers to it.

## Watching

Set `KUMA_LOOPBACK` to the IPv4 loopback address in the stack environment. Choose a free
`KUMA_PORT` (default 3001). It keeps its data in SQLite, in `appdata/nyolc-uptime-kuma` of the stack folder.
Keep that folder on local persistent storage. The dashboard is local to the host: open it through an SSH tunnel to that port.

**The first visitor of a new Uptime Kuma becomes its administrator.** So the last command below starts it and creates the
administrator and the monitors at once, with `deploy/hal/uptime-kuma-monitors.mjs`. First write the monitors to a
file outside the repository, because it names internal services:

```json
[
  { "name": "Site health", "url": "https://<site>/health", "keyword": "\"db\":\"ok\"" },
  { "name": "A recording", "url": "https://<site>/audio/f/<filename>.mp3" }
]
```

```bash
MONITORS_FILE=~/.config/magyarul-monitors.json
read -rsp 'New password for the administrator "magyarul" (16 characters or more): ' KUMA_PASSWORD; echo
put deploy/hal/uptime-kuma.yml "$SERVICES/uptime-kuma.yml"
on "bash -s -- '$COMPOSE_FILE' uptime-kuma" < deploy/hal/add-include.sh
compose up -d uptime-kuma && {
  KUMA_PASSWORD=$KUMA_PASSWORD node -p '"Object.assign(process.env, " + JSON.stringify({ KUMA_USER: "magyarul",
    KUMA_PASSWORD: process.env.KUMA_PASSWORD, WAIT: "1", MONITORS: fs.readFileSync(process.argv[1], "utf8") }) + ");"' "$MONITORS_FILE"
  cat deploy/hal/uptime-kuma-monitors.mjs
} | on 'docker exec -i uptime-kuma node --input-type=module -'
```

**If the administrator is not created, stop it at once** with `compose stop uptime-kuma`, and only then look for the cause: until it
has an administrator, the first caller on the stack's network can take that role. Then **move its new data folder aside**
(`on 'mv appdata/nyolc-uptime-kuma "appdata/nyolc-uptime-kuma.$(date +%s)"'`) before you start it again: stopped in its first seconds, its database is half made,
and every later start ends with an error such as `index monitor_time_index already exists`. Do this only with a new one that has no history yet.

It must print `administrator created`, a line for each monitor, and then their states. It is safe to repeat with the
same password: it adds only what is missing. A monitor of the same name with another address or keyword is printed as `DIFFERENT`,
left as it is, and the command ends with an error. The password travels on standard input, so it is in no command line,
file or container setting. Keep it in the owner's password store.

Every monitor asks once a minute, with two retries, and wants an answer in the 200s. A `keyword` must be in the body.
Watch these, with published paths and the configured internal service URLs:

- `$SITE/health` with `"db":"ok"`, and `$SITE/` with the site title.
- `$SITE/learn/<lesson-id>` and `$SITE/read/<story-id>` with their titles.
- `$SITE/audio/f/<filename>.mp3` with a nonempty audio response.
- `$SITE/sitemap.xml` with `<urlset` or `<sitemapindex` as appropriate.
- Language service `<internal-language-url>/health` with `"status":"ok"`.
- Speech recognition `<internal-speech-url>/openapi.json` with `/asr`. The pinned service has
  [no dedicated health route](https://github.com/ahmetoner/whisper-asr-webservice/blob/v1.10.0/app/webservice.py).
  This checks HTTP availability only. Do not send recordings.
- Visit counter `<internal-counter-url>/api/heartbeat` with `"ok":true`. Enable each helper check
  when that service is installed. Keep internal checks off the public router.

Attach `<owner-chosen-notification-channel>` to every monitor and test failure and recovery.
A monitor on this host cannot report its own power or uplink loss. For that, also watch the public
health endpoint independently from outside the network.

## API limits

Per matched route, rolling minute unless stated, counted per account for a signed-in learner and per
client IP for a visitor (a class or a mobile network shares one address). Methods on one route share the
allowance except passkey sign-in. Excess requests return 429. Counters live in the single app
process and reset on restart. The test stack disables in-memory checks with `AUTH_RATE_LIMIT=off`.
Keep it unset in production. Account quotas remain separate. AI calls share the configured daily
limits (defaults 100 per learner and 2,000 site-wide) and monthly budget.

| Address | Methods | Limit | Additional limits |
|---|---|---|---|
| /api/attempts | POST | 120 | |
| /api/can-do | POST | 120 | |
| /api/conversation | POST | 30 | 30 model requests/min per account, AI quotas |
| /api/conversation/transcribe | POST | 30 | 20 recordings/min per account shared with exams |
| /api/dictionary | GET | 120 | |
| /api/feedback | POST | 30 | 5/hour per account |
| /api/offline | GET | 120 | |
| /api/passkeys | POST, PUT | 120 | |
| /api/passkeys/confirm | POST, PUT | 120 | |
| /api/passkeys/sign-in | POST | 30/15 min | Challenges |
| /api/passkeys/sign-in | PUT | 8/15 min | Failed or pending, shared with password login |
| /api/placement | POST | 120 | |
| /api/progress/merge | GET, POST | 120 | One merge at a time per account |
| /api/read/analyze | POST | 30 | 30 texts/hour per account |
| /api/review | POST | 120 | |
| /api/speak | POST | 30 | 60/min per account and speech character budgets |
| /api/speech | POST | 30 | |
| /api/tutor | POST | 30 | AI quotas |
| /api/tutor/explain | POST | 30 | AI quotas |
| /api/word | GET | 120 | 30 new language-service calls/min per IP |
| /api/words/deck | POST | 120 | |
| /api/words/exposure | POST | 120 | |
| /api/words/known | POST | 120 | |
| /api/words/reveal | POST | 120 | |
| /api/writing | POST | 30 | 5 submissions/day per account, AI quotas for feedback |

## Caching proxy (owner step)

Only the owner switches the site's DNS record to Proxied in Cloudflare. Keep the hostname and
`ORIGIN` unchanged. First verify the origin certificate and select Full (strict). Restrict origin
ingress to trusted proxy networks, configure Traefik to trust forwarded headers only from those peers,
and set the adapter's client address from the validated visitor IP. With an additional proxy,
the existing one-hop depth may count the proxy instead. Verify two clients get separate limits.

1. Keep [origin cache control](https://developers.cloudflare.com/cache/concepts/cache-control/) enabled.
   Respect origin browser TTL and edge TTL, bypass when the header is absent, and retain the full
   path and query in the cache key. Never force a TTL or strip cookies.
2. Make only GET and HEAD eligible. Hashed `/_app/immutable/` assets already get one year immutable
   from the Node adapter. nginx gives versioned MP3s one year and unversioned audio and images
   30 days (section 6.5). Keep the entire query in the cache key, preserve range responses
   and CORS, and purge replaced unversioned files on release.
3. For HTML allow only the lists and detail pages under `/learn`, `/read`, `/dictionary` and `/grammar`
   with no cookies or Authorization. Respect `public, max-age=300, s-maxage=3600` (five minutes
   in a browser, one hour at the edge). The app also varies visitor HTML by Cookie. Explicitly
   bypass cookie-bearing and authenticated page requests before cache lookup, even on a warm cache.
   Bypass everything else including API, data requests, service worker, version metadata and all
   responses with Set-Cookie or `private, no-store`. Purge HTML after publishing.
4. Fetch a visitor lesson twice and confirm a Cloudflare HIT on the second request. Repeat signed
   in and check for BYPASS or DYNAMIC, `private, no-store` and the correct account. Sign out and
   check the visitor copy again. Save a lesson, disconnect, open it and play a clip. Revert to DNS
   only and restore the previous ingress and address settings if these checks fail.

## Before a launch

Read the [local capacity report](../ops/load-test-2026-12-29.md). With the owner's explicit
go-ahead, book a quiet hour for a production load test and agree on a ceiling and someone to
stop the run. Confirm a fresh off-site backup, healthy monitors and a working alert first.

Use a separate production journey with published paths and dedicated accounts signed in normally.
Keep the local k6 script's localhost guard. Its test header, draft content and mock services work
only on the test stack. Leave rate limits on. Exclude billable requests and real learner accounts.

Start with ten users, then try 25, 50, 100, 150 and 200 only while within the approved ceiling.
Record requests per second, overall and per-route p95, 429s, 5xx, timeouts, answer checks, database
waits, CPU, free memory and uplink use at each step. Stop on a failed check, timeout, 5xx, monitor
alarm, sustained throttling, p95 above one second or falling throughput. Check whether a shared
client IP triggered the limits. Confirm recovery after the run. Plan below the last clean step
with room for normal traffic, and record the time, release, cache state and results privately.

### Commands for an approved quiet hour

Use a workstation outside the hosting network with the section 1 settings. In one terminal,
watch Kuma and run the following. Read the CPU and memory figures, network byte deltas,
database waits and the interface's transmit rate against the uplink limit. Ctrl-C ends the watch.

```bash
source ~/.config/magyarul-deploy.env
while :; do
  on 'uptime; free -h; docker stats --no-stream nyolc nyolc-static postgresql; cat /proc/net/dev'
  admin_sql <<'SQL'
SELECT state, wait_event_type, count(*) FROM pg_stat_activity
WHERE datname = 'nyolc' GROUP BY state, wait_event_type;
SQL
  sleep 5
done
```

In another terminal, use this **visitor GET probe only after approval**. It follows published
links and checks the MP3 separately. It never writes answers. Alongside it, sign in normally
with a dedicated test account and verify one exercise and due review save and survive reload.
Record their response times separately. The local mixed workload's numbers are not directly
comparable. Start with the first command below. Ctrl-C stops the probe immediately. A non-200
aborts it. Check the end summary, host and alerts before choosing another step.

The visitors arrive over ten seconds and then stay for thirty: when they all start in the same
instant, the host's request limit for one address answers 429 to the first requests. On
30 December 2026, from one address, ninety visitors arriving this way passed and a hundred
starting at once did not. A 429 there is the limit, not the site's capacity; to go higher, send
the visitors from several addresses.

```bash
source ~/.config/magyarul-deploy.env
launch_step() {
  k6 run --no-usage-report --stage "10s:$1" --stage "30s:$1" -e SITE="$SITE" - <<'JS'
import http from 'k6/http';
import exec from 'k6/execution';
import { sleep } from 'k6';
export const options = { maxRedirects: 0, thresholds: { http_req_duration: ['p(95)<1000'], http_req_failed: ['rate==0'] } };
function get(path) {
  const r = http.get(__ENV.SITE + path, { timeout: '5s' });
  if (r.status !== 200) exec.test.abort(path + ' HTTP ' + r.status);
  return r;
}
export default function () {
  for (const path of ['/', '/learn', '/learn/a1-greetings', '/grammar/inessive', '/dictionary',
                      '/exams', '/exams/cultural-knowledge/symbols/quiz']) {
    get(path);
    sleep(1);
  }
  const clip = get('/read/story-tessek').body.match(/\/audio\/[a-z0-9]+\/[a-f0-9]+\.mp3\?v=[a-f0-9-]+/);
  if (!clip || get(clip[0]).headers['Content-Type'] !== 'audio/mpeg') exec.test.abort('Story audio failed');
  sleep(1);
}
JS
}
launch_step 10
```

Choose just one next command after each clean step. Stop at the agreed ceiling.

- `launch_step 25`
- `launch_step 50`
- `launch_step 100`
- `launch_step 150`
- `launch_step 200`
