# Story authoring

How the stories are written is added by the story packages. This page holds what exists now: the illustrations.

## Illustrations

**The style is not approved yet.** The owner checks the ten samples first
(`docs/screens/R07/samples/`, made from `tools/illustrate/r07-samples.yaml` with
`--out`, so they are not in the manifest and are never deployed). Do not illustrate
real stories before that.

Pictures are made on the workstation with FLUX.2 [klein] 4B (Apache 2.0, see
[licences.md](licences.md)) by `tools/illustrate/make.py`. The style, size and model
revision are fixed at the top of that script, and only there.

### What you need

- `uv`, and a 24 GB graphics card. Before the model, and before each part of it goes
  onto the card, the script looks at the card: while others hold more than 4 GB, it
  waits and says so. Ctrl+C stops it.
- About 16 GB of disk for the model, kept in `~/.cache/magyarul/illustrate/`. The first
  run downloads it (`HF_HOME` moves it). The four weight files are checked against the
  SHA-256 sums in `make.py` on every run.

### Making pictures

1. Write a prompt file, a YAML list. The file's name becomes the bundle name, so use
   a new name (a-z, 0-9, `-`) for each batch:

   ```yaml
   - id: cat-on-roof            # file name
     seed: 101                  # the same seed and prompt give the same picture
     alt: A cat sitting on a tiled roof under a crescent moon.
     prompt: A small orange cat sitting on a tiled rooftop at night, a crescent moon above.
   ```

   Describe the scene only. Do not ask for text, real people or brands.

2. From the repository root:

   ```bash
   uv run tools/illustrate/make.py <prompt file>
   ```

   This writes `app/static/img/stories/<id>.webp` (800 × 600, under 100 kB) and records
   each picture in `app/image-manifest.json`. `--folder exams` uses another folder.
   `--out <dir>` writes somewhere else and records nothing, for trying prompts out.

3. **Look at every picture.** Check for extra or missing limbs, garbled text and a scene
   that does not match the prompt. For a bad one, change its seed (or prompt) in the
   file and run again with `--only <id>`.

4. Upload the files and check, from `app/`:

   ```bash
   npm run assets:push -- img <bundle>
   npm run assets:verify -- img
   ```

   The pictures stay out of git, in bundles on the private assets repository, exactly
   like audio. `npm run assets:pull -- img` fetches them on another machine. A push
   replaces the bundle's archive. Never make a bundle public. Commit the prompt file
   and `app/image-manifest.json`.

### In story YAML

```yaml
illustration:
  file: stories/cat-on-roof.webp   # the key in image-manifest.json; served from /img/
  alt: A cat sitting on a tiled roof under a crescent moon.   # required
  prompt: A small orange cat sitting on a tiled rooftop at night.
  seed: 101
```

An importer checks it with
`requireIllustration(loadImageManifest(), story.illustration, context)` from
`app/scripts/image-manifest.mjs`. Like `requireAudio`, it reads only the manifest, so
the picture need not be on the machine, and it fails with the file's name when the
picture is not listed. The shape alone is `illustrationSchema` in
`content-schema.mjs`. The same seed
gives the same picture on the same card, driver and library versions; on other hardware
it can differ slightly. The manifest's checksum is what counts, so a picture that has
been approved is pulled, not remade.

### Tests

```bash
uv run --no-project --with pillow --with pyyaml python -m unittest discover -s tools/illustrate
```
