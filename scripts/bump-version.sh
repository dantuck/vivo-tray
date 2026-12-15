#!/bin/sh
# Usage: pnpm bump-version 0.2.0 -- sets the version in package.json, tauri.conf.json, Cargo.toml and Cargo.lock.
set -e
cd "$(dirname "$0")/.."
echo "$1" | grep -qE '^[0-9]+\.[0-9]+\.[0-9]+$' || { echo "Usage: $0 <x.y.z>" >&2; exit 1; }
python3 - "$1" <<'PY'
import re, sys
v = sys.argv[1]
for path, pattern, new in [
    ("package.json", r'"version": "[^"]*"', f'"version": "{v}"'),
    ("src-tauri/tauri.conf.json", r'"version": "[^"]*"', f'"version": "{v}"'),
    ("src-tauri/Cargo.toml", r'(?m)^version = "[^"]*"', f'version = "{v}"'),
    ("src-tauri/Cargo.lock", r'(?<=name = "vivo-tray"\n)version = "[^"]*"', f'version = "{v}"'),
]:
    text, n = re.subn(pattern, new, open(path).read(), count=1)
    assert n == 1, f"no version in {path}"
    open(path, "w").write(text)
PY
echo "Version is now $1. Add its entry to CHANGELOG.md, commit, and tag it: git tag v$1"
