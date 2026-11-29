# 3D 贪吃蛇（Unity）

[English](README.en.md)

一个跑在立方体空间里的贪吃蛇：不只有前后左右，还能上下飞。

![菜单](docs/screenshots/menu.png)
![游戏](docs/screenshots/gameplay.png)

## 下载

Windows 64 位（解压后双击 `Snake3D.exe`，无需安装 Unity）：

| 版本 | 内容 | 下载 |
|---|---|---|
| **v1.4** | 排行榜服务端校验（防改分刷榜）、简单难度刷分修复、性能与稳定性优化 | **[下载](https://github.com/Pwn-pan/snake-3D/releases/download/v1.4/3Dsnake_v1.4.zip)**（28 MB） |
| v1.3 | 皮肤系统、牢大主题、第二人称视角、UI 半透明化 | [下载](https://github.com/Pwn-pan/snake-3D/releases/download/v1.3/3Dsnake_v1.3.zip)（28 MB） |
| v1.1 | 云端排行榜、昵称、音效音量控制 | [下载](https://github.com/Pwn-pan/snake-3D/releases/download/v1.1/3D._v11_.zip)（26 MB） |
| v1.0 | 难度与地图选择、暂停、结算界面 | [下载](https://github.com/Pwn-pan/snake-3D/releases/download/v1.0/3D._v10_.zip)（26 MB） |
| v0.9 | 首个可玩版本 | [下载](https://github.com/Pwn-pan/snake-3D/releases/download/v0.9/3D._v9_.zip)（25 MB） |

> 推荐用最新版；旧版本保留仅作记录。

## 玩法

| 操作 | 作用 |
|---|---|
| `A` / `D` | 相对当前朝向，向左 / 向右转 90° |
| `W` / `S` | 持续上升 / 下降（按 `A`/`D` 恢复平飞） |
| `Shift` | 加速（身体会高亮） |
| 鼠标左键拖动 | 自由视角下旋转镜头 |
| 滚轮 | 镜头远近 |
| `Esc` / `P` | 暂停 |
| `R` | 结束后重开 |
| `L` | 开关「层高亮」（调试用） |

规则：

- 出生在地图正中心，初始长度由难度决定（1 / 3 / 5 节）
- 身体逐节长出，吃到食物变长
- 撞墙或咬到自己 → 停住并进入宽限期（约一个移动间隔），期间转向可脱离，超时判定失败
- 达到目标分数即胜利

## 难度与地图

| 难度 | 目标分 | 初始长度 |
|---|---|---|
| 简单 | 总格数 × 20% | 1 节 |
| 普通 | 总格数 × 30% | 3 节 |
| 困难 | 总格数 × 50% | 5 节 |

| 地图 | 食物数 | 简单 / 普通 / 困难 目标分 |
|---|---|---|
| 3×3×3 | 1 | 5 / 8 / 14 |
| 5×5×5 | 2 | 25 / 38 / 62 |
| 7×7×7 | 3 | 69 / 103 / 172 |

> 目标分取 `Mathf.RoundToInt`（恰好 .5 时取偶数），所以 5×5×5 困难是 62 而不是 63。

## 特性

- **网格移动 + 平滑渲染**：逻辑每 0.5 秒走一格，视觉在格间插值，转向只在格点生效
- **身体铺满路径**：走过的每一格都有实体，拐角处额外补块，不会露缝
- **程序合成的音频**：16 秒循环 BGM（和弦 + 贝斯 + 旋律 + 打击）与全部音效都是实时合成；
  牢大主题额外附带了脸贴图、冰红茶模型与专属音效素材
- **两种镜头**：固定视角（圆形轨道跟随蛇头，蛇头始终居中）/ 自由视角（环绕地图中心）
- **光影**：实时方向光跟随相机、点光跟随蛇头、雾效、软阴影
- **层高亮**：蛇头所在水平层用半透明方块 + 外框标出，方便判断高度
- **防刷分的排行榜**：按难度 + 地图分榜，记录昵称、分数、用时；同名只保留最好成绩。
  分数由服务端重放整局自行计算，客户端改不动（详见下方）
- 设置项（音量 / 速度 / 镜头跟随速度 / 视角）用 `PlayerPrefs` 持久化

## 排行榜防刷分

排行榜不采信客户端报上来的分数——改内存就能改分数，那没什么意义。

客户端每局会记录**本局随机种子**和**每一步的方向**（每步 3 bit），
服务端用同样的种子重放整局、**自己算出真实分数**，两边对不上就拒收。
为此食物生成改用了独立的确定性随机流（不再用会被特效消耗掉的全局随机数），
这样服务端才能复现出完全相同的食物位置。

服务端还会校验轨迹是否合法、分数是否超过地图上限、用时是否够走完这些步，
并用 `runId` 防止同一局成绩重复提交。

> 部署与规则同步说明见 **[docs/排行榜部署.md](docs/排行榜部署.md)**。
> 改了游戏规则的话，客户端和服务端各有一份规则实现，必须同步——
> `tools/simcheck/` 里的工具就是用来验证两边一致的。

## 用 Unity 打开

1. 安装 **Unity 2022.3 LTS**（本项目在 2022.3.62f3c1 上开发）
2. Unity Hub → Add → 选择本仓库目录
3. **首次打开需要 1–2 分钟**（Unity 生成 `Library/` 并导入资源，属正常现象）
4. 打开 `Assets/Scenes/Game.unity`
5. 点 Play

场景里已经配好三个物体：

```
Main Camera   + CameraOrbit + LightFollowCamera + AudioListener
Directional Light
Game          + SnakeGame + MenuUI + AudioManager
```

## 打包 Windows 版

菜单栏：

```
Snake → Build Windows
```

或者命令行（关掉编辑器后执行）：

```bash
Unity.exe -batchmode -quit -projectPath "<仓库路径>" -executeMethod SnakeBuild.BuildWindows
```

输出到 `Builds/Win64/Snake3D.exe`。

执行 `Snake → Setup Scene` 可以重新生成一个配置好的场景。

## 项目结构

```
Assets/
├── Snake/
│   ├── SnakeGame.cs          核心：网格移动、碰撞、渲染、光影、层高亮
│   ├── MenuUI.cs             代码生成的 UI：菜单、难度、地图、设置、暂停、结算
│   ├── CameraOrbit.cs        固定/自由两种镜头
│   ├── LightFollowCamera.cs  方向光跟随相机
│   ├── AudioManager.cs       程序合成 BGM 与音效
│   ├── GameSettings.cs       PlayerPrefs 设置
│   ├── LeaderboardClient.cs  排行榜客户端（含本地榜）
│   ├── Skins.cs              皮肤定义与程序生成花纹
│   ├── SliderReleaseSound.cs 滑块松手试听
│   └── Sim/                  排行榜可验证性相关（规则必须与云函数保持一致）
│       ├── DeterministicRng.cs  确定性随机数（食物生成）
│       ├── SnakeSim.cs          游戏规则参考实现
│       └── TrailCodec.cs        移动轨迹编解码
├── Editor/
│   ├── SnakeBuild.cs         一键生成场景 + 打包
│   └── ShaderIncluder.cs     打包前把自写着色器加入构建（否则打包后丢失）
├── Resources/                音频与贴图素材
├── Scenes/Game.unity         可直接运行的场景
└── *.shader                  描边 / 天空 / 软阴影等自定义着色器

cloudfunctions/snake/         排行榜云函数（腾讯云开发）
├── index.js                  云函数入口：GET /top、POST /submit
├── lib/sim.js                游戏规则参考实现（服务端用）
├── lib/rng.js                确定性随机数
├── lib/trail.js              移动轨迹编解码
├── lib/validate.js           服务端校验逻辑
└── test/validate.test.js     校验逻辑单元测试

tools/simcheck/               一致性验证工具（需 dotnet SDK）
├── UnityReplica.cs           SnakeGame 行为的复刻版
├── Program.cs                生成测试用例
└── check.js                  JS 侧比对

docs/排行榜部署.md            排行榜部署与规则同步说明
```

## 许可

MIT
