# 电视、显示器和多路输入

先问“要看屏幕是否亮、正在用哪个输入，还是要在卡片里切换输入？” 前两项都能先做只读。用户若只想看开关状态，无需收集播放标题、截图或前台应用。

## 电视同时有本地、云端和 CEC 状态

请用户描述一次已发生的操作，或从已授权的只读记录中找出待机、播放、暂停三个时刻。把候选实体在同一时刻的读数并排列出来。以下是一组虚构的观察结果。

| 用户看见的情况 | 本地播放器 | 云端电视 | HDMI 设备 |
| --- | --- | --- | --- |
| 电视待机，机顶盒未关 | standby | off | playing |
| 电视内置应用播放 | playing | on | idle |
| 电视暂停 | paused | on | idle |

这组数据适合选本地播放器为主实体。机顶盒的播放状态不能证明电视亮着。若本地实体在待机时只报不可用，先问用户是否能可靠区分断网与待机。无法区分时保留不可用提示，避免一律设成 `expectedOff`。

下面是可以加入 `config/devices.json` 的一条设备记录。先以独立设备查看数据。当模型已有 `Living_Screen` 网格时，去掉 `standalone` 并加 `"nodes":["Living_Screen"]`。

```json
{
  "key": "LivingTV", "label": "电视", "room": "客厅",
  "kind": "media_player", "role": "tv",
  "entity": "media_player.demo_tv", "standalone": true,
  "controls": {"enabled": false},
  "sensors": [
    {"label": "输入源", "entity": "sensor.demo_input"},
    {"label": "当前应用", "entity": "sensor.demo_app"}
  ]
}
```

合入 `mock_states.json` 的记录如下。换成真实映射时，只保留实际存在并且用户想展示的附加实体。

```json
{
  "media_player.demo_tv": {"state": "playing", "attributes": {"source": "HDMI 1"}},
  "sensor.demo_input": {"state": "HDMI 1"},
  "sensor.demo_app": {"state": "示例播放器"}
}
```

切换主状态为 `paused`、`standby`、`unavailable`，核对播放、待机和离线提示。绑定屏幕后，[屏幕动效](../../packages/card/scene/devices-motion.js) 随主状态变化，附加传感器只显示信息。已有实体若上报应用标题或媒体标题，也会影响展示，应先确认用户的隐私偏好。

## 显示器在两台主机间切换

- 有可靠的播放器类型实体时，可用 `kind=media_player` 与 `role=monitor`。已有输入源或切换器实体可放在 `sensors`。两台主机同时在线时，只有明确的输入回读才能说明当前信号源。
- 只有功率时，按 [设备映射](devices.md) 先展示独立功率读数。主机运行、屏幕亮起和当前输入是三个不同的观察量。没有证据的字段留空。
- 如需切换输入，先检查当前主实体是否提供 `source_list` 和对应能力，再按 [设备权限](devices.md) 核对同时会出现的开关、音量等操作。不要根据模拟属性去承诺实际设备支持。无须安装监控程序或采集桌面内容。
