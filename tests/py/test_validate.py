import json
import struct
import tempfile
import unittest
from pathlib import Path

from pipeline.validate import validate


def model(*names):
    document = {
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": list(range(len(names)))}],
        "nodes": [{"name": name, "mesh": 0} for name in names],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
        "accessors": [{"componentType": 5126, "count": 3, "type": "VEC3",
                       "min": [0, 0, 0], "max": [0, 0, 0]}],
    }
    chunk = json.dumps(document).encode()
    chunk += b' ' * (-len(chunk) % 4)
    return struct.pack("<4sIII4s", b'glTF', 2, len(chunk) + 20, len(chunk), b'JSON') + chunk


class ValidateTests(unittest.TestCase):
    def setUp(self):
        workspace = tempfile.TemporaryDirectory()
        self.addCleanup(workspace.cleanup)
        self.home = Path(workspace.name)
        (self.home / "config").mkdir()
        self.glb = self.home / "home.glb"
        self.glb.write_bytes(model("Living_Floor", "Living_Floor_shadow", "Light_Table"))
        self.site = {"title": "样板", "rooms": ["全屋", "客厅"], "areas": {"客厅": [0, 4, 0, 3]}}
        self.device = {"key": "Table", "kind": "light", "room": "客厅", "label": "台灯",
                       "entity": "light.demo_table", "nodes": ["Light_Table"]}
        self.write("home", self.site)
        self.write("devices", {"devices": [self.device]})

    def write(self, name, data):
        (self.home / "config" / (name + ".json")).write_text(json.dumps(data), encoding="utf-8")

    def test_required_documents_and_model_only_tour(self):
        config = validate(self.home)
        self.assertEqual(config["devices"]["devices"], [self.device])
        self.assertEqual([config[k] for k in ("solarSite", "tour", "energy")], [{}, {}, {}])
        self.write("devices", {"devices": []})
        self.write("tour", {"stations": [{"id": "A", "area": "客厅", "pos": [2, 1, 1.5]}]})
        self.assertEqual(validate(self.home)["tour"]["stations"][0]["id"], "A")

    def test_all_schema_documents_and_error_paths(self):
        for name, value, field in [
            ("home", {**self.site, "rooms": []}, "rooms"),
            ("devices", {"devices": [{**self.device, "kind": "lamp"}]}, "kind"),
            ("devices", {"devices": [{**self.device, "entity": "bad"}]}, "entity"),
            ("devices", {"devices": [{**self.device, "controls": {"enabled": 1}}]}, "enabled"),
            ("solar-site", {"north": True}, "north"),
            ("tour", {"stations": [{"id": "A", "area": "客厅"}]}, "pos"),
            ("energy", {"meters": {"home": {"本月用电量": 10}}}, "本月用电量"),
        ]:
            with self.subTest(name=name):
                path = self.home / "config" / (name + ".json")
                before = path.read_bytes() if path.exists() else None
                self.write(name, value)
                with self.assertRaisesRegex(ValueError, field):
                    validate(self.home)
                if before is None:
                    path.unlink()
                else:
                    path.write_bytes(before)

    def test_room_and_fixture_references(self):
        for changes, field in [
            ({"areas": {"客厅": [0, 0, 0, 3]}}, "areas"),
            ({"aliases": {"起居室": "门厅"}}, "aliases"),
            ({"fixtures": [["Table", "台灯", "书房", 2, 2, 1, 4]]}, "fixtures"),
        ]:
            with self.subTest(field=field):
                self.write("home", {**self.site, **changes})
                with self.assertRaisesRegex(ValueError, field):
                    validate(self.home)

    def test_device_bindings(self):
        for changes, field in [
            ({"room": "厨房"}, "room"),
            ({"nodes": []}, "standalone"),
            ({"nodes": ["Light_Missing"]}, "Light_Missing"),
            ({"tag": "Other"}, "tag"),
        ]:
            with self.subTest(field=field):
                self.write("devices", {"devices": [{**self.device, **changes}]})
                with self.assertRaisesRegex(ValueError, field):
                    validate(self.home)
        self.write("devices", {"devices": [self.device, self.device]})
        with self.assertRaisesRegex(ValueError, "key"):
            validate(self.home)
        self.write("devices", {"devices": [{**self.device, "nodes": [], "standalone": True}]})
        validate(self.home)

    def test_ambiguous_glb_mesh_and_truncation(self):
        for body in (model("Light_Table", "Light_Table"), model("Light_Table")[:-2], b"oops"):
            self.glb.write_bytes(body)
            with self.assertRaisesRegex(ValueError, "home.glb"):
                validate(self.home)

    def test_preset_target(self):
        preset = {"id": "night", "label": "晚间", "entity": "light.demo_table",
                  "domain": "light", "service": "turn_on"}
        for changes in [{"domain": "switch"}, {"entity": "light.all"}, {"data": {"area_id": "all"}},
                        {"data": {"entity_id": "light.demo_other"}}]:
            controls = {"enabled": True, "presets": [{**preset, **changes}]}
            self.write("devices", {"devices": [{**self.device, "controls": controls}]})
            with self.assertRaisesRegex(ValueError, "presets"):
                validate(self.home)

    def test_tour_references_and_photo_paths(self):
        station = {"id": "A", "area": "客厅", "pos": [2, 1, 1.5]}
        for tour in [
            {"stations": [station, station]},
            {"stations": [station], "preferred": {"客厅": "B"}},
            {"stations": [{**station, "file": "../outside.jpg"}]},
            {"stations": [{**station, "preview": "missing.jpg"}]},
        ]:
            self.write("tour", tour)
            with self.assertRaisesRegex(ValueError, "tour"):
                validate(self.home)
        (self.home / "room.jpg").write_text("non-image", encoding="utf-8")
        self.write("tour", {"stations": [{**station, "file": "room.jpg"}]})
        with self.assertRaisesRegex(ValueError, "JPEG"):
            validate(self.home)

    def test_mock_state_mapping(self):
        path = self.home / "mock_states.json"
        path.write_text("{}", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "light.demo_table"):
            validate(self.home)
        path.write_text(json.dumps({"light.demo_table": {"state": "unavailable"}}), encoding="utf-8")
        validate(self.home)
        self.write("energy", {"meters": {"home": {"本月用电量": "sensor.demo_month"}}})
        with self.assertRaisesRegex(ValueError, "sensor.demo_month"):
            validate(self.home)
