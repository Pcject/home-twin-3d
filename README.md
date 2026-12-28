# Home Twin 3D

从一张户型图开始，让 Agent 带你把自己的房间、家具和设备做成一张 Home Assistant 三维卡片。没有 Home Assistant、全景相机或激光扫描也能开始。

[![走进我家的户型图，从实拍点云到三维家居，点击下载横屏演示](https://github.com/Pcject/home-twin-3d/releases/download/tour-video/home-twin-3d-cover.jpg)](https://github.com/Pcject/home-twin-3d/releases/download/tour-video/home-twin-3d-tour.mp4)

**[下载横屏演示](https://github.com/Pcject/home-twin-3d/releases/download/tour-video/home-twin-3d-tour.mp4)** · 2 分 24 秒 · 1440p · MP4 · 168 MiB · [章节与素材署名](https://github.com/Pcject/home-twin-3d/releases/tag/tour-video)

视频里可以从玄关走到书房，对照同一机位的实拍与模型，再看电脑关灯后手机如何同步。片中展示的是定制项目，部分信息已遮挡。下方可在本机运行的样板间使用虚构户型和模拟设备。

## 让 Agent 带你做第一间房

**先给一张完整户型图，指出入户门和想先做的房间。** PDF、清晰截图、纸图正拍或手绘图都可以。遮住姓名、地址和门牌。没有整屋图时，画一间房的轮廓，标出门和窗即可。

把这段话和图一起交给能读取本仓库的 Agent。

> 先读 AGENTS.md 和 skills/build-home-twin/SKILL.md。请先看户型图，告诉我哪些尺寸可用，哪里需要我确认。要补照片时，请在图上标出站位和箭头，告诉我每张要拍到什么。一次带我做一个决定，先做一间房的本地预览。等我看过预览，再决定是否接入 Home Assistant。

- **准备拍照**　看[纸图怎么拍、进屋怎么拍](docs/capture-and-recon.md)和[客厅站位示例图](docs/room-shots.svg)。先按自己家的图试拍，再决定需要补哪一面墙。
- **已有模型或扫描**　从[材料表与验收表](docs/getting-started.md)选对应一行。已有的尺寸、门向和家具位置可以直接复用。
- **准备开始搭建**　[单房间示例](docs/modeling-contract.md)含可运行的 Blender 脚本、配置、灯和第一人称机位。只用私有目录 `workspace/my-home/` 存自家资料。
- **接着上次做**　告诉 Agent 已确认的房间、私有目录和上次看到的结果。它会核对文件，先补影响下一步的缺口。

## 在本机看样板间

准备 Python 3.11+、Node.js 22+、npm、Make 和支持 WebGL 2 的浏览器。仓库带有 [Blender 源脚本](demo/build_demo_glb.py) 和导出的 [home.glb](demo/home.glb)，查看样板间无需安装 Blender。首次安装依赖需要访问 npm 或已有缓存。

```sh
make install
make demo-preview
```

在浏览器打开 `dist/demo/preview.html`。单文件包含虚构两居室、12 台模拟设备、7 个室内机位和 3 个月示例用电数据。操作只更新当前页面内存，刷新即可恢复。

1. 点「立体」，拖动旋转，滚轮或双指缩放。点房间筛选设备，点房间名旁的 × 返回全屋。
2. 点「照明」再选「客厅主灯」，试开关和调光。回到全部类别，查看南窗百叶的开度。手机上可拖动列表顶端的横条。
3. 点「漫游」或双击房间地面，切换机位、拖动环视。样板间没有住宅实拍，配置照片后才会出现对照按钮。
4. 拖动日照时间到夜间，再点时钟复位。离线演示用虚构地点的模拟正午。点左侧电表和「用电分布」，查看月、年和单项用量。

## 用自己的材料运行

每个家庭目录至少需要 `home.glb`、`config/home.json`、`config/devices.json`。设备列表可以是空数组。模拟状态单独放在 `mock_states.json`，实际发布包不会带上这份文件。先按[入门](docs/getting-started.md)准备材料。

```sh
make validate HOME_DIR=workspace/my-home
make preview HOME_DIR=workspace/my-home
make qa HOME_DIR=workspace/my-home
```

产物在 `dist/my-home/`。预览、截图和归档都可能含家庭隐私。设备默认只读。只有在明确允许对应操作后才将设备的 `controls.enabled` 设为 `true`。需上线时再看[打包、部署与回退](docs/deployment.md)。

| 需要做什么 | 指南 |
| --- | --- |
| 从零试拍、已有扫描、全景导出 | [拍摄与校准](docs/capture-and-recon.md) |
| 设置墙体剖切、灯光、漫游机位 | [模型契约](docs/modeling-contract.md) |
| 盘点设备、只读和控制、传感器优先级 | [设备与授权](docs/recipes/devices.md) |
| 设置天气、窗洞、真北与楼栋遮挡 | [日照](docs/recipes/solar-site.md) |
| 查看表计、分项和历史缺报 | [水电气](docs/recipes/energy.md) |
| 适配特殊设备 | [电视与显示器](docs/recipes/media.md) · [定时 Cover](docs/recipes/timed-cover.md) · [车库与电车](docs/recipes/garage-ev.md) |
| 调整饰面、边吊和接触阴影 | [室内精修](docs/recipes/custom-interior-finish.md) |
| 修改引擎或排查构建错误 | [代码与配置](docs/architecture.md) · [Agent 工作规则](AGENTS.md) |

建模以量房结果、提供的模型或外部重建结果为输入。项目不自动拼接相机原片、从视频重建全屋、扫描 HA、登录水电账户或安装设备集成。电视信号源、定时窗帘和历史归档等案例使用你已有的上游实体。

## 验证与发布前检查

```sh
make validate
make test
make demo-qa
make pack
make release-check
node pipeline/qa-release.mjs dist/demo
make privacy
```

- 浏览器测试使用本机 Chrome 或指定 `CHROME_PATH`，如 `CHROME_PATH=/usr/bin/chromium make demo-qa`。截图保存在输出目录。样板间还检查控制回读、日照、抽屉、用电分布。自家模型按可用功能检查基础交互，具体房间和设备需要按验收表核对。
- `qa-release.mjs` 专用于加密样板间。它在浏览器内拦截请求，模拟 HA 加载、解锁、服务和全景对照。无需运行服务器。
- 重新生成样板间用 `make demo-glb`。默认找 macOS 的 Blender.app，其他位置可用 `make demo-glb BLENDER=/path/to/blender`。自家模型请使用独立脚本。
- `make privacy` 只做规则筛查。公开前还要人工核对文件名、人物、位置、图片和模型内容。不要发布 `dist/`、私有工作目录或聊天记录。

项目采用 [MIT 许可](LICENSE)。前端使用 Three.js 和 @noble/ciphers，预览和发布包保留随附许可。esbuild 和 playwright-core 仅用于构建或测试。使用自备素材时请先确认授权范围。
