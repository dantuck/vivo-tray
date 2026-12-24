#!/bin/sh
# Frees disk space used by Vivo tray builds. Lists what it would remove and how big
# it is; nothing is deleted without --yes.
#
# Usage: pnpm tidy [--deep] [--published] [--yes]
#   (default)    routine: stale Cargo files (needs cargo-sweep), incremental
#                caches, the debug app bundle, unused pnpm packages. Keeps release files.
#   --deep       routine, plus all of the Cargo target folders.
#   --published  only the release bundle, once the GitHub release is live. The
#                rest of target/release stays so the next build is fast.
#   --yes        delete.
#
# Portable POSIX sh.
set -e

cd "$(dirname "$0")/.."

usage() {
  echo "Usage: pnpm tidy [--deep] [--published] [--yes]" >&2
  exit 1
}

DEEP=0
YES=0
PUBLISHED=0
for arg in "$@"; do
  case "$arg" in
    --deep) DEEP=1 ;;
    --yes) YES=1 ;;
    --published) PUBLISHED=1 ;;
    *) usage ;;
  esac
done
[ "$DEEP" = 0 ] || [ "$PUBLISHED" = 0 ] || usage

# Deleting under a running build or dev server breaks it.
if [ "$YES" = 1 ] && pgrep -f '(^|/)(cargo|rustc)( |$)|tauri(\.js)? .*(dev|build)' >/dev/null 2>&1; then
  echo "A build or dev server is running (cargo or tauri). Stop it, then run this again." >&2
  exit 1
fi

TOTAL_KB=0

# Lists each path that exists, and deletes it with --yes.
remove() {
  for path in "$@"; do
    [ -e "$path" ] || continue
    kb=$(du -sk "$path" | awk '{print $1}')
    TOTAL_KB=$((TOTAL_KB + kb))
    echo "$kb $path" | awk '{ kb = $1; sub(/^[0-9]+ /, ""); printf "  %8.1f MB  %s\n", kb / 1024, $0 }'
    if [ "$YES" = 1 ]; then rm -rf "$path"; fi
  done
}

TARGET=src-tauri/target

if [ "$PUBLISHED" = 1 ]; then
  remove "$TARGET/release/bundle"
elif [ "$DEEP" = 1 ]; then
  remove "$TARGET"
else
  remove "$TARGET"/*/incremental "$TARGET/debug/bundle"
fi

if [ "$PUBLISHED" = 0 ] && [ "$DEEP" = 0 ] && [ -d "$TARGET" ]; then
  if command -v cargo-sweep >/dev/null 2>&1; then
    echo "Cargo files unused for 14 days:"
    dry=--dry-run
    [ "$YES" = 0 ] || dry=
    swept=$(cargo sweep $dry --time 14 src-tauri 2>&1) || { echo "$swept" >&2; exit 1; }
    echo "$swept"
    # Add what it reports ("Cleaned 1.50 GiB from ...") to the total.
    kb=$(echo "$swept" | awk '{
      for (i = 2; i <= NF; i++) {
        unit = $i == "KiB" ? 1 : $i == "MiB" ? 1024 : $i == "GiB" ? 1048576 : $i == "TiB" ? 1073741824 : 0
        if (unit && $(i + 1) == "from") sum += $(i - 1) * unit
      }
    } END { printf "%d", sum }')
    TOTAL_KB=$((TOTAL_KB + kb))
  else
    echo "Skipped old Cargo files: install with 'cargo install cargo-sweep'."
  fi
fi

echo "$TOTAL_KB" | awk -v yes="$YES" '{ printf "%s %.1f GB\n", (yes ? "Removed" : "Would remove up to"), $1 / 1048576 }'

# The store is shared by all projects, but only unreferenced packages go. pnpm
# can't preview this, so it isn't in the total.
if [ "$PUBLISHED" = 0 ] && command -v pnpm >/dev/null 2>&1; then
  if [ "$YES" = 1 ]; then
    pnpm store prune
  else
    echo "Would also run: pnpm store prune (unreferenced packages, size not known)"
  fi
fi

[ "$YES" = 1 ] || echo "Nothing was deleted. Add --yes to delete."
