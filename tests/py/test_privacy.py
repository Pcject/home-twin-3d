from pathlib import Path
import subprocess
import tempfile
import unittest

from pipeline.privacy_check import scan


class PrivacyTests(unittest.TestCase):
    def setUp(self):
        workspace = tempfile.TemporaryDirectory()
        self.addCleanup(workspace.cleanup)
        self.root = Path(workspace.name)

    def test_demo_identifiers_and_placeholders(self):
        (self.root / "guide.md").write_text(
            '`light.demo_living` `person.example` "sensor.home_twin_usage_" '
            'http://127.0.0.1/ HA_TOKEN=${HA_TOKEN}', encoding="utf-8")
        self.assertEqual(scan(self.root), [])

    def test_flags_sensitive_values_without_echoing_them(self):
        path = self.root / "config.json"
        for value in ("192.168." + "2.5", "10.1." + "23.1", "172.17." + "15.1",
                      "/Users/" + "example/docs", "person." + "resident", "switch." + "desk_socket",
                      "Bearer " + "a" * 36, "eyJ" + "a" * 14 + "." + "b" * 22 + "." + "c" * 30):
            with self.subTest(kind=value[:3]):
                path.write_text(f'"{value}"', encoding="utf-8")
                findings = scan(self.root)
                self.assertTrue(findings)
                self.assertIn("config.json", findings[0])
                self.assertNotIn(value, findings[0])

    def test_assets_and_secrets(self):
        for name in ("room.jpg", "family.glb", "snapshot.json", ".env", "dashboard.txt"):
            (self.root / name).touch()
        self.assertEqual(len(scan(self.root)), 5)

    def test_force_added_private_files_still_fail(self):
        def git(*args):
            subprocess.run(["git", *args], cwd=self.root, check=True)

        git("init", "-q")
        (self.root / ".gitignore").write_text("workspace/\n", encoding="utf-8")
        private = self.root / "workspace"
        private.mkdir()
        (private / "devices.json").write_text("{}", encoding="utf-8")
        self.assertEqual(scan(self.root), [])
        git("add", "-f", "workspace/devices.json")
        self.assertIn("workspace/devices.json", scan(self.root)[0])
