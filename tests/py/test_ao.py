import hashlib
from pathlib import Path
import struct
import tempfile
import unittest

from pipeline.bake_ao import lighting_for


class AmbientOcclusionTests(unittest.TestCase):
    def setUp(self):
        workspace = tempfile.TemporaryDirectory()
        self.addCleanup(workspace.cleanup)
        self.home = Path(workspace.name)
        self.path = self.home / "interior-light.bin"
        self.model = b"GLB source"
        self.data = struct.pack("<4sI32sHHIHHHHB", b"AO02", 57, hashlib.sha256(self.model).digest(),
                                1, 1, 1, 0, 1, 0, 120, 0)

    def test_lighting_is_optional_and_bound_to_the_source_glb(self):
        self.assertEqual(lighting_for(self.home, self.model), b"")
        self.path.write_bytes(self.data)
        self.assertEqual(lighting_for(self.home, self.model), self.data)
        with self.assertRaisesRegex(ValueError, "bake_ao.py"):
            lighting_for(self.home, b"changed model")

    def test_corrupt_length_magic_or_vertex_record(self):
        for body in (self.data[:10], b"AO01" + self.data[4:], self.data[:-1],
                     self.data[:50] + b"\x05\x00" + self.data[52:]):
            self.path.write_bytes(body)
            with self.assertRaisesRegex(ValueError, "interior-light.bin"):
                lighting_for(self.home, self.model)
