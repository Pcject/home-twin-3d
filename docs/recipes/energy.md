# 先接一只表，再核对分项

先问“你想看这个月一共用了多少，还是想看每天哪些设备用得多？” 只看总量时，一个按月累计的实体就够了。没有表计也能使用房间和设备功能，可省略 `config/energy.json`。

## 只看总表

下例用家里已有的两条读数，不能用实时功率 W 或跨月累计的总示数直接替代。计量期、单位和含义应向用户确认。实体读数来自用户已有的 HA 接入，项目不会登录水电气账户。

```json
{
  "meters": {
    "home": {"本月用电量": "sensor.demo_electricity"},
    "water": {"上期用水量": "sensor.demo_water"}
  }
}
```

将下列条目合入同一家庭的 `mock_states.json`。预期为 123.4 kWh 与 4.2 吨。家庭电表按当月展示，水表展示上期，可补“上期抄表周期”。

```json
{
  "sensor.demo_electricity": {"state": "123.4", "attributes": {"unit_of_measurement": "kWh"}},
  "sensor.demo_water": {"state": "4200", "attributes": {"unit_of_measurement": "L"}}
}
```

支持的表计名和主读数键按 [实际读取逻辑](../../packages/card/logic/meters.mjs) 填写。家庭电表 `home` 和车位表 `charge` 用“本月用电量”，燃气 `gas` 用“本月累计用气”，单位 m³。水表 `water` 用“上期用水量”，升会折算为吨。费用用已有对应实体，预估金额和上期结算金额分开核对。没有费率依据时省略费用。

## 加分项和历史

1. 在 `energy.json` 添加 `"subDeviceLabels":{"living_ac":"客厅空调"}`，在 `meters.home` 增加同键 `"living_ac":"sensor.demo_ac_month"`。模拟状态要覆盖它，`attributes.month` 为家庭时区下当月的 `YYYY-MM`，`state` 为非负数字字符串。电量用 kWh，键以 `_water` 结尾时用 L，`_duration` 结尾时用 h。估算分项应标 `attributes.estimated=true`。
2. 日、月、年分布需要额外的月归档数据。已有来源时，按下例映射到 `sensor.home_twin_usage_YYYY_MM`，或用 `archivePrefix` 指定实体前缀。不能从本月总量反推出每日实测。下例是历史片段，合入模拟状态即可检查缺报。
3. 归档实体 ID、`state`、`attributes.month` 对应同一月份。每项 `v` 为该月已有合计，`d` 从一号起按天排列，值为数值，缺报留 `null`。部分缺报用 `q=partial`，手工录入用 `q=manual`，估算用 `est=true`。

```json
{
  "sensor.home_twin_usage_2025_04": {
    "state": "2025-04",
    "attributes": {
      "month": "2025-04",
      "stats": {
        "home": {"v": 12, "d": [5, null, 7], "q": "partial"},
        "living_ac": {"v": 4, "d": [1.5, null, 2.5], "q": "partial"}
      }
    }
  }
}
```

选到示例月份后核对总表 12 kWh，客厅空调 4 kWh，二号没有读数。若分项之和超过总表，优先查重复计量、车位是否已含在家庭总表、单位与结算周期。用 [样板间](../../demo/config/energy.json) 和 [归档解析逻辑](../../packages/card/logic/distribution.mjs) 对照。任何新建归档任务或写入 HA 的操作都需要对应授权。
