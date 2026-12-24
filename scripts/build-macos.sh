#!/bin/sh
# Builds the signed app and .dmg for Apple Silicon only, on an Apple Silicon Mac. It does not notarize (see notarize-macos.sh).
# Uses the first "Developer ID Application" identity in the keychain; set VIVO_MACOS_IDENTITY to choose another.
# With --no-updater it builds without the update key, for trying the signed app on this Mac: that build cannot update itself.
set -e
cd "$(dirname "$0")/.."

IDENTITY="${VIVO_MACOS_IDENTITY:-$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application: [^"]*\)".*/\1/p' | head -1)}"
[ -n "$IDENTITY" ] || { echo "No \"Developer ID Application\" identity in the keychain." >&2; exit 1; }
echo "==> Signing as $IDENTITY"
FREE_GB=$(df -Pk . | awk 'NR==2 { print int($4 / 1048576) }')
[ "$FREE_GB" -ge 10 ] || echo "Warning: only ${FREE_GB} GB free; the build may run out. See: pnpm tidy --deep" >&2

# Tauri notarizes by itself when these are set, and notarizing is a separate step on purpose.
unset APPLE_ID APPLE_PASSWORD APPLE_TEAM_ID APPLE_API_KEY APPLE_API_ISSUER APPLE_API_KEY_PATH
export APPLE_SIGNING_IDENTITY="$IDENTITY"
[ "$(uname -m)" = arm64 ] || { echo "Build on an Apple Silicon Mac: Intel is not supported." >&2; exit 1; }

if [ "$1" = "--no-updater" ]; then
  echo "==> No update key: this build cannot update itself."
  pnpm exec tauri build --bundles app,dmg
else
  # The update is signed with a key of its own, so installed copies accept only releases made with it. The key and its
  # password are in a sops-encrypted file (scripts/updater-secrets.sh). They are read inside this process, never printed.
  SECRETS=secrets/tauri-updater.env
  [ -f "$SECRETS" ] || { echo "No $SECRETS. Run 'sh scripts/updater-secrets.sh' once; see docs/how-to/release-macos.md." >&2; exit 1; }
  grep -q '"pubkey": ""' src-tauri/tauri.release.conf.json && { echo "plugins.updater.pubkey is empty in src-tauri/tauri.release.conf.json." >&2; exit 1; }
  [ -n "$SOPS_AGE_KEY_FILE" ] || { [ -f "$HOME/.config/sops/age/keys.txt" ] && export SOPS_AGE_KEY_FILE="$HOME/.config/sops/age/keys.txt"; } || true
  DECRYPTED="$(sops --decrypt --input-type dotenv --output-type dotenv "$SECRETS")"
  # Read line by line rather than eval, so no character in the password is taken as shell.
  while IFS= read -r line; do
    case "$line" in
      TAURI_SIGNING_PRIVATE_KEY=*) export TAURI_SIGNING_PRIVATE_KEY="${line#*=}" ;;
      TAURI_SIGNING_PRIVATE_KEY_PASSWORD=*) export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="${line#*=}" ;;
    esac
  done <<END
$DECRYPTED
END
  unset DECRYPTED
  [ -n "$TAURI_SIGNING_PRIVATE_KEY" ] || { echo "$SECRETS holds no TAURI_SIGNING_PRIVATE_KEY." >&2; exit 1; }
  rm -f src-tauri/target/release/bundle/macos/*.app.tar.gz*
  pnpm exec tauri build --bundles app,dmg --config src-tauri/tauri.release.conf.json
fi

APP=src-tauri/target/release/bundle/macos/Vivo.app
codesign --verify --deep --strict --verbose=2 "$APP"
echo "Built $APP. Next: pnpm notarize-macos"
