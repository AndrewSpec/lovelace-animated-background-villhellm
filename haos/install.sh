#!/usr/bin/env bash
# Animated Background - Home Assistant installer.
#
# Installs the frontend, the local video refresh script, the shell_command
# entry and the weekly automation. Safe to run again; it only changes what is
# missing and keeps timestamped backups of configuration.yaml.
#
# Run inside Home Assistant's Terminal & SSH add-on:
#   bash /config/animated-background-haos/install.sh
# or directly from a checkout:
#   bash haos/install.sh
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"
CONFIG_DIR="${CONFIG_DIR:-}"
HA_URL="${HASS_URL:-http://homeassistant:8123}"
TOKEN="${HASS_TOKEN:-}"
ASSUME_YES=0
DRY_RUN=0
NO_VIDEOS=0
NO_JS=0
NO_YAML=0
NO_REST=0
SKIP_HA_CHECK=0
AUTOMATION_ID="animated_background_refresh_videos"

usage() {
  cat <<'EOF'
Animated Background installer for Home Assistant (HAOS / Supervised)

Usage: bash install.sh [options]

Options:
  --config DIR       Home Assistant configuration directory (auto: /config,
                     then /homeassistant)
  --url URL          Home Assistant URL used for the REST API
                     (default: $HASS_URL or http://homeassistant:8123)
  --token TOKEN      Long-lived access token (default: $HASS_TOKEN).
                     Needed to create the automation automatically.
  --no-js            Do not copy the frontend to /config/www (use this with
                     the HACS installation).
  --no-videos        Do not download the background videos now.
  --no-yaml          Do not edit configuration.yaml; print the snippet instead.
  --no-rest          Do not create the automation through the REST API.
  --skip-ha-check    Do not run "ha core check" after editing YAML.
  --dry-run          Print what would happen without writing anything.
  -y, --yes          Do not ask for confirmation.
  -h, --help         Show this help.

Environment:
  HASS_URL, HASS_TOKEN, CONFIG_DIR

What it does:
  1. Copies update_videos.sh and sources.json to <config>/animated-background-haos.
  2. Copies the frontend to <config>/www/animated-background/animated-background.js.
  3. Adds shell_command.animated_background_update_video to configuration.yaml.
  4. Downloads the 23 example videos to <config>/www/animated-background/.
  5. Creates/updates the weekly refresh automation through the REST API.
EOF
}

log()  { printf '[+] %s\n' "$*"; }
warn() { printf '[!] %s\n' "$*" >&2; }
die()  { printf '[x] %s\n' "$*" >&2; exit 1; }

while (($#)); do
  case "$1" in
    --config) CONFIG_DIR="${2:-}"; shift 2 ;;
    --url) HA_URL="${2:-}"; shift 2 ;;
    --token) TOKEN="${2:-}"; shift 2 ;;
    --no-js) NO_JS=1; shift ;;
    --no-videos) NO_VIDEOS=1; shift ;;
    --no-yaml) NO_YAML=1; shift ;;
    --no-rest) NO_REST=1; shift ;;
    --skip-ha-check) SKIP_HA_CHECK=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -y|--yes) ASSUME_YES=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "Unknown option: $1 (use --help)" ;;
  esac
done

HA_URL="${HA_URL%/}"

if [[ -z "$CONFIG_DIR" ]]; then
  if [[ -f /config/configuration.yaml ]]; then
    CONFIG_DIR=/config
  elif [[ -f /homeassistant/configuration.yaml ]]; then
    CONFIG_DIR=/homeassistant
  else
    die "Cannot find /config/configuration.yaml. Run inside the Terminal & SSH add-on or pass --config DIR."
  fi
fi

[[ -d "$CONFIG_DIR" ]] || die "Configuration directory does not exist: $CONFIG_DIR"
CONFIG_DIR="$(cd -- "$CONFIG_DIR" && pwd)"
[[ -f "$CONFIG_DIR/configuration.yaml" ]] || die "Missing $CONFIG_DIR/configuration.yaml"

