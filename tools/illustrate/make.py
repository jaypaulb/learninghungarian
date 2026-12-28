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
import tempfile
import time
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
BUSY_GIB = 4  # nothing goes onto the card while others hold more of it than this
# SHA-256 of the weight files at REVISION. A new revision needs new ones.
WEIGHTS = {
    "text_encoder/model-00001-of-00002.safetensors": "8c0506e7f4936fa7e26183a4fd8da4e2bdbc5990ba64ae441f965d51228f36ea",
    "text_encoder/model-00002-of-00002.safetensors": "82f2bd839378541b0557bfabaf37c7d3d637071fdcb73302dedd7cf61162ce07",
    "transformer/diffusion_pytorch_model.safetensors": "9f29f9edcfdae452a653ffb51a534ca4decd389952c225724ff3b94042612a6e",
    "vae/diffusion_pytorch_model.safetensors": "ca70d2202afe6415bdbcb8793ba8cd99fd159cfe6192381504d6c4d3036e0f04",
}
PARTS = ("text_encoder", "transformer", "vae")  # what goes onto the card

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


def wait_for_card(torch, release=lambda: None, sleep=time.sleep) -> None:
    """Return once others hold little enough of the card. What this process has reserved does not count."""
    while True:
        free, total = torch.cuda.mem_get_info()
        others = total - free - torch.cuda.memory_reserved()
        if others <= BUSY_GIB * 2**30:
            return
        release()  # hold nothing while waiting, so the other program can finish
        print(f"The graphics card is busy ({others / 2**30:.1f} GiB in use by others). Waiting...", file=sys.stderr, flush=True)
        sleep(30)


def guard_transfers(torch, modules, sleep=time.sleep) -> None:
    """Look at the card again before every move of a module onto it. Offloading does that during a batch."""

    def release():
        for module in modules:
            module.to("cpu")
        torch.cuda.empty_cache()

    for module in modules:
        hook = module._hf_hook  # accelerate calls pre_forward, which does the move

        def pre_forward(module, *args, _move=hook.pre_forward, **kwargs):
            if next(module.parameters()).device.type != "cuda":
                wait_for_card(torch, release, sleep)
            return _move(module, *args, **kwargs)

        hook.pre_forward = pre_forward


def verify_weights(folder: Path, expected: dict = WEIGHTS) -> None:
    found = {p.relative_to(folder).as_posix() for part in PARTS for p in (folder / part).glob("*") if p.suffix in (".safetensors", ".bin")}
    if found - set(expected):
        sys.exit(f"{folder}: unexpected weight files: {', '.join(sorted(found - set(expected)))}")
    for name, sha256 in expected.items():
        try:
            with open(folder / name, "rb") as file:
                actual = hashlib.file_digest(file, "sha256").hexdigest()
        except FileNotFoundError:
            sys.exit(f"{folder / name}: weight file missing")
        if actual != sha256:
            sys.exit(f"{folder / name}: checksum differs from the recorded one. Delete the file and run again.")


def real_model():
    os.environ.setdefault("HF_HOME", str(Path.home() / ".cache/magyarul/illustrate/hf"))
    import torch
    from diffusers import Flux2KleinPipeline
    from huggingface_hub import snapshot_download

    wanted = ["model_index.json", "scheduler/*", "tokenizer/*", *(f"{part}/*" for part in PARTS)]
    folder = Path(snapshot_download(MODEL, revision=REVISION, allow_patterns=wanted))
    print("Checking the weight files...", file=sys.stderr, flush=True)
    verify_weights(folder)
    wait_for_card(torch)
    pipe = Flux2KleinPipeline.from_pretrained(folder, dtype=torch.bfloat16, local_files_only=True)
    pipe.enable_model_cpu_offload()  # one part on the card at a time
    guard_transfers(torch, [getattr(pipe, part) for part in PARTS])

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


def refuse_links(root: Path, path: Path) -> None:
    """Exit if `path`, or any folder from `root` down to it, is a symbolic link."""
    for step in (path, *path.parents):
        if step.is_symlink():
            sys.exit(f"refusing to write through a symbolic link: {step}")
        if step == root:
            return


def write_file(root: Path, file: Path, data: bytes) -> None:
    """Through a new temporary file, moved into place in one step."""
    refuse_links(root, file)
    file.parent.mkdir(parents=True, exist_ok=True)
    handle, tmp = tempfile.mkstemp(dir=file.parent, suffix=".part")
    try:
        with os.fdopen(handle, "wb") as out:
            out.write(data)
        os.chmod(tmp, 0o644)  # mkstemp's 0600 would keep the file server out
        os.replace(tmp, file)
    finally:
        Path(tmp).unlink(missing_ok=True)


def record(manifest_path: Path, entries: dict) -> None:
    """Add to the manifest in the layout image-manifest.mjs reads: sorted, so branches merge cleanly."""
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    manifest.update(entries)
    text = json.dumps(dict(sorted(manifest.items())), indent=1, ensure_ascii=False) + "\n"
    write_file(manifest_path.parent, manifest_path, text.encode())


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
    root = args.out or APP / "static"
    for item in items:  # before the model is loaded
        refuse_links(root, out / f"{item['id']}.webp")
    out.mkdir(parents=True, exist_ok=True)
    draw = mock_model() if args.mock else real_model()
    for item in items:
        data = to_webp(draw(f"{STYLE}\n\n{item['prompt'].strip()}", item["seed"]))
        file = out / f"{item['id']}.webp"
        write_file(root, file, data)
        sha256 = hashlib.sha256(data).hexdigest()
        print(f"{file}  seed {item['seed']}  {len(data) // 1000} kB  sha256 {sha256[:12]}", flush=True)
        if not args.out:  # recorded one by one, so a stopped run leaves no unlisted picture
            entry = {"bundle": bundle, "model": f"{MODEL}@{REVISION[:8]}", "prompt": item["prompt"].strip(), "seed": item["seed"], "sha256": sha256}
            record(APP / "image-manifest.json", {f"{args.folder}/{item['id']}.webp": entry})


if __name__ == "__main__":
    main()
