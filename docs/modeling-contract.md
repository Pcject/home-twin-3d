# 模型与配置如何对应

输入是一个自包含的 glTF 2.0 二进制 `home.glb`、`config/home.json` 和 `config/devices.json`。模型以米为单位。建议交互物件使用唯一、稳定、无空格的英文网格对象名，中文名称留在配置。完整两居室参考 [Blender 脚本](../demo/build_demo_glb.py) 和 [配套配置](../demo/config/)。

## 从一个房间做起

这一例含净宽 4.2 m、进深 3.6 m 的客厅，西墙留门，北面开窗，主灯只读，机位看向窗。先用它检查比例、剖切和漫游，再替换实测值。只有模型时可一并移除灯的网格、灯位和设备记录，保留空的 `devices` 数组。

**仅在新建的空目录试用。** 在仓库根目录创建 `workspace/first-room/`，将下列程序存为其中的 `build.py`。它只在脚本所在目录内输出示例文件。重新运行会更新这些输出，修改尺寸和配置时请保留自己的源文件。

```python
import json
from pathlib import Path
import bpy

root = Path(__file__).resolve().parent
(root / "config").mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)

def box(name, center, size):
    bpy.ops.mesh.primitive_cube_add(size=1, location=center)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = size

def save(name, value):
    (root / name).write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")

w, d, h = 4.2, 3.6, 2.65
box("Living_Floor", (w/2, d/2, -0.02), (w, d, 0.04))
box("Living_Floor_shadow", (w/2, d/2, -0.10), (w, d, 0.12))
box("Cut_S_Wall", (w/2, -0.05, h/2), (w, 0.1, h))
box("Cut_E_Wall", (w+0.05, d/2, h/2), (0.1, d, h))
# 西面门洞从 y=0.3 到 1.2，净高 2.1
box("Cut_W_Wall1", (-0.05, 0.15, h/2), (0.1, 0.3, h))
box("Cut_W_Wall2", (-0.05, (1.2+d)/2, h/2), (0.1, d-1.2, h))
box("Cut_W_Lintel", (-0.05, 0.75, (2.1+h)/2), (0.1, 0.9, h-2.1))
# 北窗从 x=0.9 到 3.3，离地 0.85 到 2.25
box("Cut_N_Wall1", (0.45, d+0.05, h/2), (0.9, 0.1, h))
box("Cut_N_Wall2", ((3.3+w)/2, d+0.05, h/2), (w-3.3, 0.1, h))
box("Cut_N_Wall3", (2.1, d+0.05, 0.425), (2.4, 0.1, 0.85))
box("Cut_N_Lintel", (2.1, d+0.05, (2.25+h)/2), (2.4, 0.1, h-2.25))
box("Light_Living", (w/2, d/2, h-0.05), (0.5, 0.5, 0.08))
bpy.ops.export_scene.gltf(filepath=str(root / "home.glb"), export_format="GLB", export_yup=True)

save("config/home.json", {
    "title": "单房间试作", "rooms": ["全屋", "客厅"],
    "areas": {"客厅": [0, w, 0, d]}, "interior": {"ceilingHeight": h},
    "fixtures": [["Living", "主灯", "客厅", w/2, d/2, h-0.05, 6]],
})
save("config/devices.json", {"devices": [{
    "key": "LivingLight", "label": "主灯", "room": "客厅", "kind": "light",
    "tag": "Living", "nodes": ["Light_Living"], "entity": "light.demo_living",
    "controls": {"enabled": False},
}]})
save("config/tour.json", {"stations": [{"id": "P01", "area": "客厅", "pos": [1.6, 1.1, 1.5]}]})
save("mock_states.json", {"light.demo_living": {"state": "on", "attributes": {"brightness": 180}}})
```

把下面的 `blender` 换成本机 Blender 可执行文件路径。从单独的后台进程运行，避免清空正在编辑的 Blender 场景。

```sh
blender -b --factory-startup --python-exit-code 1 -P workspace/first-room/build.py
make validate HOME_DIR=workspace/first-room
make preview HOME_DIR=workspace/first-room
```

在预览里，北面窗应在图上方，门在图左侧偏下。以机位 P01 的默认方向看，窗中心略偏右。主灯应能显示状态且没有可执行的开关。把模拟状态改为 `off` 并重新预览，可验证熄灯。模型比例与房间归属仍需现场核对。

**想离线试点灯**，在试作目录的 `config/devices.json` 里仅把虚构的 `light.demo_living` 那条记录改为 `"controls":{"enabled":true}`，再次运行 `make preview HOME_DIR=workspace/first-room`。点主灯开关，核对画面与状态一同切换。刷新会恢复模拟文件的初值。切换为真实实体前，先恢复只读并按 [设备权限](recipes/devices.md) 重新核对允许的操作。

## 坐标速查

| 数据 | 采用的坐标 | 上例 |
| --- | --- | --- |
| Blender、`fixtures`、`stations[].pos` | `[x, y, z]`，向右、图上、离地 | `[1.6, 1.1, 1.5]` |
| GLB、Three.js、`horizons[].eye` | `[x, z, -y]`，竖直轴为 Y | `[1.6, 1.5, -1.1]` |
| `home.areas` | Blender 平面 `[x0, x1, y0, y1]` | `[0, 4.2, 0, 3.6]` |
| `tour.ceilings`、日照遮挡块平面 | Three.js 的 `x0, x1, z0, z1`，上下限按小到大 | `0, 4.2, -3.6, 0` |