HAOS_DIR="$CONFIG_DIR/animated-background-haos"
WWW_DIR="$CONFIG_DIR/www/animated-background"
JS_SOURCE="$REPO_DIR/dist/animated-background.js"
[[ -f "$JS_SOURCE" ]] || die "Missing frontend build: $JS_SOURCE"
[[ -f "$SCRIPT_DIR/update_videos.sh" ]] || die "Missing $SCRIPT_DIR/update_videos.sh"
[[ -f "$SCRIPT_DIR/sources.json" ]] || die "Missing $SCRIPT_DIR/sources.json"

if ((DRY_RUN)); then
  log "Dry run - no files will be written."
fi

run() {
  if ((DRY_RUN)); then
    printf '    would run: %s\n' "$*"
  else
    "$@"
  fi
}

confirm() {
  ((ASSUME_YES)) && return 0
  ((DRY_RUN)) && return 0
  local answer
  if ! read -r -p "$1 [y/N] " answer </dev/tty 2>/dev/null; then
    return 1
  fi
  [[ "$answer" == [yY]* ]]
}

# ---------------------------------------------------------------- token / API
api() {
  curl -fsS --max-time 30 \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" "$@"
}

if ((!NO_REST)) && [[ -z "$TOKEN" ]] && [[ -t 0 || -t 1 ]] && ! ((DRY_RUN)); then
  warn "A long-lived access token is needed to create the automation automatically."
  warn "Create one in Profile > Security > Long-lived access tokens."
  if read -r -s -p "Paste token (empty to skip): " TOKEN </dev/tty 2>/dev/null; then
    printf '\n'
  fi
fi

if ((!NO_REST)) && [[ -n "$TOKEN" ]]; then
  if ! api "$HA_URL/api/" >/dev/null 2>&1; then
    warn "Could not authenticate against $HA_URL with the provided token."
    warn "The automation will not be created; use the manual YAML import instead."
    NO_REST=1
  fi
else
  ((NO_REST)) || warn "No token - the automation will not be created automatically."
fi

# ------------------------------------------------------------- file installation
log "Configuration directory: $CONFIG_DIR"
log "Installing helper scripts into $HAOS_DIR"
if ((!DRY_RUN)); then
  mkdir -p "$HAOS_DIR" "$WWW_DIR"
  cp -f "$SCRIPT_DIR/update_videos.sh" "$HAOS_DIR/update_videos.sh"
  cp -f "$SCRIPT_DIR/sources.json" "$HAOS_DIR/sources.json"
  cp -f "$SCRIPT_DIR/automation.yaml" "$HAOS_DIR/automation.yaml"
  cp -f "$SCRIPT_DIR/lovelace.yaml" "$HAOS_DIR/lovelace.yaml"
  cp -f "$SCRIPT_DIR/configuration-snippet.yaml" "$HAOS_DIR/configuration-snippet.yaml"
  chmod 755 "$HAOS_DIR/update_videos.sh"
  chmod 644 "$HAOS_DIR/sources.json" "$HAOS_DIR/automation.yaml" \
    "$HAOS_DIR/lovelace.yaml" "$HAOS_DIR/configuration-snippet.yaml"
else
  log "would copy helper scripts to $HAOS_DIR"
fi

if ((NO_JS)); then
  log "Skipping frontend copy (--no-js)"
else
  log "Installing frontend: $WWW_DIR/animated-background.js"
  if ((!DRY_RUN)); then
    if [[ -f "$WWW_DIR/animated-background.js" ]]; then
      backup="$WWW_DIR/animated-background.js.bak.$(date +%Y%m%d-%H%M%S)"
      cp -f "$WWW_DIR/animated-background.js" "$backup"
      log "Backed up the previous frontend to $backup"
    fi
    cp -f "$JS_SOURCE" "$WWW_DIR/animated-background.js"
    chmod 644 "$WWW_DIR/animated-background.js"
  else
    log "would copy $JS_SOURCE to $WWW_DIR/animated-background.js"
  fi
fi

