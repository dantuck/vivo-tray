# Release notes

<!-- Newest first. scripts/release.mjs reads this: "## x.y.z - YYYY-MM-DD", then "### Heading" and one "- item" per line.
     Write for people who use Vivo, not for developers. `backticks` are the only formatting. -->

## 0.2.1 - 2026-12-15

### Better
- The notes in an update offer now read properly, with headings, bullet points, `code` and **bold**, instead of showing the raw markup.

## 0.2.0 - 2026-12-15

### New
- A Settings screen, from the **Settings** button in the panel or **Settings…** in the menu. Add a backup, choose which folders it covers, set when it runs, and add or remove off-site copies, without opening Terminal.
- Typing a folder suggests the folders inside it as you go. Press Tab to take a suggestion, or **Choose…** to pick one in a window.
- A folder can be changed in place with **Edit**, and shows in a short form such as `~/…/Photos` with the whole path on hover.
- Pause a backup with **Pause**, for a trip or an unplugged drive. A paused backup stops running on its schedule and is skipped by groups, and its old snapshots no longer count as problems. **Back up** still works by hand. **Resume** puts it back.
- Removing a folder or an off-site copy offers **Undo** for a few seconds, instead of asking first.
- Make any backup the default one from Settings.

### Better
- A fresher look: softer colours, rounder cards and pill-shaped buttons.
- Messages appear at the bottom of the panel without moving the list, so a click never lands on a different row.

### Needs
- vivo 0.20.0 or newer for the Settings screen. If yours is older, Settings says so and tells you to run `vivo update`.

## 0.1.1 - 2026-12-15

### New
- A new icon: two pages, a copy of your files. The front page changes colour with how your backups are: green with a check when all is well, orange with `!` when something needs attention, blue with dots while a backup runs, and grey with `?` when Vivo cannot read vivo's status.
- Next to the icon, Vivo now shows only the number of problems.

## 0.1.0 - 2026-12-15

### New
- Vivo shows in the menu bar whether your backups are healthy: a ⚠ and the number of problems when something is wrong, ↻ while a backup runs.
- Click the icon for one card per task: its latest backup, each off-site copy and its recovery copy, worded as `vivo status` words them.
- **Back up now** starts the default backup, and each card starts its own. A task with a schedule runs the way its schedule does, so macOS lets it read the same folders.
- A notification tells you when a new problem appears.
- If `vivo` is missing or too old to report its status, Vivo says so and offers to update it.
- Vivo checks for updates and installs them when you ask. This needs `vivo` 0.19.0 or later.
