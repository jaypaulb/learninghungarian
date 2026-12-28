# The tool without the model or the graphics card:
#   uv run --no-project --with pillow --with pyyaml python -m unittest discover -s tools/illustrate
import contextlib
import io
import tempfile
import unittest
from pathlib import Path

from PIL import Image

import make

PROMPTS = """
- {id: cat, prompt: a cat on a roof, alt: A cat on a roof, seed: 1}
- {id: tram, prompt: a yellow tram, alt: A tram, seed: 2}
"""


class MakeTest(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.addCleanup(lambda: __import__("shutil").rmtree(self.dir))
        self.prompts = self.dir / "p.yaml"
        self.prompts.write_text(PROMPTS)

    def run_tool(self, *args):
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            make.main([str(self.prompts), *args])

    def test_same_seed_same_file_and_only(self):
        for out in ("a", "b"):
            self.run_tool("--mock", "--out", str(self.dir / out), "--only", "cat")
        self.assertEqual([p.name for p in (self.dir / "a").iterdir()], ["cat.webp"])
        self.assertEqual((self.dir / "a/cat.webp").read_bytes(), (self.dir / "b/cat.webp").read_bytes())
        self.assertEqual(Image.open(self.dir / "a/cat.webp").size, (800, 600))

    def test_busy_picture_loses_quality_to_fit(self):
        noise = Image.effect_noise((1024, 768), 14).convert("RGB")
        self.assertLess(len(make.to_webp(noise)), make.MAX_BYTES)
        with self.assertRaises(ValueError):  # pure noise cannot fit: fail, never write it too big
            make.to_webp(Image.effect_noise((1024, 768), 80).convert("RGB"))

    def test_bad_prompt_files(self):
        for bad in (
            "[]",
            "- {id: cat, prompt: x, alt: y}",
            "- {id: ../cat, prompt: x, alt: y, seed: 1}",
            "- {id: cat, prompt: x, alt: ' ', seed: 1}",
            "- {id: cat, prompt: x, alt: y, seed: true}",
            "- {id: cat, prompt: x, alt: y, seed: 1}\n- {id: cat, prompt: x, alt: y, seed: 1}",
        ):
            self.prompts.write_text(bad)
            with self.assertRaises(ValueError, msg=bad):
                make.read_prompts(self.prompts)

    def test_mock_is_never_recorded(self):
        with self.assertRaises(SystemExit):
            self.run_tool("--mock")

    def test_manifest_is_sorted_and_keeps_what_it_had(self):
        path = self.dir / "image-manifest.json"
        make.record(path, {"stories/b.webp": {"seed": 1}})
        make.record(path, {"stories/a.webp": {"seed": 2}})
        self.assertEqual(list(__import__("json").loads(path.read_text())), ["stories/a.webp", "stories/b.webp"])


if __name__ == "__main__":
    unittest.main()