if [[ -d "$CONFIG_DIR/www/community/lovelace-animated-background" ]]; then
  warn "A HACS copy of Animated Background was detected in www/community."
  warn "Keep only ONE resource loaded, otherwise two scripts will render backgrounds."
fi

# ------------------------------------------------------------------ YAML patch
YAML="$CONFIG_DIR/configuration.yaml"
BLOCK='  animated_background_update_video: >-
    /bin/sh /config/animated-background-haos/update_videos.sh "{{ video_id }}"'

yaml_patched=0
if ((NO_YAML)); then
  log "Skipping configuration.yaml (--no-yaml). Add this to configuration.yaml:"
  sed 's/^/    /' "$SCRIPT_DIR/configuration-snippet.yaml"
elif grep -qE '^shell_command:[[:space:]]*!include' "$YAML"; then
  die "configuration.yaml uses 'shell_command: !include ...'. Add the entry from configuration-snippet.yaml to that file, then rerun with --no-yaml."
elif grep -qE '^[[:space:]]+animated_background_update_video:' "$YAML"; then
  log "shell_command.animated_background_update_video already configured"
elif grep -qE '^shell_command:[[:space:]]*$' "$YAML"; then
  log "Adding animated_background_update_video to the existing shell_command block"
  if ! confirm "Edit $YAML (a timestamped backup will be created)?"; then
    die "Aborted by user; no YAML changes were made."
  fi
  if ((!DRY_RUN)); then
    backup="$YAML.ab-backup.$(date +%Y%m%d-%H%M%S)"
    cp -f "$YAML" "$backup"
    log "Backup: $backup"
    tmp="$(mktemp "$YAML.XXXXXX")"
    AB_BLOCK="$BLOCK" awk '
      { print }
      !done && /^shell_command:[[:space:]]*$/ { print ENVIRON["AB_BLOCK"]; done=1 }
    ' "$YAML" > "$tmp"
    mv -f "$tmp" "$YAML"
  fi
  yaml_patched=1
elif grep -qE '^shell_command:' "$YAML"; then
  die "Unsupported inline shell_command syntax in $YAML. Add the entry manually from configuration-snippet.yaml."
else
  log "Adding a new shell_command section to configuration.yaml"
  if ! confirm "Edit $YAML (a timestamped backup will be created)?"; then
    die "Aborted by user; no YAML changes were made."
  fi
  if ((!DRY_RUN)); then
    backup="$YAML.ab-backup.$(date +%Y%m%d-%H%M%S)"
    cp -f "$YAML" "$backup"
    log "Backup: $backup"
    printf '\n# Animated Background: local video refresh\nshell_command:\n%s\n' "$BLOCK" >> "$YAML"
  fi
  yaml_patched=1
fi

if ((yaml_patched)) && ((!SKIP_HA_CHECK)) && command -v ha >/dev/null 2>&1 && ((!DRY_RUN)); then
  log "Validating the configuration with ha core check"
  if ! ha core check; then
    warn "ha core check failed. Restoring the previous configuration.yaml."
    cp -f "$backup" "$YAML"
    die "Configuration restored; fix the reported error and run the installer again."
  fi
fi

if ((!NO_REST)) && ((!DRY_RUN)); then
  log "Reloading shell_command"
  api -X POST -d '{}' "$HA_URL/api/services/shell_command/reload" >/dev/null 2>&1 \
    || warn "shell_command.reload failed; restart Home Assistant or run Developer Tools > Actions > shell_command.reload."
fi

# ---------------------------------------------------------------- video download
if ((NO_VIDEOS)); then
  log "Skipping video download (--no-videos)"
else
  log "Downloading the 23 local videos (first run can take a few minutes)"
  if ((DRY_RUN)); then
    log "would run: sh $HAOS_DIR/update_videos.sh all"
  elif ! sh "$HAOS_DIR/update_videos.sh" all; then
    warn "Some videos failed to download. Run 'sh $HAOS_DIR/update_videos.sh all' again;"
    warn "the dashboard keeps working with the videos that are already present."
  fi
fi

