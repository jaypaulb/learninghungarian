# /// script
# requires-python = ">=3.12"
# dependencies = [
#   "pillow>=11",
#   "pyyaml>=6",
# ]
# ///
"""Make illustrations in the site's one style. See docs/story-authoring.md.

    uv run tools/illustrate/make.py <prompt file> [--via codex|antigravity] [--only ID ...] [--out DIR] [--mock]

The prompt file is a YAML list of {id, prompt, alt}. Pictures go to
app/static/img/<folder>/<id>.webp and into app/image-manifest.json under the bundle
named after the prompt file. With --out they go to DIR and nothing is recorded.
"""

import argparse
import hashlib
import io
import json
import os
import re
import subprocess
import sys
import tempfile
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
WIDTH = 800
MAX_BYTES = 100_000
APP = Path(__file__).resolve().parents[2] / "app"
NAME = re.compile(r"[a-z0-9][a-z0-9-]*")


def read_prompts(path: Path) -> list[dict]:
    items = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(items, list) or not items:
        raise ValueError(f"{path}: expected a list of pictures")
    seen = set()
    for item in items:
        if not isinstance(item, dict) or set(item) != {"id", "prompt", "alt"}:
            raise ValueError(f"{path}: every picture needs exactly id, prompt and alt: {item!r}")
        if not isinstance(item["id"], str) or not NAME.fullmatch(item["id"]) or item["id"] in seen:
            raise ValueError(f"{path}: bad or repeated id {item['id']!r}")
        seen.add(item["id"])
        if not all(isinstance(item[k], str) and item[k].strip() for k in ("prompt", "alt")):
            raise ValueError(f"{path}: {item['id']}: prompt and alt must be text")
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


def draw(prompt: str, via: str) -> Image.Image:
    request = (
        "Use your built-in image generation tool (no script, local model or drawing with code) "
        "to make exactly one landscape picture, about 4:3. Save it as picture.png in the current "
        "directory and change no other file. Reply with the filename. If the tool is unavailable, "
        "reply NO IMAGE TOOL and make nothing. The picture:\n\n" + STYLE + "\n\n" + prompt
    )
    with tempfile.TemporaryDirectory() as tmp:
        if via == "codex":
            command = ["codex", "exec", "--skip-git-repo-check", "-s", "workspace-write", "-o", "reply.txt", request]
        else:
            command = ["agy", "--print", request, "--dangerously-skip-permissions"]
        result = subprocess.run(command, cwd=tmp, capture_output=True, check=True, timeout=600)
        reply = (Path(tmp) / "reply.txt").read_bytes() if via == "codex" else result.stdout
        file = Path(tmp) / "picture.png"
        if not reply.strip() or b"NO IMAGE TOOL" in reply or file.is_symlink() or not file.is_file() or file.stat().st_nlink != 1:
            raise ValueError(f"{via} returned no usable picture")
        with Image.open(file, formats=["PNG"]) as image:
            return image.copy()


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
    parser.add_argument("--via", choices=("codex", "antigravity"), default="codex")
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
    for item in items:
        refuse_links(root, out / f"{item['id']}.webp")
    out.mkdir(parents=True, exist_ok=True)
    manifest_path = APP / "image-manifest.json"
    manifest = {}
    if not args.out:
        refuse_links(APP, manifest_path)
        if manifest_path.exists():
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    model = None
    failed = []
    for item in items:
        prompt = item["prompt"].strip()
        file = out / f"{item['id']}.webp"
        key = f"{args.folder}/{file.name}"
        if not args.only and manifest.get(key, {}).get("prompt") == prompt:
            print(f"{key}: unchanged, skipped")
            continue
        if args.mock:
            data = to_webp(Image.new("RGB", (1024, 768), tuple(hashlib.sha256(prompt.encode()).digest()[:3])))
        else:
            if model is None:
                tool = "codex" if args.via == "codex" else "agy"
                version = subprocess.check_output([tool, "--version"], text=True, timeout=30).strip().splitlines()[0]
                model = f"{args.via} ({version})"
            for attempt in (1, 2):
                try:
                    data = to_webp(draw(prompt, args.via))
                    break
                except (OSError, ValueError, subprocess.SubprocessError, Image.DecompressionBombError) as error:
                    print(f"{key}: attempt {attempt}: {error}", file=sys.stderr, flush=True)
            else:
                failed.append(key)
                continue
        write_file(root, file, data)
        sha256 = hashlib.sha256(data).hexdigest()
        print(f"{file}  {len(data) // 1000} kB  sha256 {sha256[:12]}", flush=True)
        if not args.out:
            entry = {"bundle": bundle, "model": model, "prompt": prompt, "seed": 0, "sha256": sha256}
            record(manifest_path, {key: entry})
    if failed:
        sys.exit("Failed pictures: " + ", ".join(failed))


if __name__ == "__main__":
    main()
