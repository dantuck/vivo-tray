# Release the Mac app

The version follows [SemVer](https://semver.org). A release is five steps, each its own command, because two of them cannot be undone:

```bash
pnpm verify                      # everything passes
pnpm bump-version 0.2.0          # then add "## 0.2.0 - YYYY-MM-DD" to CHANGELOG.md, commit, tag v0.2.0
pnpm build-macos                 # signs the app and the .dmg, and signs the update
pnpm notarize-macos              # sends the .dmg to Apple; it cannot be unsent
pnpm publish-release             # shows what would be released
pnpm publish-release --publish   # creates the GitHub release; installed copies will offer it
```

It needs a "Developer ID Application" certificate, a `notarytool` keychain profile (`VIVO_NOTARY_PROFILE`, default `lantern-notary`, which belongs to the Apple team, not the app), and the GitHub CLI signed in. Release notes come from `CHANGELOG.md`; `publish-release` stops if the version has no entry.

Installed copies read `https://github.com/dantuck/vivo-tray/releases/latest/download/latest.json`, which is the file `publish-release` uploads next to the `.dmg`. The repository has to be public for that address to work without signing in.

`publish-release` also uploads the disk image a second time as `Vivo.dmg`, so `https://github.com/dantuck/vivo-tray/releases/latest/download/Vivo.dmg` is always the newest build. The website's download button links that address; the versioned name changes every release and would go stale there.

## The updater key (once)

Without this, no release can be made that installed copies will accept.

1. `pnpm tauri signer generate -w ~/.tauri/vivo.key`, and give it a password.
2. Put the contents of `~/.tauri/vivo.key.pub` in `plugins.updater.pubkey` in `src-tauri/tauri.release.conf.json`, and commit it.
3. Back up the key and password somewhere safe. Without them, installed copies can never be updated again.
4. Run `sh scripts/updater-secrets.sh` in your own terminal. It stores the key and password in `secrets/tauri-updater.env`, encrypted with sops to your age key (`~/.config/sops/age/keys.txt`) and the backup key.

`pnpm build-macos` reads that file, so it asks for nothing. Unlike Jotlet's, the file is **not committed**: this repository has to be public for installed copies to fetch updates, and anyone with the file and either age key can sign updates that every installed copy trusts. `secrets/` is ignored by git. Back the file up with the key and password, and release from the Mac that has it.

## Why updating is only in release builds

The update plugin refuses to start without a key, so the key and feed address live in `src-tauri/tauri.release.conf.json`, which only `build-macos` passes in. A development build, or one made with `pnpm build-macos --no-updater`, has no updater: **Check for updates** says so. A development build also never installs an update; set `VIVO_TRAY_FAKE_UPDATE=0.2.0` to see the panel offer one.

## Trying the signed app on this Mac

`pnpm build-macos --no-updater` signs without the update key. Copy `src-tauri/target/release/bundle/macos/Vivo.app` to Applications to try it as a real install.

## Folder access

A backup runs with the macOS permissions of whatever started it:

- **A scheduled backup** runs as the `vivo` program, so `vivo` needs Full Disk Access (System Settings → Privacy & Security).
- **Back up now** and a card's **Back up** run the task's own launchd job when it has a schedule (`launchctl kickstart`), so they have exactly the access the scheduled run has. Nothing extra to grant.
- **A task with no schedule** is started by Vivo itself, so it needs Vivo to have Full Disk Access. When macOS blocks a folder, the task's card says so and **Open Privacy settings** goes to the right pane.

To redraw the icons: make a 1024-pixel `icon.png` and run `pnpm tauri icon icon.png -o src-tauri/icons`, then delete `src-tauri/icons/android` and `src-tauri/icons/ios`. `src-tauri/icons/tray.png` is a separate black-on-transparent template image.
