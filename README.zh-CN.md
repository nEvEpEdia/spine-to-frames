<div align="center">

# Spine → Frames

**把 Spine 动画导出成透明 PNG 序列帧，Windows 上解压即用。**

[![build](https://github.com/nEvEpEdia/spine-to-frames/actions/workflows/build.yml/badge.svg)](https://github.com/nEvEpEdia/spine-to-frames/actions/workflows/build.yml)
[![release](https://img.shields.io/github/v/release/nEvEpEdia/spine-to-frames?color=2ea44f&label=release)](https://github.com/nEvEpEdia/spine-to-frames/releases/latest)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-0078d4)](#运行要求)
[![License](https://img.shields.io/badge/license-MIT-2ea44f)](LICENSE)
[![Spine Runtime](https://img.shields.io/badge/spine%20runtime-3.8%20%7C%204.0%20%7C%204.1%20%7C%204.2%20%7C%204.3-8a63d2)](#支持的-spine-版本)
[![.NET Framework](https://img.shields.io/badge/.NET%20Framework-4.x-512bd4)](#从源码构建)
[![No dependencies](https://img.shields.io/badge/dependencies-none-lightgrey)](#运行要求)

[English](README.md) · [简体中文](README.zh-CN.md)

<img src="docs/screenshots/main.png" alt="Spine → Frames 界面" width="880">

</div>

---

一个 exe 加一个网页界面。双击运行，选中 Spine 导出目录，勾选动画，导出。
不需要装 Spine、不需要 Node.js 或 Python、不需要管理员权限，也不联网。

适用于动画到程序的交付环节：游戏客户端、spine-godot / Phaser / Pixi 之类
的管线、给美术和策划做评审预览，或者任何需要逐帧 PNG 而不是运行时骨骼的场合。

## 为什么还要一个导出工具

Spine 编辑器本身能导出序列帧，但每台机器都要装授权版，还要有人去点对话框。
这个工具面向团队里的其他人：美术、QA、构建脚本，以及那些只拿到导出好的
`.json` + `.atlas` + `.png` 的机器。

- **有 Windows 就能跑。** 启动器约 30 KB，用系统自带的 .NET Framework 编译。
- **用官方 runtime 渲染。** 画面来自 3.8 – 4.3 的官方 Spine WebGL runtime，
  蒙皮、权重、IK、混合模式都和游戏里一致。
- **按目录批量处理。** 拖入一个总目录，勾选要处理的工程一次导完。

## 功能

| | |
| --- | --- |
| **透明 PNG** | 普通 Alpha 或预乘 Alpha，默认按 Atlas 里的 `pma` 字段判断 |
| **支持 3.8 – 4.3** | 自动识别骨架声明的版本，版本冲突会在导出前拦下 |
| **逐动画独立画布** | 每段动画单独测量边界，不会共用一张过大的画布 |
| **帧率与分辨率** | 1–120 FPS（默认读骨架字段，否则 30），1–400 % 缩放 |
| **图层混合模式** | 相加、相乘、滤色，按插槽绘制顺序逐帧合成 |
| **皮肤** | 可预览、可导出任意皮肤 |
| **批量导出** | 导入目录树，多个工程共用一套设置 |
| **随时取消** | 已完成的工程结果会保留 |

## 运行要求

- Windows 10 或 11
- 支持 WebGL 的现代浏览器：Edge、Chrome、Firefox、Brave
- 使用内置 runtime 需要你自己持有
  [Spine Editor 授权](https://esotericsoftware.com/spine-editor-license)，
  见[第三方说明](THIRD-PARTY-NOTICES.md)

## 快速开始

1. 从 [Releases](../../releases/latest) 下载 `SpineToFrames-Portable_v*.zip`。
2. 解压到有写入权限的目录 —— **不要**在压缩包里直接运行。
3. 双击 `SpineToFrames.exe`，默认浏览器会打开界面。使用期间保持控制台窗口
   开着，关闭它即结束程序。

不写注册表、不装服务、不向外发数据：启动器只在 `127.0.0.1` 的随机端口上
提供界面，只有你的浏览器会连它。

手边没有 Spine 素材也可以先试：把 [`samples/demo`](samples/demo) 拖进窗口，
那是一个 MIT 许可的迷你示例（3 段动画、一张图集）。

## 使用流程

1. **导入。** 把 Spine 导出拖进窗口，选择骨骼数据（`.json` / `.bytes`），
   或者选择整个目录自动扫描多个工程。同目录下的同名 Atlas 会自动匹配，
   也可以手动指定。
2. **预览。** 点动画名在时间轴上播放，勾选要导出的动画，有皮肤的话可以先选。
3. **设置。** 帧率、导出分辨率；版本和图集透明度在「高级选项」里。
4. **导出。** 默认存到 `outputs`，也可以自选文件夹。单个和批量都会按
   `工程名/动画名/` 建子目录：

```
outputs/
└── 角色A/
    ├── idle/
    │   ├── idle_0001.png
    │   ├── idle_0002.png
    │   └── …
    └── run/
        └── run_0001.png …
```

重复导出同一个工程会自动追加 `_2`、`_3`，不会覆盖上一次的结果。

### 素材要求

| 文件 | 说明 |
| --- | --- |
| 骨骼数据 | `.json`，或 `.bytes`（二进制骨骼、`.skel.bytes`、以 `.bytes` 保存的 JSON） |
| 图集描述 | `.atlas` 或 `.atlas.txt` |
| 图集图片 | Atlas 引用的全部图片，相对路径以 Atlas 所在目录为基准 |

同一目录有多个不同名的 Atlas 时，请在界面里选中对应的那个。素材缺失的工程
会逐条标出，批量模式下默认不勾选。

### 批量导出

导入总目录后，工具会遍历子目录，把同目录下的 `名字.json` 与 `名字.atlas`
归为一个工程，并按相对路径列出。勾选工程、设一次帧率与分辨率即可导出。
失败会按工程汇总，已经完成的工程保留在磁盘上。

## 支持的 Spine 版本

| 版本 | Runtime 来源 |
| --- | --- |
| 3.8 | `spine-runtimes` 仓库 `3.8` 分支 |
| 4.0 / 4.1 / 4.2 / 4.3 | `@esotericsoftware/spine-webgl` 4.0.31 / 4.1.56 / 4.2.120 / 4.3.13 |

版本优先从 JSON 的 `skeleton.spine` 读取，二进制骨骼则读文件头里的版本字符串。
选了和素材不一致的版本时界面会直接阻止导出，而不是产出一堆错帧。

**帧采样。** 每段动画从 0 秒开始按 `1 / fps` 取样，跳过与循环起点重复的
最后一帧。骨架里的 `fps` 是 1–120 的整数时作为默认帧率，否则用 30。

**上限。** 单次最多 100,000 帧；画布不超过显卡 WebGL 限制与 8192 px 中较小的
那个。

## 常见问题

| 现象 | 处理 |
| --- | --- |
| 浏览器没自动打开 | 手动访问控制台窗口里打印的 `127.0.0.1:端口` |
| 边缘发灰或过亮 | 在「高级选项 → 图集透明度」里切预乘 / 普通 Alpha |
| 提示超出画布上限 | 降低导出分辨率（上限 8192 px 或显卡限制） |
| 杀毒软件拦截 exe | 这是个未签名的小 .NET 启动器，可加信任，或自己构建 |
| 提示无法识别 Spine 版本 | 骨架没有版本字段，在「高级选项」里手动指定 |

## 从源码构建

只需要 Windows：`build.ps1` 调用系统自带的 C# 编译器，不装 SDK。

```powershell
git clone https://github.com/nEvEpEdia/spine-to-frames.git
cd spine-to-frames
powershell -ExecutionPolicy Bypass -File .\build.ps1
```

产物：

- `dist/SpineToFrames/` —— 可直接运行的目录（`SpineToFrames.exe` + `web/`）
- `dist/SpineToFrames-Portable_v<版本>.zip` —— 发布用压缩包

同一个脚本在 GitHub Actions（`windows-latest`）上每次推送都会跑，推 `v*`
标签时自动把压缩包附加到 Release。

## 工作原理

```mermaid
flowchart LR
  subgraph local["本机"]
    exe["SpineToFrames.exe<br/>TcpListener 监听 127.0.0.1"]
    ui["浏览器界面<br/>HTML + ES Module"]
    rt["Spine Runtime<br/>WebGL 画布"]
    out[("outputs/&lt;工程&gt;<br/>&lt;动画&gt;/*.png")]
  end

  exe -- "提供界面 + 每次运行随机令牌" --> ui
  ui -- "GET /api/asset" --> exe
  ui -- "逐帧渲染" --> rt
  rt -- "canvas.toBlob('image/png')" --> ui
  ui -- "POST /api/frame" --> exe
  exe -- "先写临时目录，完成时改名" --> out
```

启动器刻意做得很小：基于 `TcpListener` 手写的 HTTP/1.1 服务（不用
`HttpListener`，因此不需要 URL ACL，也不会弹管理员授权）、注入到
`index.html` 并在每个 `/api/*` 请求上校验的随机令牌、系统原生文件对话框，
以及一个「导出全部成功后才改名就位」的临时目录 —— 取消或失败不会留下
半截文件夹。

## 目录结构

```
src/launcher/Launcher.cs   本地 HTTP 服务、文件接口、原生对话框
src/web/                   界面：index.html、app.js、renderer.js、style.css
src/web/runtime/           Spine Runtime 3.8 – 4.3 及其许可
samples/demo/              用于测试与截图的 MIT 迷你示例
build.ps1                  一条命令完成便携版构建
docs/                      更新日志、便携版说明、截图
.github/workflows/build.yml CI 构建，打标签时发布
```

## 许可

源码使用 [MIT](LICENSE)。内置 Spine Runtime 版权归 Esoteric Software LLC，
遵循 [Spine Runtimes License](https://esotericsoftware.com/spine-runtimes-license)，
详见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

Spine 是 Esoteric Software LLC 的商标。本项目与 Esoteric Software 无关，
也未获其背书。
