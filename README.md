# Vivo

Your [vivo](https://github.com/dantuck/vivo) backups, in the menu bar.

A macOS menu bar app that shows whether backups are healthy and lets you start one. Tauri 2, Svelte 5 and UnoCSS, in the style of Jotlet.
The icon shows `⚠ 2` when something is wrong and `↻` while a backup runs. Click it for one card per task: the latest backup, each off-site copy and its recovery copy, in vivo's own words. A notification says when a new problem appears.

It only ever asks `vivo`; it never reads vivo's config, state or backup repositories itself, so it needs a vivo that can say `vivo status --json` (see `../vivo-cli/docs/specs/2026-12-13-status-json-and-tray-design.md`). `launchd` keeps running your schedules whether or not this app is open.

```bash
pnpm install
cargo build --manifest-path ../vivo-cli/Cargo.toml   # the vivo the dev app talks to
pnpm macos                  # run in development (--help for options)
pnpm verify                 # all checks
```

`pnpm macos --show` opens the panel at start. `--state <dir>` reads another vivo state directory, which is an easy way to see the problem screens without breaking anything: an empty directory makes every remote "never synced".

To install it, run `pnpm tauri build --bundles app` and copy `src-tauri/target/release/bundle/macos/Vivo.app` to Applications. Right-click the menu bar icon to turn on **Start at login**.

## Where things are

| Path | Holds |
|---|---|
| `src-tauri/src/vivo.rs` | The only way the app runs `vivo`: `status --json`, and starting a backup. The web view may only name a task that the last status listed |
| `src-tauri/src/watch.rs` | Reads the status again when vivo writes its state or a run starts or ends, and every 30 minutes |
| `src-tauri/src/notify.rs` | The icon's text, its tooltip and the notification |
| `src-tauri/src/panel.rs` | The menu bar icon, its menu and where the panel opens |
| `src/App.svelte` | The panel |
| `src/lib/vivo.ts` | Every call to the native side, and the shape of the report |
| `src/lib/summary.ts` | The wording and ordering the panel adds to the report |
| `src-tauri/build.rs` | The commands the web view may use. A test keeps it equal to the list in `main.rs` |

## Not done yet

Restore, verify, configuration screens, an updater and signing. The spec lists them in order.
