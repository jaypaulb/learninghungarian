# The tool without a network connection:
#   uv run --no-project --with pillow --with pyyaml python -m unittest discover -s tools/illustrate
import contextlib
import io
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image

import make

PROMPTS = """
- {id: cat, prompt: a cat on a roof, alt: A cat on a roof}
- {id: tram, prompt: a yellow tram, alt: A tram}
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

    def test_same_prompt_same_file_and_only(self):
        for out in ("a", "b"):
            self.run_tool("--mock", "--out", str(self.dir / out), "--only", "cat")
        self.assertEqual([p.name for p in (self.dir / "a").iterdir()], ["cat.webp"])
        self.assertEqual((self.dir / "a/cat.webp").read_bytes(), (self.dir / "b/cat.webp").read_bytes())
        with Image.open(self.dir / "a/cat.webp") as image:
            self.assertEqual(image.size, (800, 600))

    def test_busy_picture_loses_quality_to_fit(self):
        noise = Image.effect_noise((1024, 768), 14).convert("RGB")
        self.assertLess(len(make.to_webp(noise)), make.MAX_BYTES)
        with self.assertRaises(ValueError):  # pure noise cannot fit: fail, never write it too big
            make.to_webp(Image.effect_noise((1024, 768), 80).convert("RGB"))

    def test_bad_prompt_files(self):
        for bad in (
            "[]",
            "- {id: cat, prompt: x}",
            "- {id: ../cat, prompt: x, alt: y}",
            "- {id: cat, prompt: x, alt: ' '}",
            "- {id: cat, prompt: x, alt: y, seed: true}",
            "- {id: cat, prompt: x, alt: y}\n- {id: cat, prompt: x, alt: y}",
        ):
            self.prompts.write_text(bad)
            with self.assertRaises(ValueError, msg=bad):
                make.read_prompts(self.prompts)

    def test_mock_is_never_recorded(self):
        with self.assertRaises(SystemExit):
            self.run_tool("--mock")

    def test_manifest_matches_bundle_prompt_files(self):
        manifest = json.loads((make.APP / "image-manifest.json").read_text())
        for name, entry in manifest.items():
            with self.subTest(picture=name):
                job = Path(__file__).with_name(f"{entry['bundle']}.yaml")
                prompts = {item["id"]: item["prompt"].strip() for item in make.read_prompts(job)}
                self.assertEqual(prompts[Path(name).stem], entry["prompt"])

    def test_manifest_is_sorted_and_keeps_what_it_had(self):
        path = self.dir / "image-manifest.json"
        make.record(path, {"stories/b.webp": {}})
        make.record(path, {"stories/a.webp": {}})
        self.assertEqual(list(json.loads(path.read_text())), ["stories/a.webp", "stories/b.webp"])

    def test_symbolic_links_are_refused(self):
        keep = self.dir / "clip.mp3"
        keep.write_text("audio")
        out = self.dir / "out"
        out.mkdir()
        (out / "cat.webp").symlink_to(keep)  # an existing output file that is a link
        with self.assertRaises(SystemExit):
            self.run_tool("--mock", "--out", str(out), "--only", "cat")
        self.assertEqual(keep.read_text(), "audio")
        (self.dir / "linked").symlink_to(out)  # a link as the folder
        with self.assertRaises(SystemExit):
            self.run_tool("--mock", "--out", str(self.dir / "linked"), "--only", "tram")
        self.assertEqual(sorted(p.name for p in out.iterdir()), ["cat.webp"])

    @patch("make.subprocess.check_output", return_value="codex-cli 1.2")
    @patch("make.subprocess.run")
    def test_codex_skips_unchanged_unless_named(self, run, version):
        def generate(cmd, cwd, **kwargs):
            self.assertEqual(list(Path(cwd).iterdir()), [])
            self.assertEqual(cmd[:-1], ["codex", "exec", "--skip-git-repo-check", "-s", "workspace-write", "-o", "reply.txt"])
            scene = ["a cat on a roof", "a yellow tram", "a cat on a roof", "a green tram"][run.call_count - 1]
            self.assertTrue(cmd[-1].endswith(f"{make.STYLE}\n\n{scene}"))
            (Path(cwd) / "reply.txt").write_text("picture.png")
            Image.new("RGB", (40, 30)).save(Path(cwd) / "picture.png")

        run.side_effect = generate
        with patch.object(make, "APP", self.dir):
            self.run_tool()
            self.run_tool()
            self.assertEqual(run.call_count, 2)
            self.run_tool("--only", "cat")
            self.assertEqual(run.call_count, 3)
            self.prompts.write_text(PROMPTS.replace("yellow", "green"))
            self.run_tool()
            self.assertEqual(run.call_count, 4)
        entry = json.loads((self.dir / "image-manifest.json").read_text())["stories/cat.webp"]
        self.assertIn("codex-cli 1.2", entry["model"])
        self.assertEqual(entry["seed"], 0)

    @patch("make.subprocess.check_output", return_value="1.0")
    @patch("make.subprocess.run")
    def test_antigravity_retries_then_continues(self, run, version):
        def generate(cmd, cwd, **kwargs):
            self.assertEqual(cmd[:2], ["agy", "--print"])
            self.assertEqual(cmd[-1], "--dangerously-skip-permissions")
            if run.call_count == 1:
                raise subprocess.CalledProcessError(1, cmd)
            Image.new("RGB", (40, 30)).save(Path(cwd) / "picture.png")
            return subprocess.CompletedProcess(cmd, 0, stdout=b"" if run.call_count == 2 else b"picture.png")

        run.side_effect = generate
        with patch.object(make, "APP", self.dir), self.assertRaisesRegex(SystemExit, "cat.webp"):
            self.run_tool("--via", "antigravity")
        self.assertEqual(run.call_count, 3)
        self.assertEqual(list(json.loads((self.dir / "image-manifest.json").read_text())), ["stories/tram.webp"])


if __name__ == "__main__":
    unittest.main()
