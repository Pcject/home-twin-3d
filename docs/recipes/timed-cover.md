# 已有定时 Cover 与只有按键的设备

先确认“设备有没有位置反馈？有没有独立停止动作？HA 里已经是一个 cover 实体，还是只有开、停、关按键？” 这三个答案决定能展示的程度。

| 现状 | 可以直接做 | 还需用户决定 |
| --- | --- | --- |
| 有位置回读的窗帘或升降杆 | 绑定现有 `cover`，按回读显示位置 | 是否显示或开放开、停、关、位置滑块 |
| 已由 HA 计时估算出位置 | 复用现有实体，名称注明估测 | 停电或手动操作后如何按已有流程重新校准 |
| 只有开、停、关按钮 | 若有独立状态传感器，先作为只读设备。没有状态时可只画静态模型 | 是否另行适配上游。卡片不执行计时、不伪造位置 |
| 电动沙发已经映射成 cover | 用 `kind=sofa`，先核对收起、展开和移动中的回读 | 仅在确认现有实体能停止和方向正确后考虑控制 |

不要用动作按钮上次按下的时间冒充开合状态。判断已有计时实体是否可用时，可取用户已确认的一次完整开启与一次完整关闭的时长，分开记。比较途中停止后的实际位置和估测读数。中断后没有可靠反馈时按未知处理，避免重复下发动作来试探位置。

## 用一条模拟记录核对

将下例加入 `config/devices.json` 的 `devices` 数组。无模型先保留 `standalone`。若有独立的两片窗帘网格，改为 `"nodes":["Cover_Curtain_Left","Cover_Curtain_Right"]`，并移除 `standalone`。

```json
{
  "key": "LivingCurtain", "room": "客厅", "label": "窗帘（估测）",
  "kind": "cover", "role": "curtain", "entity": "cover.demo_curtain",
  "standalone": true, "controls": {"enabled": false}
}
```

对应的 `mock_states.json` 记录如下。

```json
{
  "cover.demo_curtain": {
    "state": "open",
    "attributes": {"current_position": 50, "supported_features": 15}
  }
}
```

这个虚构的能力值用来演示开、关、设定位置与停止。映射到 HA 时由设备上报能力。把模拟值改为 `closed` 和 0、`open` 和 100、`unavailable` 且属性为空，检查显示和模型。需要观察移动中状态时，手动提供 `opening` 或 `closing` 的模拟值，离线模拟不会还原电机行程、延迟和限位行为。

[动作生成逻辑](../../packages/card/logic/services.mjs) 对普通窗帘按能力决定可用操作。沙发则在移动中给出停止，静止时按状态给出展开或收起。若已有实体缺少这些能力，维持只读。现场动作另需对应授权，不能用页面出现按钮证明实际动作可靠。
