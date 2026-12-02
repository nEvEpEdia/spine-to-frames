<div align="center">

# Spine → Frames

**Turn Spine animations into transparent PNG frame sequences — on Windows, with no install.**

[![build](https://github.com/nEvEpEdia/spine-to-frames/actions/workflows/build.yml/badge.svg)](https://github.com/nEvEpEdia/spine-to-frames/actions/workflows/build.yml)
[![release](https://img.shields.io/github/v/release/nEvEpEdia/spine-to-frames?color=2ea44f&label=release)](https://github.com/nEvEpEdia/spine-to-frames/releases/latest)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-0078d4)](#requirements)
[![License](https://img.shields.io/badge/license-MIT-2ea44f)](LICENSE)
[![Spine Runtime](https://img.shields.io/badge/spine%20runtime-3.8%20%7C%204.0%20%7C%204.1%20%7C%204.2%20%7C%204.3-8a63d2)](#supported-spine-versions)
[![.NET Framework](https://img.shields.io/badge/.NET%20Framework-4.x-512bd4)](#build-from-source)
[![No dependencies](https://img.shields.io/badge/dependencies-none-lightgrey)](#requirements)

[English](README.md) · [简体中文](README.zh-CN.md)

<img src="docs/screenshots/main.png" alt="Spine to Frames interface" width="880">

</div>

---

A single executable plus a browser UI. Double-click, point it at a Spine export,
pick animations, export. No Spine installation, no Node.js, no Python, no admin
rights, no network access.

Designed for the hand-off between animation and engineering: game clients,
spine-godot / Phaser / Pixi pipelines, previews for review, or anywhere you need
per-frame PNGs instead of a runtime skeleton.

## Why another exporter

The official Spine editor can export frame sequences, but it needs a licensed
install on every machine and a person to drive the dialog. This tool is for the
rest of the team: artists, QA, build scripts and machines that only receive an
exported `.json` + `.atlas` + `.png` bundle.

- **Runs anywhere Windows does.** The launcher is ~30 KB and compiled against the
  .NET Framework that ships with Windows 10/11.
- **Renders with the real runtimes.** Frames come from the official Spine
  WebGL runtimes for 3.8 – 4.3, so meshes, weights, IK and blending match what
  the game will show.
- **Batch by folder.** Drop a folder of projects and export the selected ones in
  one go, with a per-project result you can inspect.

## Features

| | |
| --- | --- |
| **Transparent PNG output** | Straight or premultiplied alpha, detected from the atlas `pma` flag |
| **Spine 3.8 – 4.3** | Version auto-detected from the skeleton; mismatches are blocked before export |
| **Per-animation canvas** | Each animation is measured independently — no shared oversized canvas |
| **Frame rate & scale** | 1–120 FPS (default from the skeleton, else 30), 1–400 % resolution |
| **Blend modes** | Additive, multiply and screen composited in slot draw order |
| **Skins** | Preview and export any skin in the skeleton |
| **Batch export** | Import a folder tree, export many projects with shared settings |
| **Cancel anytime** | Partial results of already-finished projects are kept |

## Requirements

- Windows 10 or 11
- A modern browser with WebGL: Edge, Chrome, Firefox or Brave
- Your own [Spine Editor license](https://esotericsoftware.com/spine-editor-license)
  to use the bundled runtimes — see [third-party notices](THIRD-PARTY-NOTICES.md)

## Quick start

1. Download `SpineToFrames-Portable_v*.zip` from [Releases](../../releases/latest).
2. Extract it somewhere writable — **not** inside the archive.
3. Run `SpineToFrames.exe`. Your default browser opens the UI. Keep the console
   window open while you work; closing it stops the tool.

Nothing is installed and nothing is sent anywhere: the launcher serves the UI
from `127.0.0.1` on a random port and only your browser talks to it.

No Spine export at hand? [`samples/demo`](samples/demo) is a tiny MIT-licensed
rig (3 animations, one atlas page) you can drop into the window to try the tool.

## Usage

1. **Import.** Drag a Spine export onto the window, pick a bone file
   (`.json` / `.bytes`), or pick a folder to scan for several projects. The
   atlas is matched by name in the same folder; you can also pick it manually.
2. **Preview.** Click an animation to play it on the timeline, tick the ones you
   want, and choose a skin if the skeleton has any.
3. **Configure.** Frame rate and export scale, plus advanced options for the
   Spine version and atlas alpha handling.
4. **Export.** Keep the default `outputs` folder or choose your own. Single and
   batch exports both create `<project>/<animation>/` subfolders:

```
outputs/
└── hero/
    ├── idle/
    │   ├── idle_0001.png
    │   ├── idle_0002.png
    │   └── …
    └── run/
        └── run_0001.png …
```

Re-exporting the same project appends `_2`, `_3`, … instead of overwriting.

### Asset requirements

| File | Notes |
| --- | --- |
| Skeleton | `.json`, or `.bytes` (binary skeleton, `.skel.bytes`, or JSON saved with a `.bytes` extension) |
| Atlas | `.atlas` or `.atlas.txt` |
| Images | Every page referenced by the atlas, resolved relative to the atlas folder |

If a folder holds several differently named atlases, pick the right one in the
UI. Missing assets are reported per project and that project stays unchecked in
batch mode.

### Batch mode

Importing a folder walks its subfolders, groups each `name.json` + `name.atlas`
pair into a project, and lists them with relative paths. Select the projects,
set frame rate and scale once, and export. Failures are collected per project;
everything that finished stays on disk.

## Supported Spine versions

| Version | Runtime source |
| --- | --- |
| 3.8 | `spine-runtimes`, branch `3.8` |
| 4.0 / 4.1 / 4.2 / 4.3 | `@esotericsoftware/spine-webgl` 4.0.31 / 4.1.56 / 4.2.120 / 4.3.13 |

The version is read from `skeleton.spine` in JSON exports, or from the version
string at the head of a binary skeleton. Choosing a version that conflicts with
the asset is blocked in the UI rather than producing broken frames.

**Frame sampling.** Each animation starts at 0 s and is sampled at `1 / fps`,
skipping the loop-closing duplicate frame. The default frame rate comes from the
skeleton's `fps` field when it is an integer in 1–120, otherwise 30.

**Limits.** 100,000 frames per run. The canvas may not exceed the smaller of the
GPU's WebGL limit and 8192 px per side.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Browser did not open | Open the `127.0.0.1:port` address printed in the console window |
| Edges look grey or too bright | Switch *Advanced → Atlas alpha* between premultiplied and straight |
| “超出画布上限” / canvas too large | Lower the export scale; the limit is 8192 px or the GPU limit |
| Antivirus flags the exe | It is a small unsigned .NET launcher; allow it, or build it yourself |
| `无法识别 Spine 版本` | The skeleton has no version field — set the version in *Advanced* |

## Build from source

You need nothing but Windows: the build uses the C# compiler that ships with the
.NET Framework, invoked by `build.ps1`.

```powershell
git clone https://github.com/nEvEpEdia/spine-to-frames.git
cd spine-to-frames
powershell -ExecutionPolicy Bypass -File .\build.ps1
```

Output:

- `dist/SpineToFrames/` — runnable folder (`SpineToFrames.exe` + `web/`)
- `dist/SpineToFrames-Portable_v<version>.zip` — release archive

The same script runs on GitHub Actions (`windows-latest`) for every push, and
publishes the archive automatically when a `v*` tag is pushed.

## How it works

```mermaid
flowchart LR
  subgraph local["your machine"]
    exe["SpineToFrames.exe<br/>TcpListener on 127.0.0.1"]
    ui["Browser UI<br/>HTML + ES modules"]
    rt["Spine Runtime<br/>WebGL canvas"]
    out[("outputs/&lt;project&gt;<br/>&lt;animation&gt;/*.png")]
  end

  exe -- "serves UI + per-run token" --> ui
  ui -- "GET /api/asset" --> exe
  ui -- "renders each frame" --> rt
  rt -- "canvas.toBlob('image/png')" --> ui
  ui -- "POST /api/frame" --> exe
  exe -- "temp tree, renamed on finish" --> out
```

The launcher is deliberately tiny: a hand-rolled HTTP/1.1 server over a
`TcpListener` (no `HttpListener`, so no URL ACL and no admin prompt), a per-run
token injected into `index.html` and required on every `/api/*` call, native
file dialogs for picking, and a temp directory that is renamed into place only
when the export finishes — a cancelled or failed run leaves no half-written
folder behind.

## Project layout

```
src/launcher/Launcher.cs   local HTTP host, file API, native pickers
src/web/                   UI: index.html, app.js, renderer.js, style.css
src/web/runtime/           Spine Runtimes 3.8 – 4.3 with their licenses
samples/demo/              tiny MIT-licensed rig for testing and screenshots
build.ps1                  one-command portable build
docs/                      changelog, portable readme, screenshots
.github/workflows/build.yml CI build + release on tags
```

## License

Source code: [MIT](LICENSE). Bundled Spine Runtimes: Esoteric Software's
[Spine Runtimes License](https://esotericsoftware.com/spine-runtimes-license),
see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

Spine is a trademark of Esoteric Software LLC. This project is not affiliated
with or endorsed by Esoteric Software.
