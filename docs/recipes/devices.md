# 把设备放到正确位置

## 先选一盏灯

问用户“你想先在客厅看到什么？如果只看温度，我只需要一个温度实体。想看灯光随开关变化，再加主灯和它在图上的位置。第一版可以全部只读。”

已获只读授权时，在指定房间内查实体 ID、当前状态、相关属性及房间归属。无法直连时，让用户从 HA 的实体状态页复制目标实体的 ID、状态和少量属性，或给脱敏截图。不要收集令牌、完整设备注册表、定位历史、媒体标题或摄像头画面。以下均为虚构的数据。

| 房间 | 显示名 | HA 实体 | GLB 网格 | 第一版允许操作 |
| --- | --- | --- | --- | --- |
| 客厅 | 主灯 | `light.demo_living` | `Light_Living` | 只读 |
| 客厅 | 温度计 | `sensor.demo_air` | 无 | 只读 |

同名设备先按房间、已有别名和用户指认核对。两条实体都像主灯时，问“这两个是同一盏灯的云端和本地状态，还是两路照明？” 未确认时保留候选清单，避免同时绑定到同一网格或靠发指令辨认。

## 写入配置

下面可替换 [单房间示例](../modeling-contract.md) 的 `config/devices.json`，对应设备规范见 [devices.schema.json](../../schemas/devices.schema.json)。

```json
{
  "devices": [
    {
      "key": "LivingLight", "room": "客厅", "label": "主灯",
      "kind": "light", "entity": "light.demo_living",
      "nodes": ["Light_Living"], "tag": "Living",
      "controls": {"enabled": false}
    },
    {
      "key": "LivingAir", "room": "客厅", "label": "温度计",
      "kind": "status", "entity": "sensor.demo_air", "standalone": true,
      "sensors": [{"label": "室温", "entity": "sensor.demo_air"}],
      "controls": {"enabled": false}
    }
  ]
}
```

对应家庭目录顶层的 `mock_states.json` 如下。合入已有文件时保留其他设备、附加传感器、表计、人员和天气引用的模拟状态。状态值用字符串，属性中的数值保留数值类型。

```json
{
  "light.demo_living": {
    "state": "on",
    "attributes": {"brightness": 180, "supported_color_modes": ["brightness"]}
  },
  "sensor.demo_air": {
    "state": "22.8",
    "attributes": {"unit_of_measurement": "°C"}
  }
}
```

校验后重新预览。灯应显示约 71% 亮度，客厅读数为 22.8 °C，两者都没有卡片控制按钮。把主灯状态依次换为 `off`、`unavailable`、`on`，每次重新生成预览检查熄灭、不可用、恢复。仅在确认墙壁断电确实造成不可用时使用 `wallOffWhenUnavailable`，防止把真实故障显示成关灯。

## 控制权限要说清动作和对象

- 未显式配置 `controls.enabled=true` 时不生成卡片动作。启用后，按钮会随设备类型、当前状态和 HA 能力变化。示例主灯启用后可能同时有电源和亮度。若用户只允许开关且设备还支持调光，不能仅依靠 `enabled` 限定一种动作。先维持只读，和用户决定是否需要更窄的实体。
- 用下面的命令从私有目录的模拟状态列出**当前**控件，修改模拟状态再核对另一种状态下的按钮。它只读取文件并调用 `controls()`。先看 `on` 与 `off`，再看不可用、恢复和设备特有状态。配置未授权的真实设备始终维持只读。
- `controls.confirmPowerOff` 用于关闭前显示确认文案。`confirmActions` 的键对应自定义 `presets` 的 ID。预设需逐一核对目标实体、域、服务以及固定参数。不要在参数里改写目标，也不要把整屋或区域当作单台设备。确认提示不能替代权限限制。
- 本卡片的只读范围限于卡片生成的动作。HA 的实体详情、历史入口和其他仪表盘由 HA 自身权限决定。对门锁、常供电插座等，若用户连详情入口也不希望出现，就不纳入清单。上线与现场试控另见 [部署与回退](../deployment.md)。

```sh
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs'
import { controls } from './packages/card/logic/services.mjs'
const read = name => JSON.parse(readFileSync('workspace/my-home/' + name, 'utf8'))
const states = read('mock_states.json')
for (const d of read('config/devices.json').devices) {
  console.log(d.key, controls(d, states).map(x => x.label))
}
JS
```

## 其他设备的最少材料

| 设备 | 关键选择、来源与验证 |
| --- | --- |
| 室温与空调 | `status` 或 `fan` 的附加传感器标签用“室温”或“温度”。同室可用的独立读数取平均，无有效读数时取 `climate` 的 `current_temperature`。核对 `temperature` 表示设定值。空调开机后比较 `hvac_action` 的待机、制冷和制热 |
| 窗帘、百叶、晾杆 | `kind=cover` 配 `role=curtain`、`blind` 或 `airer`。核对 `current_position` 的 0 和 100 对应闭合与打开，晾杆对应下降和上升。百叶可补 `current_tilt_position`，检查方向和遮挡。若设备方向相反，先核对上游实体 |
| 电视、显示器 | 选一个可信的 `media_player` 实体作主状态，用 `role=tv` 或 `monitor`，模型绑定屏幕。已有输入源、当前应用传感器可加到 `sensors`。本地、云端、CEC 上报冲突时先比较时间和待机表现，卡片不会自动推断多来源的真实状态。预览用虚构片名 |
| 电脑 | 若主实体为插座功率，用 `kind=status` 和 `role=pc`。活动判断会把 W、mW 或 kW 换算为瓦，超过 5 W 视作开机。待机功耗也超过阈值时，改用普通读数显示，避免误判 |
| 洗烘、冰箱 | `kind=appliance` 可配 `role=washer`、`dryer`、`fridge`。先看“电源”“程序运行”“剩余时间”等状态。仅在设备本身支持软开关且已授权时，核实 `sensors[].action=power` 的开关及 `controls.idleStates`。先模拟运行中、空闲和离线 |
| 车库与充电 | 先确认是否显示车位和位置状态。启用 `home.json` 的 `garage.enabled`，将同名车库列入房间，`carKey`、`chargerKey` 对应两个独立设备的 `key`，角色用 `vehicle` 和 `charger`。车位判断依赖“车辆位置”，充电还需“充电枪已连接”“正在充电”等。只提供离家或到家状态即可，模拟数据无需车牌、轨迹或经纬度 |
| 家庭成员 | 用户需要且允许展示时再配 `home.json` 的 `people`。优先用昵称和在家状态，断线时核对显示未知。公开样例不包含真实成员 |

需要分步骤试配时，见 [电视与显示器多路输入](media.md)、[定时 Cover 与按键](timed-cover.md)、[车库与电车](garage-ev.md)。

更多组合可查 [样板间设备](../../demo/config/devices.json)、[模拟状态](../../demo/mock_states.json) 与 [实际动作生成逻辑](../../packages/card/logic/services.mjs)。只有状态、没有控制时，先检查授权、连接、实体可用性和 `supported_features` 等真实属性，别仿造能力让按钮出现。