# ------------------------------------------------------------------ automation
if ((NO_REST)) || ((NO_YAML)); then
  log "Skipping automatic automation creation"
else
  log "Creating/updating the weekly refresh automation ($AUTOMATION_ID)"
  if ((DRY_RUN)); then
    log "would POST the automation to $HA_URL/api/config/automation/config/$AUTOMATION_ID"
  else
    ids_json=""
    while IFS= read -r id; do
      ids_json="$ids_json\"$id\","
    done < <(grep -oE '"[a-z0-9]{20}"' "$SCRIPT_DIR/sources.json" | tr -d '"' | sort -u)
    ids_json="[${ids_json%,}]"
    payload="$(mktemp)"
    cat > "$payload" <<EOF
{
  "id": "$AUTOMATION_ID",
  "alias": "Animated Background - refresh videos",
  "description": "Weekly check of the local background videos. Failed downloads keep the previous file.",
  "triggers": [{"trigger": "time", "at": "04:15:00"}],
  "conditions": [{"condition": "time", "weekday": ["sun"]}],
  "actions": [{
    "repeat": {
      "for_each": $ids_json,
      "sequence": [
        {"action": "shell_command.animated_background_update_video",
         "data": {"video_id": "{{ repeat.item }}"}, "response_variable": "result"},
        {"if": [{"condition": "template", "value_template": "{{ result.returncode != 0 }}"}],
         "then": [{"action": "system_log.write",
                   "data": {"level": "error", "logger": "animated_background.download",
                            "message": "Failed to refresh {{ repeat.item }}: {{ result.stderr | default('no details') }}"}}]}
      ]
    }
  }],
  "mode": "single"
}
EOF
    if api -X POST --data-binary "@$payload" \
      "$HA_URL/api/config/automation/config/$AUTOMATION_ID" >/dev/null; then
      log "Automation saved"
      api -X POST -d '{}' "$HA_URL/api/services/automation/reload" >/dev/null 2>&1 \
        || warn "automation.reload failed; reload automations manually."
    else
      warn "Could not create the automation through the API."
      warn "Import $HAOS_DIR/automation.yaml manually in Settings > Automations."
    fi
    rm -f "$payload"
  fi
fi

# ------------------------------------------------------------------ verification
default_id="$(grep -oE '"default"[[:space:]]*:[[:space:]]*"[a-z0-9]{20}"' "$SCRIPT_DIR/sources.json" | grep -oE '[a-z0-9]{20}' | tail -1)"
if ((!DRY_RUN)); then
  if ((NO_VIDEOS)); then
    log "Video check skipped (--no-videos)"
  elif curl -fsSI --max-time 10 "$HA_URL/local/animated-background/$default_id.hd.mp4" >/dev/null 2>&1; then
    log "Video check passed: /local/animated-background/$default_id.hd.mp4"
  else
    warn "Could not fetch /local/animated-background/$default_id.hd.mp4 from $HA_URL."
    warn "Check that the download finished and that /local is reachable."
  fi
  if ((!NO_REST)) && [[ -n "$TOKEN" ]]; then
    if api "$HA_URL/api/config/automation/config/$AUTOMATION_ID" >/dev/null 2>&1; then
      log "Automation check passed: $AUTOMATION_ID"
    else
      warn "Automation $AUTOMATION_ID not found through the API."
    fi
  fi
fi

cat <<EOF

Done.

Next steps:
  1. Add this Lovelace resource (JavaScript module), unless HACS already did:
       /local/animated-background/animated-background.js
  2. Paste the animated_background block from:
       $HAOS_DIR/lovelace.yaml
     into your dashboard's raw configuration and keep your own entity.
  3. On the Android tablet, force-stop the Home Assistant app and open it again.
     Allow one video to play so the first-frame poster can be stored, then test
     a reload. The PLAY glyph is gone once the canvas renderer is active.

Manual fallback if the automation was not created:
  - shell_command snippet: $HAOS_DIR/configuration-snippet.yaml
  - automation to import:  $HAOS_DIR/automation.yaml

Details and troubleshooting: README.md
EOF
