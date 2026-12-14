#!/usr/bin/env bash
# Builds the Windows installer for the version in package.json, on Linux (GitHub Actions or a cloud session).
#   tools/release/build-installer.sh [out-dir]      -> <out-dir>/Burrow-Hub-Setup-<version>.exe (default: dist/)
# Needs: node/npm, curl, unzip, makensis (apt-get install -y nsis). Uses the Electron version in package.json,
# checked against Electron's SHASUMS256.txt. Dependencies come from package-lock.json (npm ci, Windows x64).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="$(mkdir -p "${1:-$ROOT/dist}" && cd "${1:-$ROOT/dist}" && pwd)"
V=$(node -p "require('$ROOT/package.json').version")
E=$(node -p "require('$ROOT/package.json').devDependencies.electron")
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
echo "Burrow Hub $V on Electron $E"

# 1. Electron for Windows x64 (cached between runs in ~/.cache/burrow-electron)
CACHE="${XDG_CACHE_HOME:-$HOME/.cache}/burrow-electron"; mkdir -p "$CACHE"
ZIP="electron-v$E-win32-x64.zip"; BASE="https://github.com/electron/electron/releases/download/v$E"
[ -s "$CACHE/$ZIP" ] || curl -fsSL -o "$CACHE/$ZIP" "$BASE/$ZIP"
WANT=$(curl -fsSL "$BASE/SHASUMS256.txt" | awk -v f="*$ZIP" '$2==f{print $1}')
GOT=$(sha256sum "$CACHE/$ZIP" | cut -d' ' -f1)
[ -n "$WANT" ] && [ "$WANT" = "$GOT" ] || { echo "Electron zip checksum mismatch ($GOT vs $WANT)"; rm -f "$CACHE/$ZIP"; exit 1; }

APP="$WORK/dist/win-unpacked"
mkdir -p "$APP" && unzip -q "$CACHE/$ZIP" -d "$APP"
mv "$APP/electron.exe" "$APP/Burrow Hub.exe"

# 2. The app itself: src + package files, production dependencies for Windows
mkdir -p "$APP/resources/app"
cp -r "$ROOT/src" "$APP/resources/app/src"
cp "$ROOT/package.json" "$ROOT/package-lock.json" "$APP/resources/app/"
( cd "$APP/resources/app" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund --os=win32 --cpu=x64 >/dev/null )
rm -f "$APP/resources/app/package-lock.json"

# 3. NSIS installer, version taken from package.json
cp "$ROOT/installer/installer.nsi" "$ROOT/installer/icon.ico" "$WORK/"
sed -i "s/^!define VERSION \".*\"/!define VERSION \"$V\"/" "$WORK/installer.nsi"
( cd "$WORK" && makensis -V2 installer.nsi )
cp "$WORK/dist/Burrow-Hub-Setup-$V.exe" "$OUT/"
sha256sum "$OUT/Burrow-Hub-Setup-$V.exe"
