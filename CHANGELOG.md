# Release notes

<!-- Newest first. scripts/release.mjs reads this: "## x.y.z - YYYY-MM-DD", then "### Heading" and one "- item" per line.
     Write for people who use Vivo, not for developers. `backticks` are the only formatting. -->

## 0.1.0 - 2026-12-15

### New
- Vivo shows in the menu bar whether your backups are healthy: a ⚠ and the number of problems when something is wrong, ↻ while a backup runs.
- Click the icon for one card per task: its latest backup, each off-site copy and its recovery copy, worded as `vivo status` words them.
- **Back up now** starts the default backup, and each card starts its own. A task with a schedule runs the way its schedule does, so macOS lets it read the same folders.
- A notification tells you when a new problem appears.
- If `vivo` is missing or too old to report its status, Vivo says so and offers to update it.
- Vivo checks for updates and installs them when you ask. This needs `vivo` 0.19.0 or later.
