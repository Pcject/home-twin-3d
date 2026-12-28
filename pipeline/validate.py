"""Check a home's JSON contracts and the scene references used by the card."""

import argparse
import json
import math
from pathlib import Path
import re
import struct


SCHEMAS = Path(__file__).resolve().parents[1] / "schemas"
ENTITY = re.compile(r"[a-z_]+\.[a-z0-9_]+")
TARGETS = {"target", "entity_id", "device_id", "area_id", "floor_id", "label_id"}


def require(condition, path, message):
    if not condition:
        raise ValueError(f"{path} — {message}")


def read_json(path):
    try:
        return json.loads(path.read_bytes())
    except (OSError, ValueError) as error:
        raise ValueError(f"{path.name} — {error}") from error


def number(value):
    return type(value) is int or type(value) is float and math.isfinite(value)


def check_schema(value, spec, path):
    """Only the JSON Schema keywords used in schemas/*.schema.json."""
    kind = spec["type"]
    if kind == "object":
        require(isinstance(value, dict), path, "应为对象")
        require(len(value) >= spec.get("minProperties", 0), path, "属性数量不足")
        for key in spec.get("required", []):
            require(key in value, path, f"缺少 {key}")
        properties = spec.get("properties", {})
        for key, item in value.items():
            rule = properties.get(key, spec.get("additionalProperties"))
            if rule:
                check_schema(item, rule, f"{path}.{key}")
    elif kind == "array":
        require(isinstance(value, list), path, "应为数组")
        minimum, maximum = spec.get("minItems", 0), spec.get("maxItems", math.inf)
        require(minimum <= len(value) <= maximum, path, f"元素数量应在 {minimum} 到 {maximum} 之间")
        if "items" in spec:
            for index, item in enumerate(value):
                check_schema(item, spec["items"], f"{path}[{index}]")
    elif kind == "string":
        require(isinstance(value, str), path, "应为字符串")
        require(len(value) >= spec.get("minLength", 0), path, "字符串过短")
        if "pattern" in spec:
            require(re.fullmatch(spec["pattern"], value), path, f"格式不符合 {spec['pattern']}")
        if "enum" in spec:
            require(value in spec["enum"], path, f"应为 {', '.join(spec['enum'])} 之一")
    elif kind == "number":
        require(number(value), path, "应为数值")
    elif kind == "integer":
        require(type(value) is int or number(value) and value.is_integer(), path, "应为整数")
    elif kind == "boolean":
        require(isinstance(value, bool), path, "应为布尔值")
    else:
        raise ValueError(f"{path} — 不支持的 schema 类型 {kind}")


def mesh_names(path):
    """Read the GLB scene graph without decoding its vertex or texture data."""
    try:
        with path.open("rb") as stream:
            magic, version, size, length, chunk = struct.unpack("<4sIII4s", stream.read(20))
            require((magic, version, chunk) == (b"glTF", 2, b"JSON"), path.name, "需要 GLB 2.0")
            require(size == path.stat().st_size and length <= size - 20, path.name, "GLB 长度错误")
            document = json.loads(stream.read(length))
    except (OSError, struct.error, json.JSONDecodeError, UnicodeError) as error:
        raise ValueError(f"{path.name} — 无法读取 GLB 格式或文件不完整") from error
    require(isinstance(document, dict) and document.get("asset", {}).get("version") == "2.0",
            path.name, "缺少 glTF 2.0 元数据")
    for asset in document.get("images", []) + document.get("buffers", []):
        require("uri" not in asset or asset["uri"].startswith("data:"), path.name, "请将外部资源嵌入 GLB")
    meshes = document.get("meshes", [])
    names = set()
    for node in document.get("nodes", []):
        if "mesh" not in node:
            continue
        idx = node["mesh"]
        require(type(idx) is int and 0 <= idx < len(meshes), path.name, "无效的 mesh 引用")
        name = node.get("name")
        if name:
            require(name not in names, path.name, f"网格节点重名 {name}")
            require(not name.startswith("Cut_") or name[4:5] in {"N", "E", "S", "W"},
                    path.name, f"{name} 缺少剖切方向 N/E/S/W")
            names.add(name)
    require(names, path.name, "未找到命名的网格节点")
    for name in names:
        if name.endswith("_Floor_shadow"):
            require(name[:-7] in names, path.name, f"{name} 缺少对应地板 {name[:-7]}")
    return names


