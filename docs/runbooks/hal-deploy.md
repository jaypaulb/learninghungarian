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

6. Switch. The site is away for the few seconds the container takes to start.

   ```bash
   on "docker tag $IMG:next $IMG:latest"
   compose up -d --pull never nyolc
   ```

7. Verify (section 5). If anything fails, go back.

**When the release raises the dictionary importer's revision** (`IMPORTER` in
`app/scripts/dict/import-kaikki.mjs`; 9 since issue #319): after the switch, import the dictionary (section 10,
the pinned copy), then the sentence corpus (section 11), and only then restart the app.
Between the switch and the import the site is not wrong, only as before: the word pages say "the more usual one comes
first" and mark another word's forms only where the rows of revision 9 say so.

### Going back

Migrations only add, so an older image runs on the newer database and nobody loses an answer. Set `STAMP` to
the one from step 2, from before the switch, and look at what it holds:

```bash
on "cat '$BACKUPS/nyolc-$STAMP/image.txt' && docker image inspect '$IMG:before-$STAMP' --format 'tag:   {{.Id}}'"
```

The revision must be the version you want back, and the two ids the same. Then stop the site. (Back to an image
from before FSRS, use the next section for this step.)

```bash
on 'docker stop nyolc'
```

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

Only if the database itself is damaged, put the dump back as well, after stopping the site and before starting
it. Everything since the dump is then lost to learners, new accounts included. The damaged database is kept
under a new name each time, so this can be repeated:

```bash
admin_sql <<SQL &&
ALTER DATABASE nyolc RENAME TO "nyolc_damaged_$(date +%Y%m%d_%H%M%S)";
CREATE DATABASE nyolc OWNER nyolc;
SQL
  on "docker exec -i postgresql psql -q -v ON_ERROR_STOP=1 -U nyolc -d nyolc < '$BACKUPS/nyolc-$STAMP/nyolc.sql' > /dev/null"
```

**If spoken replies are on**, the old dump also forgets characters that ElevenLabs has charged since, and the month's
allowance could be spent twice. The hard stop is the credit limit of the server's own key at ElevenLabs. As well as that:

1. Before the restore, set `NYOLC_SPEECH_MONTHLY_CHARACTERS=0` in the stack's `.env`, so the site starts with speech off.
2. Once the site is up, look up at ElevenLabs the credits that the server's key has used since the first of this
   month (UTC). `eleven_v4_turbo` was charged 48 credits for 200 characters, so this counts 4.2 characters for a credit:

   ```bash
   CREDITS=1234   # what ElevenLabs shows
   on 'docker exec -i postgresql psql -v ON_ERROR_STOP=1 -U nyolc -d nyolc' <<SQL
   INSERT INTO speech_months (month, characters) VALUES (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM'), $((CREDITS * 42 / 10)))
   ON CONFLICT (month) DO UPDATE SET characters = excluded.characters;
   SQL
   ```

3. Put the limit back in `.env` and recreate the site (`compose up -d --pull never nyolc`).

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

`nyolc-static` (nginx) serves `/audio/` and `/img/` of the site from a folder; the app image still contains
`static/`, so the site works without it. **Once it is in place, copy the files before every release**, or new
clips answer 404. `audio:pull` needs `gh` with access to the private assets repository.

```bash
(cd app && npm run audio:pull && npm run assets:pull -- img)
(cd app && npm run audio:verify && npm run assets:verify -- img)     # must pass: every file present, with its checksum
on 'mkdir -p appdata/nyolc-static/files/audio appdata/nyolc-static/files/img'
rsync -a --info=progress2 app/static/audio/ "$HOST:$STACK/appdata/nyolc-static/files/audio/"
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

If the app's router ever gets other middlewares (a sign-in, for example), give this one the same. Check, after
a few seconds: this must print a `cache-control` line, which only the file server sends:

```bash
CLIP=$(find app/static/audio/f -name '*.mp3' -printf '%f\n' | sort | head -n 1)
curl -fsS -o /dev/null -D - -r 0-99 "$SITE/audio/f/$CLIP" | grep -i cache-control
```

To go back, remove the container. Its route goes with it, and the app serves the files again:

```bash
compose rm -sf nyolc-static
on "sed -i '/\\/nyolc-static\\.yml\$/d' '$COMPOSE_FILE'"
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

## 8. Restore drill

Loads a dump into a database of its own and removes it again. The live database is not touched.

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

To load the exact copy this release was built with instead (see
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

**The release that carries importer revision 9** (issue #319) needs, in this order: the new image; the
dictionary import of section 10 from the pinned copy; this corpus import; then the restart
(`docker restart nyolc`). Until the corpus is imported every example link is only a suggestion.

**The dictionary must be the pinned copy** of section 10 (`data-wiktionary-hu-2026-10-30`, revision
`v9 sha256:d451d0aca42075ce`), not the download from kaikki.org: a link is certain only in the dictionary the
corpus was built with. If the live one is another revision, load the pinned copy first and restart the app.
The pinned
`--file` command of section 10 does nothing if that copy is already loaded.

```bash
gh release download data-tatoeba-hu-en-2026-12-28-r9 -R jaypaulb/learninghungarian-assets -D /tmp/sentences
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
