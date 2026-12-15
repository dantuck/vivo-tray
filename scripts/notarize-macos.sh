#!/bin/sh
# Sends the .dmg to Apple, waits, and staples the ticket. A submission is live and cannot be unsent.
# Needs a notarytool keychain profile (VIVO_NOTARY_PROFILE, default lantern-notary, which is per Apple team, not per app).
set -e
cd "$(dirname "$0")/.."

PROFILE="${VIVO_NOTARY_PROFILE:-lantern-notary}"
DMG="${1:-$(ls -t src-tauri/target/release/bundle/dmg/*.dmg 2>/dev/null | head -1)}"
[ -n "$DMG" ] && [ -f "$DMG" ] || { echo "No .dmg. Run pnpm build-macos first." >&2; exit 1; }

xcrun notarytool submit "$DMG" --keychain-profile "$PROFILE" --wait
xcrun stapler staple "$DMG"
xcrun stapler validate "$DMG"
spctl --assess --type open --context context:primary-signature --verbose=2 "$DMG"
