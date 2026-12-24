---
name: release-macos
description: >-
  Release a new version of the Vivo tray app (vivo-tray): bump the version,
  write the changelog, merge through a PR, tag, build and sign, notarize with
  Apple, and publish the GitHub release that installed copies update from. Use
  when the user says "release vivo-tray", "ship a new tray version", "bump to
  0.x.0", "why can't my tray see the update", or asks to build, notarize or
  publish the Mac app. vivo-tray has NO release-please or release CI: a merged
  PR or a pushed tag publishes nothing.
user-invocable: true
---

# Release the Vivo tray app

The procedure of record is `docs/how-to/release-macos.md`; this skill is the
order to run it in and the checks between steps. Run it on the Mac that has the
"Developer ID Application" certificate, the `notarytool` keychain profile and
`secrets/tauri-updater.env`. Work from `vivo-tray/` (its own git repo).

## Rules that matter

- **Nothing is automatic.** Installed copies update only once `pnpm publish-release --publish` has made a GitHub release with `latest.json`. Merging the version PR or pushing `v0.x.0` does not.
- **Two steps cannot be undone: notarizing and publishing.** Get an explicit "yes" for each, in this conversation, before running it. Approval for one does not cover the other.
- `main` takes changes through PRs. Never commit the bump to `main` directly.
- Commit messages follow Conventional Commits, with no `Co-Authored-By` or AI attribution. The release commit is `chore: release X.Y.Z`.
- Never enter or print the updater key or its password. `build-macos` reads them from the sops file itself.
- If the release needs a newer `vivo`, confirm that vivo release is published first (`gh release view` in `vivo-cli`).

## Steps

1. **Preflight.** On `main`, clean, equal to `origin/main`. `pnpm verify` passes. Check `git log <last tag>..HEAD` for what is new. Pick the version by SemVer (new feature → minor).
2. **Branch** `release/X.Y.Z`. Run `pnpm bump-version X.Y.Z` (sets package.json, tauri.conf.json, Cargo.toml, Cargo.lock).
3. **Changelog.** Add `## X.Y.Z - YYYY-MM-DD` to the top of `CHANGELOG.md` (today's date). Format is parsed by `scripts/release.mjs`: `### New` / `### Better` / `### Needs` headings, one `- item` per line, written for people who use Vivo, `` `backticks` `` the only formatting. Only describe things that exist in the app (check the UI text). Show the draft to the user and wait for approval.
4. **Commit and PR.** Commit `chore: release X.Y.Z`, push, open the PR, wait for CI (`gh pr checks <n> --watch`), then rebase-merge when the user has said to. Delete the `release/X.Y.Z` branch afterwards.
5. **Tag.** `git checkout main && git pull --ff-only`, confirm the version files say X.Y.Z, then a lightweight tag (matching `v0.1.0`/`v0.1.1`): `git tag vX.Y.Z`, `git push origin vX.Y.Z`.
6. **Build.** `pnpm build-macos`, in the background with output to a log; it compiles a release build and takes minutes. It signs only. It must finish before the next step: look for `Built …Vivo.app` and a `.dmg` named `Vivo_X.Y.Z_aarch64.dmg` (an older `.dmg` can be sitting there). Check `codesign --verify --deep --strict` and the app's `CFBundleShortVersionString`.
7. **Notarize (ask first).** `pnpm notarize-macos`, in the background. It uploads, waits for Apple, staples, and checks with `spctl`. Require: status `Accepted`, "The staple and validate action worked", and `source=Notarized Developer ID`. On `Invalid`, stop and show Apple's log (`xcrun notarytool log <id> --keychain-profile lantern-notary`).
8. **Dry run.** `pnpm publish-release` (no flag). Check it lists the `.dmg`, `Vivo.dmg`, `Vivo.app.tar.gz`, its `.sig` and `latest.json`, and that the notes are the new entry.
9. **Publish (ask first).** `pnpm publish-release --publish`.
10. **Verify.** `gh release view vX.Y.Z` shows 5 assets (the versioned `.dmg`, an identical `Vivo.dmg`, the tarball, its `.sig`, `latest.json`), not a draft. `curl -sIL https://github.com/dantuck/vivo-tray/releases/latest/download/Vivo.dmg` answers 200: the website's download button links it. `curl -sL https://github.com/dantuck/vivo-tray/releases/latest/download/latest.json` reports version X.Y.Z. Installed copies offer the update on their next check, or from **Check for updates…**.

11. **Clean up.** Only after step 10 shows the release is live, delete the build output: `pnpm tidy --published --yes`. The signed `Vivo.app` in it is indexed by Spotlight and registered with macOS under the same bundle id as `/Applications/Vivo.app`, so searches and `open -a Vivo` can find the wrong copy. It is git-ignored and `pnpm build-macos` makes it again; keep the rest of `src-tauri/target` so the next build stays fast. Then run `pnpm tidy --yes` for the routine cleanup (it also removes the debug app bundle). If either refuses because something is running, leave that process alone and say so. Check with `mdfind "kMDItemKind == 'Application' && kMDItemFSName == 'Vivo*'"` that only `/Applications/Vivo.app` is left.

## Checks and gotchas

- "My installed copy doesn't see the update": look at `gh release list` first. If the newest release is the old version, step 9 hasn't run.
- The repo must stay public, or the feed address needs a sign-in.
- Do not delete `secrets/`; it is git-ignored and the only copy of the updater key besides the user's backup. Losing it means installed copies can never update again.
- Untried on a real install unless the user says otherwise: updating an older copy to the new one. Suggest trying it.
- Stop only processes you started (by pid or task id).
