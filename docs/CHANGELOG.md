# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.3.0] - 2025-12-01

### Added

- Custom export destination: pick any folder instead of the default `outputs`.
- Batch export overwrites are avoided by appending `_2`, `_3`, … to the target folder.

### Changed

- The launcher, front end and build script are now published as source, with a
  single-command portable build.
- Repeated exports of the same project no longer collide in the output folder.

## [1.2] - 2025-11-30

### Added

- Additive, multiply and screen blend modes composited per frame, matching slot
  draw order. Multiply affects only pixels the character already painted.

## [1.1] - 2025-11-27

### Added

- Multi-project and nested-folder import: drop a folder to get a project list
  with relative paths, missing-asset warnings and per-project settings.
- Batch export across selected projects, sharing frame rate and resolution.
- Import progress can be cancelled; completed projects are kept.

## [1.0] - 2025-11-26

### Added

- Binary skeleton support (`.bytes`, including `.skel.bytes` and JSON saved with
  the `.bytes` extension), detected automatically.

## [0.9] - 2025-11-25

### Added

- First portable release: Spine JSON + Atlas in, transparent PNG frame sequence
  out, rendered through the embedded Spine Runtime for 3.8 – 4.3.
