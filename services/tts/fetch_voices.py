"""Download the three Piper voices and check them. Usage: fetch_voices.py <directory>"""
import hashlib
import sys
import urllib.request
from pathlib import Path

# Pinned revision, so a rebuild gets the same files.
BASE = "https://huggingface.co/rhasspy/piper-voices/resolve/6992629d6fdfcf57cbf19cae34e747a532a390f6/hu/hu_HU"


def main(target: Path) -> None:
    target.mkdir(parents=True, exist_ok=True)
    for line in Path(__file__).with_name("voices.sha256").read_text().split("\n"):
        if not line:
            continue
        digest, name = line.split()
        path = target / name
        if not path.exists():
            voice = name.split("-")[1]
            urllib.request.urlretrieve(f"{BASE}/{voice}/medium/{name}", path)
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            path.unlink()
            sys.exit(f"checksum mismatch: {name}")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
