"""Exercise the local release CLI and the card's actual model decoder."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

from pipeline.release import verify


ROOT = Path(__file__).resolve().parents[2]


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        workspace = tempfile.TemporaryDirectory()
        self.addCleanup(workspace.cleanup)
        self.home = Path(workspace.name) / "home"
        self.out = Path(workspace.name) / "release"
        self.public = self.out / "public"
        self.dashboard = self.out / "dashboard.txt"
        shutil.copytree(ROOT / "demo/config", self.home / "config")
        shutil.copyfile(ROOT / "demo/home.glb", self.home / "home.glb")

    def pack(self):
        subprocess.run(
            [sys.executable, "-B", "pipeline/pack.py", "--home", self.home, "--out", self.out],
            cwd=ROOT, check=True, stdout=subprocess.DEVNULL,
        )
        return verify(self.out)

    def check_decoding(self, release):
        # Read credentials from the private file. Never put them in the command line or log.
        subprocess.run(["node", "--input-type=module", "-e", r"""
            import assert from 'node:assert/strict'
            import { readFileSync } from 'node:fs'
            import { decode } from './packages/card/asset.js'

            const [home, release] = process.argv.slice(1)
            const dashboard = readFileSync(release + '/dashboard.txt', 'utf8')
            const key = /^unlock: "(.+)"$/m.exec(dashboard)?.[1]
            const model = readFileSync(release + '/public/model.bin')
            const data = await decode(model, key)
            assert.deepEqual(data.home, JSON.parse(readFileSync(home + '/config/home.json')))
            assert.ok(Buffer.from(data.glb).equals(readFileSync(home + '/home.glb')))
        """, self.home, release], cwd=ROOT, check=True)

    def test_encrypted_rebuild_preserves_previous_dashboard_and_assets(self):
        first = self.pack()
        original = self.dashboard.read_bytes()
        self.assertRegex(original, rb'(?m)^unlock: "[\w-]{43}"$')
        self.assertEqual(self.dashboard.stat().st_mode & 0o077, 0)
        key = original.split(b'"')[1]
        self.assertFalse(any(key in path.read_bytes() for path in self.public.iterdir()))

        second = self.pack()
        self.assertNotEqual(first, second)
        previous = self.out / "versions" / first
        self.assertEqual(verify(previous), first)
        self.check_decoding(previous)
        self.check_decoding(self.out)
        self.dashboard.write_bytes(original)
        with self.assertRaisesRegex(ValueError, "配置不匹配"):
            verify(self.out)

    def test_plaintext_rebuild_is_idempotent(self):
        path = self.home / "config/home.json"
        site = json.loads(path.read_bytes())
        site["features"]["encryption"] = False
        path.write_text(json.dumps(site), encoding="utf-8")
        first = self.pack()
        self.assertNotIn("unlock:", self.dashboard.read_text())
        self.check_decoding(self.out)
        self.assertEqual(self.pack(), first)
        self.assertFalse((self.out / "versions").exists())

    def test_rejects_extra_and_modified_public_files(self):
        self.pack()
        extra = self.public / "preview.html"
        extra.write_text("local preview", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "清单"):
            verify(self.out)
        extra.unlink()
        with (self.public / "model.bin").open("ab") as stream:
            stream.write(b"modified")
        with self.assertRaisesRegex(ValueError, "model.bin"):
            verify(self.out)
