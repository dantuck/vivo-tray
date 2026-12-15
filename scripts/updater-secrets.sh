#!/bin/sh
# One time, in your own terminal: stores the updater signing key and its password in secrets/tauri-updater.env,
# encrypted with sops to the main age key and the backup key (the same pair Jotlet and Lantern use). Nothing secret is printed
# or written unencrypted.
set -e
cd "$(dirname "$0")/.."

OUT=secrets/tauri-updater.env
KEY="${VIVO_UPDATER_KEY:-$HOME/.tauri/vivo.key}"
AGE_KEYS="${SOPS_AGE_KEY_FILE:-$HOME/.config/sops/age/keys.txt}"
BACKUP=age1ulakvn65y8qj2wk5u8dr4m4ltsy2056e047de0zhcn9ptfashepq0lzy5y

[ ! -e "$OUT" ] || { echo "$OUT already exists. Not replacing it." >&2; exit 1; }
[ -f "$KEY" ] || { echo "No updater key at $KEY." >&2; exit 1; }
[ -f "$AGE_KEYS" ] || { echo "No age key at $AGE_KEYS. Set SOPS_AGE_KEY_FILE to it." >&2; exit 1; }
MAIN="$(age-keygen -y "$AGE_KEYS" | head -1)"

printf 'Updater key password: ' >&2
trap 'stty echo 2>/dev/null || true' EXIT INT TERM
stty -echo 2>/dev/null || true
IFS= read -r PASSWORD
stty echo 2>/dev/null || true
echo >&2

mkdir -p secrets
umask 077
printf 'TAURI_SIGNING_PRIVATE_KEY=%s\nTAURI_SIGNING_PRIVATE_KEY_PASSWORD=%s\n' "$(cat "$KEY")" "$PASSWORD" |
  sops --encrypt --age "$MAIN,$BACKUP" --input-type dotenv --output-type dotenv /dev/stdin > "$OUT.tmp" ||
  { rm -f "$OUT.tmp"; exit 1; }
mv "$OUT.tmp" "$OUT"
echo "Wrote $OUT (encrypted)."
