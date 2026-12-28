# Speech recognition benchmark

```bash
tools/stt-bench/run.sh                  # small, medium, large-v3-turbo, one after another
tools/stt-bench/run.sh small            # one model
node tools/stt-bench/bench.mjs --url http://127.0.0.1:9000 --label mine   # a service you already run
node --test tools/stt-bench/compare.test.mjs
```

Needs Docker, Node 22 and about 5 GB for the models (kept in `models/`, not committed).

- `clips.json` is the fixed clip set, committed so every run measures the same audio. `make-clips.mjs` wrote it; run it again only to change the set.
- Common Voice clips are downloaded on first use into `cache/`, one at a time by row number.
- `compare.mjs` holds the comparison rules audio QA uses (`app/scripts/audio-qa.mjs`, package G10, not on `main` when this was written). That script should import it or replace it, so there is one set of rules.

Results: `docs/stt-bench/`.
