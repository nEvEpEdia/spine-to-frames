# samples/demo

A deliberately tiny Spine rig, used to test the tool and to produce the
screenshot in the README. It is not a character — just enough structure to
exercise parsing, preview, animation and export without any third-party art.

| File | |
| --- | --- |
| `demo.json` | Spine 4.2 skeleton: 5 bones, 3 slots, 3 animations |
| `demo.atlas.txt` | One 600×600 atlas page |
| `demo.png` | The page: ring, dot, play glyph |

Animations:

- `idle` — 2.4 s loop, the rig rocks while the glyph breathes
- `spin` — 1.6 s loop, the ring turns one full revolution
- `reveal` — 0.8 s, one-shot scale-up

Everything here (the artwork is generated with arithmetic, not drawn by hand)
is released under the same MIT license as the rest of the repository. Use it as
a template for reporting bugs: if you can reproduce an issue with this rig, it
is a tool bug and not an asset problem.
