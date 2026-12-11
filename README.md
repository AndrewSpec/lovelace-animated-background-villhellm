# Animated Background for Home Assistant

An animated video background for Lovelace dashboards, with two fixes that matter
on tablets:

- **No giant PLAY glyph on Android.** The background video is never used as a
  visible `<video>` element, so WebView's default media UI cannot appear.
- **A poster instead of black.** The first frame of the video is rendered once,
  stored in the browser, and shown immediately on every later start. The real
  video fades in only after it is ready.

Videos live on the Home Assistant host (`/config/www/animated-background`) and
are served from `/local/...`. A weekly automation refreshes them, so the browser
does not have to download them from the internet again.

This repository is a maintained fork of
[Villhellm/lovelace-animated-background](https://github.com/Villhellm/lovelace-animated-background).
See [What changed](#what-changed-in-this-fork) below.

---

## What changed in this fork

The last upstream release (1.3.2) already had the canvas renderer and the
poster idea, but used a single localStorage key: the poster of the first video
that was ever seen. This fork fixes that and removes the remaining causes of the
PLAY glyph:

1. **Poster is keyed by video URL.** Starting the dashboard with a different
   state (or after the automation replaced a file) shows the matching poster
   instead of a random old frame.
2. **Posters are saved at start, not only in the middle of playback.** A frame
   is captured as soon as the video loads; the old random mid-video sampling is
   gone. The poster is stored with the URL and a `:selected` marker.
3. **The stored poster is only used for the video that is actually requested.**
   A mismatched poster no longer produces a stale frame, and the black floor is
   used while the correct poster is being restored.
4. **No `crossOrigin` on the poster loading.** Videos served from `/local` are
   same-origin; requesting them as CORS in `no-cors` mode was pointless noise.
5. **The native `<video>` element is 1x1, hidden, and has no controls.** On
   Android WebView a visible video element gets the built-in PLAY overlay; this
   keeps the element as a decoder only.
6. **Cache management is local.** CacheStorage entries are pruned to
   `max_entries` (default 32) and the poster map to 3 sharp entries, so the cache
   cannot grow forever.
7. **A version that says what it is.** `1.4.0`; see `CHANGELOG.md`.

Everything else - the state-based videos, `entity`, `state_url`,
`video_cache` and `transparent_panel` - works as upstream documented it.

## Requirements

- Home Assistant OS or Supervised (the installer needs `/config`).
- The **Terminal & SSH** add-on for a one-command install (recommended), or
  manual file copying.
- Android tablets work; the PLAY fix was developed against the Lenovo TB125FU
  WebView used in the living room.
- Only one Animated Background script may be loaded. If HACS installed the
  original integration/plugin, remove that resource or do not add this one.

## Install with HACS (custom repository)

[![Open your Home Assistant instance and open this repository inside HACS.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=AndrewSpec&repository=lovelace-animated-background&category=plugin)

1. Open HACS, use the three-dot menu and add
   `https://github.com/AndrewSpec/lovelace-animated-background` as a custom
   repository of category **Frontend** (Lovelace).
2. Install **Animated Background (local video fork)** and let HACS add its
   resource.
3. Run the installer with `--no-js` so it only adds the local videos, the shell
   command and the weekly refresh automation:

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/AndrewSpec/lovelace-animated-background/main/install.sh)" \
  -s -- --no-js --token "$HA_TOKEN"
```

Do not add the manual resource from the section below if HACS already added one.

## Install (recommended)

Open **Terminal & SSH** in Home Assistant and run:

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/AndrewSpec/lovelace-animated-background/main/install.sh)"
```

The installer asks for a long-lived access token so it can create the refresh
automation. Create one in **Profile > Security > Long-lived access tokens** as
an administrator (the automation API requires admin rights). It is used once
and not stored by the installer.

What it does:

1. copies `update_videos.sh` and `sources.json` to
   `/config/animated-background-haos/`;
2. copies the frontend to
   `/config/www/animated-background/animated-background.js`;
3. adds `shell_command.animated_background_update_video` to
   `configuration.yaml` (timestamped backup, `ha core check` afterwards);
4. downloads the 23 example videos;
5. creates/updates the weekly automation through the REST API.

Useful options:

| Option | Meaning |
| --- | --- |
| `--token TOKEN` | Long-lived token, non-interactive install |
| `--url URL` | Home Assistant URL (default `http://homeassistant:8123`) |
| `--no-js` | Skip the frontend copy (HACS users) |
| `--no-videos` | Do not download videos now |
| `--no-yaml` | Do not edit `configuration.yaml`; print the snippet |
| `--no-rest` | Do not create the automation automatically |
| `--skip-ha-check` | Skip `ha core check` after editing YAML |
| `--dry-run` | Show what would happen, write nothing |
| `-y` | Do not ask for confirmation |

Example non-interactive install:

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/AndrewSpec/lovelace-animated-background/main/install.sh)" \
  -s -- --token "$HA_TOKEN" --url http://192.168.1.10:8123 -y
```

The installer is idempotent: running it again does not duplicate the
`shell_command` entry or redownload videos that are already current.

## Manual installation

If you prefer to copy files yourself:

1. Put `dist/animated-background.js` in
   `/config/www/animated-background/animated-background.js`.
2. Add the resource **Settings > Dashboards > Resources**:
   `/local/animated-background/animated-background.js` as a **JavaScript
   module**.
3. Add the shell command from
   [`haos/configuration-snippet.yaml`](haos/configuration-snippet.yaml) to
   `configuration.yaml` and reload **Developer Tools > Actions >
   `shell_command.reload`**.
4. Copy `haos/update_videos.sh` and `haos/sources.json` to
   `/config/animated-background-haos/` and run
   `sh /config/animated-background-haos/update_videos.sh all`.
5. Import [`haos/automation.yaml`](haos/automation.yaml) in **Settings >
   Automations > Import**, or paste it in the raw editor.
6. Paste the `animated_background:` block from
   [`haos/lovelace.yaml`](haos/lovelace.yaml) into your dashboard's raw
   configuration (root level, not inside a view) and change `entity` to the
   entity that selects the video.

## Dashboard configuration

The configuration lives under the top-level `animated_background:` key of the
dashboard (raw configuration), not inside a view or a card. There is no
integration or backend service:

```yaml
animated_background:
  entity: weather.home
  default_url: /local/animated-background/ypy8bw9fgw1zv2b4htp2.hd.mp4
  transparent_panel: true
  video_cache:
    enabled: true
    refresh_hours: 24
    max_entries: 32
  state_url:
    clear-night: /local/animated-background/<id>.hd.mp4
    cloudy: /local/animated-background/<id>.hd.mp4
```

`entity` selects a state; `state_url` maps states to files; `default_url` is
used for unknown states. `transparent_panel: true` makes the dashboard cards
transparent so the video is visible. The block also supports the upstream
`included_users`, `views` and `groups` keys; see the upstream README for their
YAML shape. This fork does not change their meaning.

## How the local videos work

- Files are named `<video-id>.hd.mp4`, where `<video-id>` is the 20-character
  id from `haos/sources.json`.
- They are served at `/local/animated-background/<video-id>.hd.mp4`.
- `update_videos.sh` downloads with `curl --fail --location`, refuses files
  smaller than 32 bytes or without an `ftyp` box, writes to a `.part` file and
  renames it only when the content is valid. A failed refresh keeps the
  previous file, so a transient internet outage never leaves a broken
  background.
- The automation runs **every Sunday at 04:15** and checks all 23 ids. It uses
  `If-Modified-Since`, so unchanged files return 304 and are not downloaded
  again.
- To add a video, add its id to `sources.json`, run
  `sh /config/animated-background-haos/update_videos.sh <id>` and reference the
  local URL in the card.

### Why files instead of `file:` or `media_source:`

The card accepts a URL. `/local` is served by Home Assistant itself, works in
the tablet WebView without extra auth, and keeps the cache warm. A `file:`
source would need a backend service, which is exactly the slow path this fork
removes.

## Android tablet: first start and expectations

The PLAY glyph comes from the native media element. This fork removes it, but
the poster only exists after the first successful frame capture:

1. Force-stop the **Home Assistant** app (not just close it).
2. Open the dashboard and let one video play for a couple of seconds.
3. Reload. The poster should appear immediately and the video should follow.
4. If the poster is missing after clearing WebView storage, repeat step 2 once.

The first frame is rendered at up to 1920 px into a JPEG (quality 0.92, or 0.86
when the data URL exceeds 1M characters). Each poster costs roughly 80-200 kB of
localStorage; the fork keeps 3 sharp posters and 32 cached videos, so the
footprint stays bounded.

## Automation

The automation is a normal Home Assistant automation, so it is visible,
editable and traceable:

```yaml
triggers:
  - trigger: time
    at: "04:15:00"
conditions:
  - condition: time
    weekday: [sun]
actions:
  - repeat:
      for_each: [<23 ids>]
      sequence:
        - action: shell_command.animated_background_update_video
          data:
            video_id: "{{ repeat.item }}"
          response_variable: result
        - if:
            - condition: template
              value_template: "{{ result.returncode != 0 }}"
          then:
            - action: system_log.write
              ...
```

Failures are logged to **Settings > System > Logs** (logger
`animated_background.download`) and never replace a working file.

## Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| PLAY still appears | Two scripts are loaded (HACS + this one), or the app was not force-stopped. Check the Resources page. |
| Black screen on start | No poster has been captured yet; open the dashboard once and let a video play. |
| 404 for `/local/animated-background/...` | The videos were not downloaded, or `/config/www` is not `/local`. Run the downloader and check `http://<ha>:8123/local/animated-background/<id>.hd.mp4`. |
| Videos do not refresh | Check the automation trace and the Logs entry `animated_background.download`. Run the shell command manually in Developer Tools. |
| `shell_command` service not found | Reload `shell_command` or restart Home Assistant. |
| Cache grows | `video_cache.max_entries` defaults to 32; lower it if the tablet is short on storage. |

## Files

```
dist/animated-background.js          the frontend (Lovelace resource)
haos/install.sh                      installer used by install.sh
haos/update_videos.sh                local video downloader
haos/sources.json                    default id, state groups, 23 ids
haos/lovelace.yaml                   example card configuration
haos/automation.yaml                 weekly refresh automation
haos/configuration-snippet.yaml      shell_command entry
haos/tests/                          installer tests
tests/                               frontend tests (node --test)
install.sh                           one-line downloader
```

## Development

```bash
node --test tests/animated-background.test.cjs
python3 -m unittest discover -s haos/tests -v
node --check dist/animated-background.js
bash -n haos/install.sh install.sh
shellcheck haos/install.sh install.sh haos/update_videos.sh
```

The frontend is a single ES module with no build step; `dist/` is the source
that is served. Keep it that way - a build pipeline would make the one-line
install and HACS distribution harder.

## Credits and licence

- Upstream: [Villhellm/lovelace-animated-background](https://github.com/Villhellm/lovelace-animated-background).
- The upstream repository does not ship a licence file. The fork keeps the
  original credits and publishes the modified code with the author's work
  acknowledged; if you are the upstream author and want this changed, open an
  issue. See [`NOTICE.md`](NOTICE.md).
- The example videos are hosted on the flixel CDN and are not
  part of this repository; the installer downloads them at runtime.
