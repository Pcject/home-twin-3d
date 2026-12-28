# 车库、车辆与充电桩

先问“你要一个车位示意、车辆电量，还是回家充电时的连线效果？” 只看电量时把电量传感器作为普通只读项即可，不需要车辆位置。显示车库连线时再接入是否在家、是否插枪和是否充电三个状态。仅用虚构值即可先演示，不需要车牌、车位照片或轨迹。

## 给单房间例子加车位

在 [单房间示例](../modeling-contract.md) 的 `config/home.json` 中更新这两个字段。保留原有标题、区域和灯具。场景会在住宅旁生成一个车位。

```json
{
  "rooms": ["全屋", "客厅", "车库"],
  "garage": {
    "enabled": true, "room": "车库",
    "carKey": "Car", "chargerKey": "Charger",
    "paintColor": "#254844"
  }
}
```

将下面两条记录追加到 `config/devices.json` 的 `devices` 数组。车和桩由程序生成，`key` 必须与上面的 `carKey`、`chargerKey` 相同。附加传感器按中文标签匹配。

```json
[
  {
    "key": "Car", "label": "车辆", "room": "车库", "kind": "status",
    "role": "vehicle", "entity": "sensor.demo_battery", "standalone": true,
    "controls": {"enabled": false},
    "sensors": [
      {"label": "车辆位置", "entity": "device_tracker.demo_car"},
      {"label": "充电枪已连接", "entity": "binary_sensor.demo_plug"},
      {"label": "正在充电", "entity": "binary_sensor.demo_charging"}
    ]
  },
  {
    "key": "Charger", "label": "充电桩", "room": "车库", "kind": "status",
    "role": "charger", "entity": "sensor.demo_charge_month", "standalone": true,
    "controls": {"enabled": false}
  }
]
```

把下列记录合入 `mock_states.json`，先试回家且已插枪充电的场景。

```json
{
  "sensor.demo_battery": {"state": "62", "attributes": {"unit_of_measurement": "%"}},
  "device_tracker.demo_car": {"state": "home"},
  "binary_sensor.demo_plug": {"state": "on"},
  "binary_sensor.demo_charging": {"state": "on"},
  "sensor.demo_charge_month": {"state": "81", "attributes": {"unit_of_measurement": "kWh"}}
}
```

## 用四次预览核对

| 模拟变化 | 预期 |
| --- | --- |
| 按原样预览 | 车辆在家，桩与车之间有充电连线。允许动效时有光点移动 |
| 只把“正在充电”改为 `off` | 插枪但没有主动充电，连线保留 |
| 继续把“充电枪已连接”改为 `off` | 车仍在家，连线消失 |
| 再把“车辆位置”改为 `not_home` | 车离开车位，桩仍显示 |

未知位置无法确认车辆实际是否入位。若另有“车位号”和 `homeBay`，只有可比对时才用于细分。同一地点有多个车位时不要把仅在家误读为精确入位。状态含义见 [车辆逻辑](../../packages/card/logic/vehicle-status.mjs)。

要换位置可设置 `garage.bayOrigin`，单位米，顺序为 Three.js 的 X、Z。`facing` 是绕竖轴旋转的角度。需要定制车型时可用 `customCarGlb` 指向家庭目录内有使用权的 GLB。先检查米制、车底接地、车头和充电线落点。[内置车模](../../packages/card/scene/garage.js) 的车窗、胎压提示等使用专用部件，外部车型不会自动获得这些绑定。
