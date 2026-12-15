# CLAUDE.md

A macOS menu bar app for the `vivo` backup tool (`../vivo-cli`). Tauri 2, Svelte 5, UnoCSS; modelled on `../../jotlet` (same shape: `panel.rs`, a command runner, `build.rs` command allowlist).

- `pnpm verify` runs everything (vitest, svelte-check, build, cargo test). `pnpm macos` runs the dev app against `../vivo-cli/target/debug/vivo` (`VIVO_BIN`, read by debug builds only).
- The app never reads vivo's files. It runs `vivo status --json` (schema 1, see `vivo-cli/CLAUDE.md`) and starts backups with `vivo [task]`, output appended to vivo's own `vivo.log`. A new field in the report needs no change here; a `schema` bump means this app refuses the report until updated (`vivo.rs::parse_output`).
- Every command the web view may call is in `src-tauri/build.rs` `COMMANDS`, `main.rs` `generate_handler!` and `capabilities/default.json`; a test checks the first two agree.
- Refresh policy (`watch.rs`): a full `status --json` after vivo's state or `running/` files change (debounced by one 2s poll), every 30 minutes, and 30 seconds after a failed read. The first read is `--no-repos` so the icon is right at once.
- Not decided yet: signing and notarization, an updater (no key exists), whether to bundle or require vivo.
