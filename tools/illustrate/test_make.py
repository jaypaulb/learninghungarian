# The tool without the model or the graphics card:
#   uv run --no-project --with pillow --with pyyaml python -m unittest discover -s tools/illustrate
import contextlib
import hashlib
import io
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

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

    def test_weights_are_checked(self):
        (self.dir / "vae").mkdir()
        (self.dir / "vae/w.safetensors").write_text("weights")
        good = {"vae/w.safetensors": hashlib.sha256(b"weights").hexdigest()}
        make.verify_weights(self.dir, good)
        for expected, message in (({"vae/w.safetensors": "0" * 64}, "checksum differs"), ({}, "unexpected"), ({**good, "vae/x.bin": "0"}, "missing")):
            with self.assertRaises(SystemExit) as raised:
                make.verify_weights(self.dir, expected)
            self.assertIn(message, str(raised.exception))


class FakeCard:
    """torch.cuda as far as the guard uses it: 24 GiB, some of it held by another program."""

    def __init__(self):
        self.others, self.own = 1, 0

    def mem_get_info(self):
        return (24 - self.others - self.own) * 2**30, 24 * 2**30

    def memory_reserved(self):
        return self.own * 2**30

    def empty_cache(self):
        self.own = 0


class FakeModule:
    def __init__(self, card, log, name):
        self.card, self.log, self.name, self.device = card, log, name, "cpu"
        self._hf_hook = SimpleNamespace(pre_forward=self.move)

    def move(self, module, *args, **kwargs):
        if self.device != "cuda":
            self.log.append((self.name, self.card.others))
            self.device, self.card.own = "cuda", 8

    def parameters(self):
        return iter([SimpleNamespace(device=SimpleNamespace(type=self.device))])

    def to(self, device):
        self.device = device


class CardTest(unittest.TestCase):
    def test_another_program_claims_the_card_in_the_middle_of_a_batch(self):
        card, log, waits = FakeCard(), [], []
        torch = SimpleNamespace(cuda=card)
        first, second = FakeModule(card, log, "first"), FakeModule(card, log, "second")

        def sleep(seconds):
            waits.append((first.device, second.device, card.own))
            if len(waits) == 2:
                card.others = 1  # the other program finishes

        make.guard_transfers(torch, [first, second], sleep)
        with contextlib.redirect_stderr(io.StringIO()):
            first._hf_hook.pre_forward(first)
            first._hf_hook.pre_forward(first)  # already there: nothing to check
            card.others = 19
            first._hf_hook.pre_forward(first)
            self.assertEqual(waits, [])
            second._hf_hook.pre_forward(second)
        self.assertEqual(log, [("first", 1), ("second", 1)])  # nothing moved while the card was taken
        self.assertEqual(waits, [("cpu", "cpu", 0)] * 2)  # and nothing of ours was held while waiting


if __name__ == "__main__":
    unittest.main()