def local_asset(home, filename, field):
    path = (home / filename).resolve()
    require(not Path(filename).is_absolute() and path.is_relative_to(home) and path.is_file(),
            field, "请使用居所目录内已存在文件的相对路径")
    return path


def check_layout(site):
    areas, aliases = site["areas"], site.get("aliases", {})
    rooms = set(site["rooms"])
    require(len(rooms) == len(site["rooms"]), "home.rooms", "房间名称重复")
    garage = site.get("garage", {})
    generated = garage.get("room", "车库") if garage.get("enabled") else None
    for name in rooms - {site.get("allRoomLabel", "全屋"), generated}:
        require(aliases.get(name, name) in areas, "home.rooms", f"{name} 缺少对应区域或别名")
    for key, name in aliases.items():
        require(name in areas or name == generated, f"home.aliases.{key}", f"未知区域 {name}")
    for name in site.get("priorityAreas", []):
        require(name in areas, "home.priorityAreas", f"未知区域 {name}")
    for name, row in areas.items():
        field = f"home.areas.{name}"
        require(all(map(number, row[:6])), field, "坐标和偏移量应为数值")
        for box in [row[:4], *row[6:]]:
            require(isinstance(box, list) and len(box) == 4 and all(map(number, box))
                    and box[0] < box[1] and box[2] < box[3], field, "需要 [x0, x1, y0, y1] 且上下限递增")
    tags = set()
    for index, row in enumerate(site.get("fixtures", [])):
        field = f"home.fixtures[{index}]"
        require(all(isinstance(s, str) and s for s in row[:3]) and all(map(number, row[3:7]))
                and (len(row) == 7 or isinstance(row[7], dict)), field, "需要灯具标识、名称、区域、坐标和功率")
        require(row[0] not in tags, field, f"灯具 tag 重复 {row[0]}")
        tags.add(row[0])
        require(row[2] in areas, field, f"未知灯光区域 {row[2]}")


def check_devices(devices, site, meshes):
    keys, tags, bound, entities = set(), set(), set(), set()
    for index, device in enumerate(devices):
        field = f"devices.devices[{index}]"
        key = device["key"]
        require(key not in keys, field, f"key 重复 {key}")
        keys.add(key)
        require(device["room"] in site["rooms"], field + ".room", f"未知房间 {device['room']}")
        nodes = device.get("nodes", [])
        require(nodes or device.get("standalone"), field, "请指定 nodes，无模型设备设 standalone=true")
        if device["kind"] == "light":
            first = re.match(r"Light_([^_]+)", nodes[0]) if nodes else None
            tag = device.get("tag") or (first[1] if first else key)
            require(tag not in tags, field, f"灯具 tag 重复 {tag}")
            tags.add(tag)
        for name in nodes:
            require(name in meshes, field + ".nodes", f"home.glb 找不到网格节点 {name}")
            require(name not in bound, field + ".nodes", f"重复绑定 {name}")
            bound.add(name)
            if name.startswith("Light_"):
                require(device["kind"] == "light" and name.split("_")[1] == tag, field, f"灯具 tag 与 {name} 不一致")
            if name.startswith("HVAC_"):
                require(device["kind"] == "climate", field, f"{name} 应绑定到 climate 设备")
        entities.add(device["entity"])
        entities.update(s["entity"] for s in device.get("sensors", []))
        if "onButton" in device:
            entities.add(device["onButton"])
        ids = set()
        for i, preset in enumerate(device.get("controls", {}).get("presets", [])):
            loc = f"{field}.controls.presets[{i}]"
            require(preset["id"] and preset["id"] not in ids, loc, "预设 id 为空或重复")
            ids.add(preset["id"])
            require(ENTITY.fullmatch(preset["entity"]) and not preset["entity"].endswith(".all")
                    and preset["domain"] == preset["entity"].split(".")[0], loc, "请核对 domain 和 entity")
            require(not TARGETS.intersection(preset.get("data", {})), loc, "data 不得覆盖控制目标")
            require(re.fullmatch(r"[a-z0-9_]+", preset["service"]), loc, "无效的 service")
            entities.add(preset["entity"])
    for row in site.get("fixtures", []):
        require(row[0] in tags, "home.fixtures", f"未找到 tag 为 {row[0]} 的灯具设备")
    garage = site.get("garage", {})
    if garage.get("enabled"):
        for ref in ("carKey", "chargerKey"):
            if ref in garage:
                require(garage[ref] in keys, f"home.garage.{ref}", "找不到对应设备")
    return entities


