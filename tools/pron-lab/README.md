# Pronunciation lab

Can a computer hear whether a Hungarian sound was said right? This is the code behind [docs/pron-lab/](../../docs/pron-lab/). The scoring itself is `services/pron/judge.py`, the code of the site's own service, so what is measured is what runs. The rest is research and not part of the site.

It plays recordings to two speech models and asks, for each sound of interest, whether the expected sound fits the recording better than its likely wrong versions. Recordings of people speaking correctly must not be flagged; recordings of a different word must be.

## Run it again

Needs `uv`, `ffmpeg`, Node 24, `gh` with access to the private audio bundles, and about 8 GB of disk space. Everything runs on the processor. The graphics card is switched off in the code, and the installed `torch` cannot use one.

```bash
cd tools/pron-lab
export PRON_LAB=~/.cache/magyarul/z02 UV_PROJECT_ENVIRONMENT=~/.cache/magyarul/z02/venv
uv run pytest -p no:cacheprovider      # the scoring code
./fetch.sh                             # speech, course clips, models (6 GB)
node buy-clips.mjs $PRON_LAB/data/bought          # what the bought clips would cost
ELEVENLABS_API_KEY=... node buy-clips.mjs $PRON_LAB/data/bought --buy
uv run python lab.py choose            # pick the recordings, by their text only
uv run python lab.py listen            # both models over all of them: the slow part, 4 processes
uv run python lab.py score
uv run python lab.py report            # the tables
uv run python lab.py limits            # services/pron/limits.json, from human speech only
uv run python lab.py site              # how often the service's own rule is right
uv run python lab.py time              # seconds per clip
```

On the shared workstation, run `listen`, `score` and `time` through the host gate and with a processor limit (`systemd-run --user --scope -p CPUQuota=400% -- ...`). A stopped `listen` carries on where it was.

`buy-clips.mjs` imports the site's audio scripts, so run `scripts/dev-setup.sh` first. It refuses to spend more than 3,000 characters in all, and buys nothing it already has.

## Files

- `core.py`: vowel lengths, and what `services/pron/judge.py` has: spelling to sounds, scores and alignment. No files, no network.
- `lab.py`: the steps above.
- `report.py`: thresholds, rates and the tables.
- `pairs.json`: the word pairs. The course's own sound pairs are read from `app/content/drills`.
- `fetch.sh`, `buy-clips.mjs`: get the data.

No recording is committed. Common Voice speakers must not be identified: speaker ids are hashed, and only counts are published. ElevenLabs clips are used here only to test; their terms forbid training a model on them, and no threshold is set with them.
