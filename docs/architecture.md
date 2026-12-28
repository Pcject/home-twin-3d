# 代码与配置

## 哪份文件决定什么

| 文件 | 最少内容 | 使用位置 |
| --- | --- | --- |
| [home.json](../schemas/home.schema.json) | 标题、房间列表、平面区域 | [卡片入口](../packages/card/card.js)和 [Three.js 场景](../packages/card/scene/scene.js) |
| [devices.json](../schemas/devices.schema.json) | `{"devices":[]}` 即可起步 | [设备状态](../packages/card/logic/counts.mjs)、[动作白名单](../packages/card/logic/services.mjs) |
| [tour.json](../schemas/tour.schema.json) | 可选，机位与吊顶 | [漫游](../packages/card/scene/tour.js)。无机位时隐藏入口，无照片时保留模型漫游 |
| [solar-site.json](../schemas/solar-site.schema.json) | 可选，朝向、窗和遮挡物 | [日照](../packages/card/scene/solar.js)。时间轴按 HA 位置和时区计算，实时光照读取太阳和天气 |
| [energy.json](../schemas/energy.schema.json) | 可选，表计与分项映射 | [读数](../packages/card/logic/meters.mjs)与[归档](../packages/card/logic/distribution.mjs)。没有表计时隐藏侧栏 |

文件都在家庭目录的 `config/` 内。家庭目录顶层放 `home.glb` 和可选的 `interior-light.bin`、`mock_states.json`。参考[样板间](../demo/)。现有中文 UI 和费用展示以元为单位。配置中的 `locale`、`currency` 不会自动翻译界面或换算币种。

## 从素材到浏览器

1. [校验器](../pipeline/validate.py) 用标准库检查这五份 Schema 用到的规则，解析 GLB 的 JSON 块，核对房间、设备、机位、照片和模拟实体引用。它不会推断几何比例或验证物理位置。新增 Schema 关键字时应同步补充校验和反例测试。
2. [打包器](../pipeline/pack.py) 合并配置，剔除机位的原片备注，追加住宅 GLB、可选 AO02 光照和车模。模型和光照由 GLB 长度及 AO02 长度分隔。可选的 [AO 烘焙](../pipeline/bake_ao.py) 依赖 `pyproject.toml` 中的 `ao` 额外包。模型摘要变化时不能复用旧光照。
3. [预览](../pipeline/preview.py) 内嵌同一模型数据、照片和[本地模拟器](../pipeline/mock.mjs)。[发布](deployment.md) 将照片分开按需载入，按清单核对文件。正式入口 [register.js](../packages/card/register.js) 在收到配置、HA 对象并挂到页面后才加载模型和卡片代码。
4. 卡片接收 HA 状态，更新列表、分类、标记和场景。交互对象通过 `device.key` 关联。场景只报告选中对象和房间，操作由配置和当前可用能力生成，再按动作 ID 与标量值重新检查后交给 HA。真实状态由 HA 回读更新。页面卸载时中止请求，停止定时器，释放渲染器和事件监听。
5. 核对视觉效果时比较 `desktop`、`tablet`、`mobile` 三组截图，包括俯视、立体和选配的漫游。位置和遮挡需人工检查。交互脚本见 [qa.mjs](../pipeline/qa.mjs)，正式入口的离线验证见 [qa-release.mjs](../pipeline/qa-release.mjs)。

不同家庭通常只需改各自的模型和配置。若要修改通用代码，用 [测试](../tests/) 固定输入和预期，再同步对应示例与引导。
