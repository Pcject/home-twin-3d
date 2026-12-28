# 本地打包、上线与回退

## 先确认需要到哪一步

只想看效果时，交付离线预览即可。打包只在本机写文件。变更真实 HA 前，核对用户授权的实例、仪表盘、资源路径、控制清单、旧版本备份以及允许的试控范围。已有明确授权就沿用。上线授权与开关真实设备的授权分别记录。

## 生成一套版本

在仓库根目录执行。以下使用已准备好的私有家庭目录。

```sh
make validate HOME_DIR=workspace/my-home
make qa HOME_DIR=workspace/my-home
make pack HOME_DIR=workspace/my-home
make release-check HOME_DIR=workspace/my-home
```

默认输出在 `dist/my-home/`，可用 `OUT_DIR` 指定其他目录。同名家庭目录要选不同输出目录。保存终端报告的版本号。

| 输出 | 用途与范围 |
| --- | --- |
| `public/` | 唯一需要放到静态资源目录的内容。含注册脚本、卡片模块、模型数据、许可和可选全景 |
| `dashboard.txt` | 私有卡片 YAML，开启加密时内含本次解锁值，仅供有权限的仪表盘使用 |
| `deploy.json` | 本地 SHA-256 清单，检查资源及私有配置是否配套 |
| `versions/<旧版本号>/` | 再次打包、版本变化时保存的上一套资源、清单和私有卡片配置 |
| `preview.html`、截图 | 未加密的本地检查资料，不要上传到静态目录 |

默认用随机密钥和 AES-256-GCM 加密模型配置、GLB 和每张实拍图。每次加密构建都会生成新的解锁值。保管好对应的 `dashboard.txt`。若明确需要明文，在 `home.json` 的 `features` 中将 `encryption` 设为 `false`。此时 `model.bin` 只有压缩，配置、模型和 JPEG 都能直接提取。切勿在配置里放 HA 密码或令牌。

**静态目录的访问边界很重要。** HA 的 [HTTP 静态文件说明](https://www.home-assistant.io/integrations/http/#hosting-files) 指出，`www/` 下经 `/local/` 访问的文件不受 HA 登录保护。能读取仪表盘配置和资源的用户也能解锁模型。请限制仪表盘可见范围和 HA 用户权限。卡片上的只读设置约束本卡片的操作，不能替代 HA 授权。

## 经授权在 HA 中安装

1. 备份现有资源列表、仪表盘配置和原资源目录。可先用独立测试视图。分配一个新的版本目录，例如 `www/home-twin/r1/`。将本次 **`public/` 的内容** 放进去，确保 `register.js` 与 `model.bin` 同级。首次创建配置目录下的 `www/` 时，按 [HA 说明](https://www.home-assistant.io/integrations/http/#hosting-files) 安排重启，先确认重启窗口。
2. 按 [HA 自定义卡片说明](https://contributors.home-assistant.io/frontend/custom-ui/card/) 添加 JavaScript 模块资源，示例 URL 为 `/local/home-twin/r1/register.js`。若原有环境使用 YAML 管理资源，按[仪表盘资源配置](https://www.home-assistant.io/dashboards/dashboards/)在既有 `resources` 数组中合并一项，字段为 `url` 和 `type: module`，然后重新加载资源。不要为本卡片改变全局资源管理模式。
3. 选择适合全宽显示的独立视图，新增手动卡片，将本版本 `dashboard.txt` 内容粘入卡片编辑器。默认类型为 `custom:home-twin-3d`。同一个页面只能注册一次同名元素。升级时替换旧模块 URL。要同时加载两个家庭，应在第二份 `home.json` 指定不同的 `cardElement` 并重新打包。
4. 整页刷新，确认无解锁报错，检查房间方向、设备归属、在线与不可用状态、日照和漫游。逐项对照 HA 中的原始实体状态。对于只读设备，确认卡片不显示动作。点击“详情与历史”会进入 HA 自身的界面。
5. 仅在有具体试控授权时，选一个低风险动作，先记录原值，执行一次，对照 HA 回读和现场结果，再按授权恢复。若回读延迟或状态不符，暂停试控，先排查实体指向和连接。把实测结果与离线测试分开记录。

## 回退与排查

- **解锁失败**　先运行 `make release-check HOME_DIR=workspace/my-home`。核对模块路径、同目录下的文件和本次生成的整份卡片 YAML。浏览器必须重新载入对应版本。请求协助时只分享脱敏错误信息。
- **发布检查失败**　核对 `public/` 是否缺文件、多文件或内容被改动。保留原目录调查，用新的 `OUT_DIR` 构建，避免覆盖。
- **模型绘制失败**　先查本机 WebGL 2 和浏览器控制台，再复跑最小样例。若重新导出 GLB，移走旧光照文件或重新烘焙。
- **需要退回**　先用 `python3 -B pipeline/release.py --release dist/my-home/versions/<旧版本号>` 检查归档。将模块 URL 指回旧版目录，必要时从归档的 `public/` 恢复资源，同步恢复该版本的卡片 YAML，刷新并重新核对。首次安装可移除新增卡片和模块，恢复备份。
- **旧资源退场**　确认没有旧仪表盘引用、回退包已妥善保存并获授权后，再从公开目录移除弃用版本。本工具不自动清理 HA 的远端文件。另行备份所需的本地归档，`make clean` 会删除整个 `dist/`。
