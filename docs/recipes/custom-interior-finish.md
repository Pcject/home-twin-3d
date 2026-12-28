# 室内精修从哪里开始

只取用户最在意的一处，例如沙发面料、柜门纹路或窗边吊顶。请用户给一张能看出整体关系的照片，再给一张局部近照和一段可量尺寸。尽量在相同光线下拍。图纸上的颜色、现场照片里的颜色和屏幕显示可能不同，先确认材质大类与明暗关系。

## 墙、木作和织物

- 默认墙面处理见 [interior.js](../../packages/card/scene/interior.js)。材质名为 `Warm plaster`，以及去掉可选 `Cut_N_` 等前缀后以 `Wall`、`Head`、`Plinth`、`Coping`、`Lintel` 开头的普通墙段会采用统一浅色灰泥。带 `Tile` 或 `Glass` 的材质名可保留相应饰面。自定义木饰面可拆成 `Cut_N_OakPanel` 等独立网格并使用自己的材质，保留剖切方向。
- 比起把照片整面贴墙，先按实测宽度拆开柜门、明缝和踢脚线。木纹顺门板长边，用同一纹理尺度。布艺先做大转角和靠垫轮廓，再调粗糙度。只嵌入允许使用的贴图，避免照片里的固定高光和阴影叠加到日照上。
- 先检查一组物体在日间、夜间、开灯、关灯下的效果，再把相同材质用于其余房间。普通材质调整优先在私有 GLB 中完成。

## 顶面与边吊

常规平顶可用 `home.json` 中的 `interior.ceilingHeight` 及每间房的 `_shadow` 楼板范围自动生成。需要边吊时把下面的 `ceilings` 合入原有 `tour.json`，保留 `stations` 和 `preferred`。这里使用 Three.js 的 X、Z 平面，`height` 为离地米数，`drop` 为边缘下挂量。

```json
{
  "ceilings": [
    {"room": "客厅", "x0": 0, "x1": 4.2, "z0": -3.6, "z1": 0, "height": 2.65, "drop": 0.12}
  ]
}
```

指定非空列表后，[顶面生成器](../../packages/card/scene/tour-ceiling.js) 会完全采用该列表。多房间要把所有需要封顶的区域列全。上例中央高 2.65 m，边缘低 12 cm。进入机位抬头，检查顶面衔接、覆盖范围和灯具是否穿入顶板。灯带按实际长度单独建发光网格，关联 `fixtures` 的 `kind=strip`。

## 可选接触阴影

先用原始 GLB 完成预览。需要加强家具接地感并已有 [ao 可选依赖](../../pyproject.toml) 时，可从仓库根目录运行以下命令。

```sh
make bake-ao HOME_DIR=workspace/my-home
make validate HOME_DIR=workspace/my-home
make preview HOME_DIR=workspace/my-home
```

`interior-light.bin` 与本次 GLB 的节点和顶点对应。模型重导或设备网格调整后重新烘焙。若只想回到普通材质，把旧文件移出家庭目录并重新预览。不要混用其他户型或旧版本的光照文件。若提示顶点超限，将单网格拆到不超过 65535 个顶点。图集超过 2048 × 4096 时先查米制和多余的大面积几何。检查地面与柜脚交界、移动窗帘后是否留下错误阴影，以及手机上的渲染开销。