def check_tour(home, tour, site):
    stations = {}
    for index, station in enumerate(tour.get("stations", [])):
        field = f"tour.stations[{index}]"
        require(station["area"] in site["rooms"], field + ".area", "未知房间")
        require(station["id"] not in stations, field + ".id", "重复机位")
        stations[station["id"]] = station["area"]
        for key in ("file", "preview"):
            if key in station:
                path = local_asset(home, station[key], field + "." + key)
                with path.open("rb") as stream:
                    require(path.suffix.lower() in {".jpg", ".jpeg"} and stream.read(3) == b"\xff\xd8\xff",
                            field + "." + key, "请提供 JPEG 全景图")
    for room, station_id in tour.get("preferred", {}).items():
        require(stations.get(station_id) == room, f"tour.preferred.{room}", "机位不存在或不属于该房间")
    for ceiling in tour.get("ceilings", []):
        if "room" in ceiling:
            require(ceiling["room"] in site["rooms"], "tour.ceilings.room", "未知房间")


def validate(home: Path) -> dict:
    home = Path(home).resolve()
    config = {}
    for name in ("home", "devices", "solar-site", "tour", "energy"):
        path = home / "config" / (name + ".json")
        value = read_json(path) if name in ("home", "devices") or path.exists() else {}
        check_schema(value, read_json(SCHEMAS / (name + ".schema.json")), path.name)
        config["solarSite" if name == "solar-site" else name] = value

    site, solar = config["home"], config["solarSite"]
    check_layout(site)
    meshes = mesh_names(home / "home.glb")
    entities = check_devices(config["devices"]["devices"], site, meshes)
    check_tour(home, config["tour"], site)
    car = site.get("garage", {}).get("customCarGlb")
    if car:
        mesh_names(local_asset(home, car, "home.garage.customCarGlb"))
    for index, window in enumerate(solar.get("windows", [])):
        require(isinstance(window[0], str) and window[1] in ("N", "S", "E", "W")
                and all(map(number, window[2:])) and window[5] < window[6],
                f"solar-site.windows[{index}]", "请核对窗名、方向 N/S/E/W、坐标和窗台窗顶高度")
    entities.update(solar[key] for key in ("weatherEntity", "cloudEntity") if key in solar)
    for person in site.get("people", []):
        entities.update(person[key] for key in ("entity", "tracker") if key in person)
    for row in config["energy"].get("meters", {}).values():
        require(isinstance(row, dict), "energy.meters", "应为实体映射")
        entities.update(row.values())
    for entity in entities:
        require(ENTITY.fullmatch(entity) and not entity.endswith(".all"), "entity", f"无效的实体 ID {entity}")

    path = home / "mock_states.json"
    if path.exists():
        states = read_json(path)
        require(isinstance(states, dict), path.name, "应为实体 ID 到状态的映射")
        for key, state in states.items():
            require(ENTITY.fullmatch(key) and isinstance(state, dict) and state.get("entity_id", key) == key
                    and isinstance(state.get("state"), str) and isinstance(state.get("attributes", {}), dict),
                    f"{path.name}.{key}", "需要对应实体的 HA 状态对象")
        missing = entities - states.keys()
        require(not missing, path.name, f"缺少模拟状态 {', '.join(sorted(missing))}")
    return config


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--home", type=Path, required=True)
    args = parser.parse_args()
    try:
        result = validate(args.home)
    except ValueError as error:
        parser.error(str(error))
    print(f"校验通过，{len(result['home']['areas'])} 个区域，{len(result['devices']['devices'])} 台设备")
