# Release notes

<!-- Newest first. scripts/release.mjs reads this: "## x.y.z - YYYY-MM-DD", then "### Heading" and one "- item" per line.
     Write for people who use Vivo, not for developers. `backticks` are the only formatting. -->

## 0.4.0 - 2026-12-16

### New
- You can now get files back from your backups. Click **Restore…** on a backup, or a bar in its history chart, then pick a snapshot, browse it and tick the files or folders you want.
- Restored files go into a new folder unless you choose otherwise. Putting them back where they came from asks you to say what happens to files already there, and **Preview** shows what would happen without writing anything.
- **Everything…** copies a whole snapshot into a new or empty folder, after checking there is room.
- If a backup has an off-site copy, you can restore from that instead of this Mac.

### Needs
- vivo 0.22.0 or newer to restore. Run `vivo update` to get it. With an older vivo the Restore buttons are turned off and the rest works as before.

## 0.3.3 - 2026-12-16

### Better
- A backup with no schedule of its own now shows the right "Next backup" time. If it runs as part of a group, Vivo says which group runs it; if nothing runs it, it no longer guesses.

### Needs
- vivo 0.21.0 or newer for that. Run `vivo update` to get it. With an older vivo the panel works as before.

## 0.3.2 - 2026-12-15

### New
- Each off-site copy in an open backup has its own **Verify** button. It checks that the copy is in good shape without downloading any of your data, and says what it found right under that copy.

### Better
- The "Next backup" line for a backup that runs as part of a group now has the spacing it should.

## 0.3.1 - 2026-12-15

### Better
- In System Settings, under Login Items & Extensions, Vivo now appears as Vivo with its own icon, instead of under the developer's name with a blank icon. An existing entry is fixed the next time Vivo starts.

## 0.3.0 - 2026-12-15

### New
- The panel now shows at a glance how your backups are doing. A ring at the top has one segment for each copy, coloured by how it is doing, and hovering a segment names the copy.
- A grid of the last seven days sits above your backups: one row for each, one cell for each day. Green means a snapshot was made, and amber means a day was missed. Click a row, or a segment of the ring, to open that backup.
- Each backup folds down to two lines and opens on a click, with **Expand all** and **Collapse all** for the lot. Backups that need a look open themselves.
- A bar under each backup shows how old its oldest copy is compared with the age Vivo allows. When an off-site copy falls behind, it says how far.
- Open a backup to see when it runs next, when it was last checked, and a chart of the snapshots from the last 30 days, with how far back you can restore and any day a backup was missed.
- **Verify now** reads back a sample of a backup to confirm it is intact, and says what it found. It waits while a backup is running.
- While a backup runs, the top of the panel shows how long it has been running.

### Better
- Backups that run as part of a group show when the group runs.
- The panel shows placeholders while it reads your backups, instead of a blank space.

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
