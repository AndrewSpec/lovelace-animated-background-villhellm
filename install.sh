#!/usr/bin/env bash
# One-line installer for the Animated Background fork.
#
#   bash -c "$(curl -fsSL https://raw.githubusercontent.com/AndrewSpec/lovelace-animated-background/main/install.sh)"
#
# Downloads the repository archive and runs haos/install.sh. All arguments are
# passed through, e.g.:
#   ... | bash -s -- --token eyJ... --url http://192.168.1.10:8123
#
# For local development set AB_SOURCE_DIR to a checkout of this repository.
set -euo pipefail

REPO_URL="${AB_REPO_URL:-https://github.com/AndrewSpec/lovelace-animated-background}"
REF="${AB_REF:-main}"

warn() { printf '[!] %s\n' "$*" >&2; }
die()  { printf '[x] %s\n' "$*" >&2; exit 1; }

if [[ -n "${AB_SOURCE_DIR:-}" ]]; then
  [[ -f "$AB_SOURCE_DIR/haos/install.sh" ]] || die "AB_SOURCE_DIR does not contain haos/install.sh"
  bash "$AB_SOURCE_DIR/haos/install.sh" "$@"
  exit $?
fi

command -v curl >/dev/null 2>&1 || die "curl is required"
command -v tar  >/dev/null 2>&1 || die "tar is required"

tmpdir="$(mktemp -d)"
cleanup() { rm -rf "$tmpdir"; }
trap cleanup EXIT

archive="$tmpdir/repo.tar.gz"
url="$REPO_URL/archive/refs/heads/$REF.tar.gz"
printf '[+] Downloading %s\n' "$url"
if ! curl -fsSL --max-time 120 "$url" -o "$archive"; then
  warn "Could not download branch '$REF'. The repository may not exist yet"
  warn "or the default branch may still be called 'master'."
  exit 1
fi

mkdir -p "$tmpdir/src"
tar -xzf "$archive" -C "$tmpdir/src" --strip-components=1
[[ -f "$tmpdir/src/haos/install.sh" ]] || die "Downloaded archive has no haos/install.sh"

bash "$tmpdir/src/haos/install.sh" "$@"
