#!/bin/sh
# Download or refresh the local Animated Background videos.
#
# Usage (inside Home Assistant's Terminal & SSH add-on):
#   sh /config/animated-background-haos/update_videos.sh all
#   sh /config/animated-background-haos/update_videos.sh <video-id>
#
# The id list comes from sources.json next to this script, so the dashboard
# configuration and the downloader cannot drift apart.
set -eu

if [ "$#" -ne 1 ]; then
  echo "Usage: sh update_videos.sh all | <video-id>" >&2
  exit 2
fi

script_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
sources="$script_dir/sources.json"
if [ ! -r "$sources" ]; then
  echo "Missing $sources" >&2
  exit 2
fi

# Flixel ids are 20 lowercase alphanumeric characters. sources.json is ours and
# contains nothing else that matches this pattern.
video_ids=$(grep -oE '"[a-z0-9]{20}"' "$sources" | tr -d '"' | sort -u)
if [ "$(printf '%s\n' "$video_ids" | wc -l)" -eq 0 ]; then
  echo "No video ids found in $sources" >&2
  exit 2
fi

if [ "$1" = all ]; then
  failed=0
  for video_id in $video_ids; do
    if ! sh "$0" "$video_id"; then failed=1; fi
  done
  if [ "$failed" -ne 0 ]; then
    echo "Some videos could not be refreshed. Previous copies were kept; run again to retry." >&2
  fi
  exit "$failed"
fi

video_id=$1
allowed=false
for known_id in $video_ids; do
  if [ "$video_id" = "$known_id" ]; then allowed=true; break; fi
done
if [ "$allowed" != true ]; then
  echo "Unknown video id: $video_id" >&2
  exit 2
fi

# The SSH add-on may mount the configuration at /homeassistant, while Core uses
# /config. Resolve the target relative to this script so both work.
config_dir=$(CDPATH='' cd -- "$script_dir/.." && pwd)
video_dir=${ANIMATED_VIDEO_DIR:-$config_dir/www/animated-background}
video_base=${ANIMATED_VIDEO_BASE:-https://cdn.flixel.com/flixel}
mkdir -p "$video_dir"
target="$video_dir/$video_id.hd.mp4"
temp=$(mktemp "$video_dir/.$video_id.XXXXXX")
cleanup() { rm -f "$temp"; }
trap cleanup 0
trap 'exit 130' INT
trap 'exit 143' TERM HUP

# --remote-time preserves Last-Modified, so the next run sends If-Modified-Since.
# Each call stays below Home Assistant's fixed 60-second shell_command timeout.
# ANIMATED_VIDEO_BASE may point at a plain HTTP mirror for testing; anything
# else is pinned to HTTPS.
case "$video_base" in
  https://*) proto_args="--proto =https --proto-redir =https" ;;
  *) proto_args="" ;;
esac
# shellcheck disable=SC2086 # proto_args is intentionally split into two flags.
set -- --fail --location --silent --show-error $proto_args \
  --connect-timeout 10 --max-time 45 --max-filesize 104857600 \
  --remote-time --output "$temp" --write-out '%{http_code}'
if [ -s "$target" ]; then set -- "$@" --time-cond "$target"; fi
if ! status=$(curl "$@" "$video_base/$video_id.hd.mp4"); then
  echo "Download failed for $video_id; the previous file was kept." >&2
  exit 1
fi
if [ "$status" = 304 ] && [ -s "$target" ]; then
  echo "UNCHANGED: $video_id"
  exit 0
fi
if [ "$status" != 200 ] || [ ! -s "$temp" ]; then
  echo "Unexpected HTTP status $status for $video_id; the previous file was kept." >&2
  exit 1
fi

# Reject HTML error pages and obviously incomplete files before replacing a
# working video. A successful download is moved into place atomically.
size=$(wc -c < "$temp")
if [ "$size" -lt 32 ] || [ "$(dd if="$temp" bs=1 skip=4 count=4 2>/dev/null)" != ftyp ]; then
  echo "Response for $video_id is not an MP4 file; the previous file was kept." >&2
  exit 1
fi
chmod 644 "$temp"
mv -f "$temp" "$target"
echo "SAVED: $video_id ($size bytes)"
