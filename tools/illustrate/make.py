# /// script
# requires-python = ">=3.12"
# dependencies = [
#   "accelerate>=1.2",
#   "diffusers==0.43.0",
#   "pillow>=11",
#   "pyyaml>=6",
#   "torch>=2.6",
#   "transformers>=5",
# ]
# ///
"""Make illustrations in the site's one style. See docs/story-authoring.md.

    uv run tools/illustrate/make.py <prompt file> [--only ID ...] [--out DIR] [--mock]

The prompt file is a YAML list of {id, prompt, alt, seed}. Pictures go to
app/static/img/<folder>/<id>.webp and into app/image-manifest.json under the bundle
named after the prompt file. With --out they go to DIR and nothing is recorded.
"""

import argparse
import hashlib
import io
import json
import os
import re
import sys
from pathlib import Path

import yaml
from PIL import Image

# The style is fixed here, and only here. Changing anything below changes every picture.
STYLE = (
    "A children's picture book illustration in a flat, warm style: simple rounded shapes, "
    "soft flat colours, gentle lighting, very little texture, clean uncluttered background. "
    "The palette is built around deep teal and warm amber, with cream and soft brown. "
    "Friendly, calm and safe for a small child. Any people are made-up, simple cartoon "
    "characters, never a real person. No text, letters, numbers, signs, logos or brands "
    "anywhere in the picture."
)
MODEL = "black-forest-labs/FLUX.2-klein-4B"  # Apache 2.0, see docs/licences.md
REVISION = "e7b7dc27f91deacad38e78976d1f2b499d76a294"
SOURCE_SIZE = (1024, 768)
WIDTH = 800
MAX_BYTES = 100_000
STEPS, GUIDANCE = 4, 1.0  # the model is distilled for these
BUSY_GIB = 4  # do not load the model while someone else holds more of the card than this

APP = Path(__file__).resolve().parents[2] / "app"
NAME = re.compile(r"[a-z0-9][a-z0-9-]*")


def read_prompts(path: Path) -> list[dict]:
    items = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(items, list) or not items:
        raise ValueError(f"{path}: expected a list of pictures")
    seen = set()
    for item in items:
        if not isinstance(item, dict) or set(item) != {"id", "prompt", "alt", "seed"}:
            raise ValueError(f"{path}: every picture needs exactly id, prompt, alt and seed: {item!r}")
        if not NAME.fullmatch(str(item["id"])) or item["id"] in seen:
            raise ValueError(f"{path}: bad or repeated id {item['id']!r}")
        seen.add(item["id"])
        if not all(isinstance(item[k], str) and item[k].strip() for k in ("prompt", "alt")):
            raise ValueError(f"{path}: {item['id']}: prompt and alt must be text")
        if type(item["seed"]) is not int or item["seed"] < 0:
            raise ValueError(f"{path}: {item['id']}: seed must be a whole number, 0 or more")
    return items


def to_webp(image: Image.Image) -> bytes:
    """800 px wide, at the best quality that stays under 100 kB."""
    small = image.convert("RGB").resize((WIDTH, round(image.height * WIDTH / image.width)), Image.LANCZOS)
    for quality in range(90, 20, -5):
        out = io.BytesIO()
        small.save(out, "WEBP", quality=quality, method=6)
        if out.tell() < MAX_BYTES:
            return out.getvalue()
    raise ValueError(f"cannot get the picture under {MAX_BYTES} bytes")


def mock_model():
    def draw(prompt: str, seed: int) -> Image.Image:
        return Image.new("RGB", SOURCE_SIZE, tuple(hashlib.sha256(f"{seed}\n{prompt}".encode()).digest()[:3]))

    return draw


def real_model():
    os.environ.setdefault("HF_HOME", str(Path.home() / ".cache/magyarul/illustrate/hf"))
    import torch
    from diffusers import Flux2KleinPipeline

    free, total = torch.cuda.mem_get_info()
    if total - free > BUSY_GIB * 2**30:
        sys.exit(f"The graphics card is busy ({(total - free) / 2**30:.1f} GiB in use). Try again later.")
    pipe = Flux2KleinPipeline.from_pretrained(MODEL, revision=REVISION, torch_dtype=torch.bfloat16)
    pipe.enable_model_cpu_offload()  # one part on the card at a time

    def draw(prompt: str, seed: int) -> Image.Image:
        # A CPU generator gives the same starting noise on any card.
        return pipe(
            prompt=prompt,
            width=SOURCE_SIZE[0],
            height=SOURCE_SIZE[1],
            num_inference_steps=STEPS,
            guidance_scale=GUIDANCE,
            generator=torch.Generator("cpu").manual_seed(seed),
        ).images[0]

    return draw


def record(manifest_path: Path, entries: dict) -> None:
    """Add to the manifest in the layout image-manifest.mjs reads: sorted, so branches merge cleanly."""
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    manifest.update(entries)
    tmp = manifest_path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(dict(sorted(manifest.items())), indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    tmp.replace(manifest_path)


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("prompts", type=Path)
    parser.add_argument("--only", nargs="+", metavar="ID", help="make just these pictures of the file")
    parser.add_argument("--folder", default="stories", help="folder under app/static/img (default: stories)")
    parser.add_argument("--out", type=Path, help="write here instead, and record nothing")
    parser.add_argument("--mock", action="store_true", help="plain colours instead of the model (tests)")
    args = parser.parse_args(argv)

    items = read_prompts(args.prompts)
    if args.only:
        unknown = set(args.only) - {i["id"] for i in items}
        if unknown:
            parser.error(f"not in the prompt file: {', '.join(sorted(unknown))}")
        items = [i for i in items if i["id"] in args.only]
    bundle = args.prompts.stem
    if not args.out and not (NAME.fullmatch(bundle) and NAME.fullmatch(args.folder)):
        parser.error("the prompt file's name and --folder may only use a-z, 0-9 and -")
    if args.mock and not args.out:
        parser.error("--mock needs --out: mock pictures must not enter the manifest")

    out = args.out or APP / "static/img" / args.folder
    out.mkdir(parents=True, exist_ok=True)
    draw = mock_model() if args.mock else real_model()
    for item in items:
        data = to_webp(draw(f"{STYLE}\n\n{item['prompt'].strip()}", item["seed"]))
        file = out / f"{item['id']}.webp"
        file.write_bytes(data)
        sha256 = hashlib.sha256(data).hexdigest()
        print(f"{file}  seed {item['seed']}  {len(data) // 1000} kB  sha256 {sha256[:12]}", flush=True)
        if not args.out:  # recorded one by one, so a stopped run leaves no unlisted picture
            entry = {"bundle": bundle, "model": f"{MODEL}@{REVISION[:8]}", "prompt": item["prompt"].strip(), "seed": item["seed"], "sha256": sha256}
            record(APP / "image-manifest.json", {f"{args.folder}/{item['id']}.webp": entry})


if __name__ == "__main__":
    main()
