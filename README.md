# Vivo

Your [vivo](https://github.com/dantuck/vivo) backups, in the menu bar.

A macOS menu bar app that shows whether backups are healthy and lets you start one. Tauri 2, Svelte 5 and UnoCSS, in the style of Jotlet.
The icon is two pages whose front page shows the state: a green check when all is well, an orange `!` and the number of problems when something is wrong, blue dots while a backup runs, a grey `?` when vivo cannot be read. Click it for a ring with one segment per copy and a card per task: the latest backup, each off-site copy and its recovery copy, in vivo's own words, with a 30-day chart of snapshots, the next run, and how far back you can restore. A 7-day grid shows every task at once. **Verify** reads a sample of a repository back, or checks an off-site copy's structure, and says what it found. **Settings…** adds and removes tasks, folders, schedules and remotes. A notification says when a new problem appears.

It only ever asks `vivo`; it never reads vivo's config, state or backup repositories itself, so it needs a vivo that can say `vivo status --json` (see `../vivo-cli/docs/specs/2026-12-13-status-json-and-tray-design.md`). `launchd` keeps running your schedules whether or not this app is open.

```bash
pnpm install
cargo build --manifest-path ../vivo-cli/Cargo.toml   # the vivo the dev app talks to
pnpm macos                  # run in development (--help for options)
pnpm verify                 # all checks
```

`pnpm macos --show` opens the panel at start. `--state <dir>` reads another vivo state directory, which is an easy way to see the problem screens without breaking anything: an empty directory makes every remote "never synced".

To install it, download `Vivo.dmg` from the [latest release](https://github.com/dantuck/vivo-tray/releases/latest) (macOS 12 or later, Apple silicon; it is signed and notarized) and drag Vivo to Applications. Installed copies check for updates on their own and offer them; **Check for updates…** in the menu looks at once. Right-click the menu bar icon to turn on **Start at login**. To build it yourself, run `pnpm build-macos --no-updater` and copy `src-tauri/target/release/bundle/macos/Vivo.app` to Applications. [How to release](docs/how-to/release-macos.md) covers signing, notarizing and publishing updates.

A backup runs with the macOS permissions of whatever started it, so **Back up now** runs a task's own launchd job when it has a schedule, and has the same folder access the scheduled run has. Details in the release guide.

## Where things are

| Path | Holds |
|---|---|
| `src-tauri/src/vivo.rs` | The only way the app runs `vivo`: `status --json`, `snapshots --json`, `verify`, and starting a backup. The web view may only name a task (or, for Verify, an off-site copy) that the last status listed |
| `src-tauri/src/config.rs` | Settings: reads `vivo config show --json` and turns one change at a time into a non-interactive `vivo` command |
| `src-tauri/src/login.rs` | **Start at login**: writes the launchd agent itself, so Login Items shows Vivo with its icon |
| `src-tauri/src/watch.rs` | Reads the status again when vivo writes its state or a run starts or ends, and every 30 minutes |
| `src-tauri/src/setup.rs` | The setup card's checks (`vivo` present, able to report, restic/sops/age) and its **Update vivo** button, which runs `vivo update` |
| `src-tauri/src/update.rs` | Updates of this app from GitHub releases; only release builds have the key |
| `scripts/` | Signing, notarizing, the version bump and the release feed (`release.mjs`) |
| `src-tauri/src/notify.rs` | The icon's text, its tooltip and the notification |
| `src-tauri/src/panel.rs` | The menu bar icon, its menu and where the panel opens |
| `src/App.svelte` | The panel |
| `src/TaskCard.svelte`, `Protection.svelte`, `HistoryChart.svelte`, `HealthRing.svelte`, `Meter.svelte` | What the panel draws: a task's card, the 7-day grid, the snapshot chart, the ring and the freshness bar |
| `src/Settings.svelte` | The settings screen |
| `src/lib/insight.ts` | The maths behind the charts: freshness, snapshot gaps, next run, restore depth |
| `src/lib/vivo.ts` | Every call to the native side, and the shape of the report |
| `src/lib/summary.ts` | The wording and ordering the panel adds to the report |
| `src-tauri/build.rs` | The commands the web view may use. A test keeps it equal to the list in `main.rs` |

## Decisions

- **It requires vivo; it does not bundle it.** A scheduled backup runs the `vivo` on your machine, and a second copy inside the app would drift from it. If `vivo` is missing or too old, the panel shows a setup card instead.
- **Updates come from GitHub releases**, signed with a key of its own, like Jotlet's.

## Not done yet

A restore screen: the panel says how far back a restore reaches, but restoring is still `vivo restore`. Settings does not yet edit excludes, passwords or credentials. The spec lists the rest in order.
