# Changelog

All notable changes to this fork. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow the
upstream `MAJOR.MINOR.PATCH` numbers.

## [1.4.0] - 2026-12-11

### Fixed

- Android WebView no longer shows the native PLAY glyph. The decoder `<video>`
  is 1x1, hidden, muted and has no controls; nothing is painted into it.
- The startup poster is keyed by video URL, so a changed state no longer shows
  the first video's frame.
- A poster is captured as soon as the video loads instead of randomly sampling
  a frame later during playback.
- The restored poster is only applied to the requested URL (`:selected`
  marker), preventing stale frames after the automation replaces a file.
- Poster loading no longer passes a `crossOrigin` attribute; the files are
  same-origin.
- CacheStorage is pruned to `max_entries` and the poster map to 3 sharp entries.

### Added

- `install.sh` one-line installer for Home Assistant OS / Supervised.
- `haos/install.sh` with `--dry-run`, `--no-js`, `--no-videos`, `--no-yaml`,
  `--no-rest`, backups and `ha core check` validation.
- `haos/update_videos.sh`: atomic local video refresh with `curl
  --fail --location`, `If-Modified-Since`, `ftyp` validation and failure-safe
  replacement.
- Weekly automation (`haos/automation.yaml`, created by the installer through
  the REST API) that checks all 23 ids and logs failures to
  `animated_background.download`.
- Installer tests (`haos/tests/test_install.py`) and a CI workflow.
- `README.pl.md`, `NOTICE.md`, `CHANGELOG.md`.

### Changed

- Replaced the upstream README with a version that documents the fork, the
  local video pipeline and the Android first-start procedure.
- `hacs.json` now points at `dist/animated-background.js`.

## [1.3.2] - upstream

Last upstream release. The upstream code is unchanged; this version is kept as
the base for the fork.

## Earlier versions

See the upstream repository history:
<https://github.com/Villhellm/lovelace-animated-background/commits/master>.
