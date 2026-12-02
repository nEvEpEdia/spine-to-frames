# Third-party notices

This project redistributes third-party software. The notices below apply to
those components; the MIT license in `LICENSE` does not.

## Spine Runtimes

- Files: `src/web/runtime/3.8.js`, `4.0.js`, `4.1.js`, `4.2.js`, `4.3.js`
- Copyright (c) 2013-2025, Esoteric Software LLC
- License: Spine Runtimes License Agreement
  (<https://esotericsoftware.com/spine-runtimes-license>)
- Full text per version: `src/web/runtime/LICENSE-3.8.txt` … `LICENSE-4.3.txt`

The runtimes are included so the tool can render `.json` / `.bytes` skeletons
without a Spine installation. Redistribution in this repository keeps the
license and copyright notice intact, as the agreement requires. **Every user of
this tool must hold their own Spine Editor license**; using the runtimes does
not grant one.

Runtime sources:

| Runtime | Origin |
| --- | --- |
| 3.8 | `EsotericSoftware/spine-runtimes`, branch `3.8` |
| 4.0 | `@esotericsoftware/spine-webgl` 4.0.31 |
| 4.1 | `@esotericsoftware/spine-webgl` 4.1.56 |
| 4.2 | `@esotericsoftware/spine-webgl` 4.2.120 |
| 4.3 | `@esotericsoftware/spine-webgl` 4.3.13 |

## .NET Framework

The launcher is compiled against the .NET Framework 4.x class library that
ships with Windows. No runtime files are redistributed here.