图上方是**户型北**。实际真北的偏差由 [日照配置](recipes/solar-site.md) 处理。Blender 导出选择 Y 向上时已经转换网格，不要再手动旋转一次。若原图用像素，先用实测米数除以同一线段的像素数得到每像素长度，再把原点平移到指定角并反转向下增长的像素纵轴。用另一段边长核对。照片透视明显时从实测尺寸重画。

## 房间与网格

- `rooms` 决定显示顺序，首项可用“全屋”。`areas` 用递增的上下限，整屋入口无需同名矩形。异形房间可用 `[0,4,0,3,0,0,[4,5,1,3]]` 表示两个相连矩形。嵌套小区域如玄关写入 `priorityAreas`。别名指向真实区域名。避免给整屋画一个覆盖所有房间的优先矩形。
- `Living_Floor` 与 `Living_Floor_shadow` 是两个独立网格。后者放在地面之下，平面范围与该块地板一致。房间归属按地板包围盒中心所在区域推断。缺少配对时还可按矩形拾取，但自动封顶依赖 `_shadow`。异形地面按矩形分块，避免包围盒穿入邻室。
- `Cut_N_`、`Cut_E_`、`Cut_S_`、`Cut_W_` 表示随相机隐藏的墙段及附着物。按镜头从哪一侧看时要让开来命名。例如 `Cut_S_Wall` 在从图下方斜看时让开。墙、门楣和踢脚线按段建，不要把四面墙合并。门窗要实际留洞。参见 [材质和吊顶](recipes/custom-interior-finish.md)。
- 设备的 `nodes` 逐字匹配导出后带 `mesh` 的节点名。一个节点只绑定一个设备。只命名集合、父级空物体或材质不能替代网格名。交互对象尽量单网格单材质，避免按材质拆成未命名的子网格。纯读数可用 `standalone:true`。
- 灯具 `Light_Living` 关联设备 `tag=Living` 与 `fixtures` 第一列。标签建议只用字母数字，同组发光网格可命名 `Light_Living_01`、`Light_Living_02`。灯位依次为标识、名称、区域、x、y、z、光照强度、可选参数。强度是渲染参数。参数 `{"kind":"strip"}` 用于灯带，`{"kind":"low"}` 用于低位灯。需要实际的发光网格，内置 Blender 灯对象不会替代设备。
- 空调 `HVAC_Living_Outlet` 和 `HVAC_Living_Return` 分别作送风与回风网格，显式放进同一 `climate` 设备的 `nodes`。窗帘拆左右片，百叶拆成 `Cover_Blind_Slat_01` 等叶片及 `Cover_Blind_Rail` 底杆。按 [设备配置](recipes/devices.md) 试开度 0、50、100。保留独立物件原点，避免活动物件带旋转或缩放的父级。

## 机位与实拍对齐

[漫游配置](../schemas/tour.schema.json) 中一个 `id` 只能出现一次。`area` 使用房间显示名。`preferred` 将房间名映射到同一房间内的首选机位。以下示例需要已存在的照片，拍摄方式见 [采集指南](capture-and-recon.md)。

```json
{
  "preferred": {"客厅": "P01"},
  "stations": [{
    "id": "P01", "area": "客厅", "label": "门边",
    "pos": [1.6, 1.1, 1.5], "yaw": 0, "pitch": -0.08,
    "rotation": [[1,0,0],[0,0,-1],[0,1,0]],
    "file": "photos/living-01.jpg"
  }]
}
```

`rotation` 的三行依次为相机的右、下、前方向，均为 Blender 坐标中的单位向量，彼此垂直。上例默认看向图上方，水平居中的全景若正对图右方，可用 `[[0,-1,0],[0,0,-1],[1,0,0]]`。校准照片与模型的相对方向时调这里。`yaw` 为初始水平角，单位度，正值转向右手侧。`pitch` 为初始仰角，单位弧度，负值向下。

## 定位校验错误

先处理报错里最前面的文件和字段。出现“找不到网格节点”时，用下列命令核对 GLB 中真正的节点名，尤其是自动附加的 `.001`。不要为通过校验把有模型的设备改成独立设备。

```sh
python3 - <<'PY'
import json, struct
with open("workspace/first-room/home.glb", "rb") as stream:
    stream.seek(12)
    length, kind = struct.unpack("<I4s", stream.read(8))
    assert kind == b"JSON"
    data = json.loads(stream.read(length))
print(*(n.get("name") for n in data["nodes"] if "mesh" in n), sep="\n")
PY
```

出现“未知房间”时，在 `rooms`、`areas`、设备和机位中统一名称。出现“缺少模拟状态”时为每个引用的实体补齐状态，无可用数据时用 `"state":"unavailable"`。校验通过后仍要检查渲染是否穿墙、朝向是否正确、点击是否命中和设备实际归属。
