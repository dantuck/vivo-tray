// Publishes the build in src-tauri/target/release/bundle as a GitHub release, which is where installed copies
// look for updates (plugins.updater.endpoints). Without --publish it only says what it would do.
// Run after `pnpm build-macos` and `pnpm notarize-macos`. Needs the GitHub CLI, signed in.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO, dateFor, latestJson, notesFor } from './release.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const bundle = join(root, 'src-tauri/target/release/bundle');
const publish = process.argv.includes('--publish');
const fail = (message) => { console.error(message); process.exit(1); };

const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
const notes = notesFor(changelog, version);
const date = dateFor(changelog, version);
if (!notes || !date) fail(`CHANGELOG.md has no "## ${version} - YYYY-MM-DD" entry. Every release needs one.`);

const tarball = join(bundle, 'macos/Vivo.app.tar.gz');
const signatureFile = `${tarball}.sig`;
const dmg = existsSync(join(bundle, 'dmg')) ? readdirSync(join(bundle, 'dmg')).filter((f) => f.endsWith('.dmg') && f.includes(`_${version}_`)).map((f) => join(bundle, 'dmg', f))[0] : undefined;
if (!existsSync(tarball) || !existsSync(signatureFile)) fail('No signed update in the bundle folder. Run pnpm build-macos (without --no-updater) first.');
if (!dmg) fail(`No .dmg for ${version}. Run pnpm build-macos first, and pnpm notarize-macos.`);

const feed = join(bundle, 'latest.json');
writeFileSync(feed, `${JSON.stringify(latestJson({ version, notes, date, signature: readFileSync(signatureFile, 'utf8') }), null, 2)}\n`);

// The same disk image under a name without a version, so https://github.com/<repo>/releases/latest/download/Vivo.dmg is
// always the newest build and the website's download button never has to be rebuilt.
const stableDmg = join(bundle, 'Vivo.dmg');
copyFileSync(dmg, stableDmg);

const files = [dmg, stableDmg, tarball, signatureFile, feed];
console.log(`Release v${version} of ${REPO}:\n${files.map((f) => `  ${f}`).join('\n')}\n\nNotes:\n${notes}\n`);
if (!publish) {
  console.log('Not published. Add --publish to create the release. A release is public and installed copies will offer it.');
  process.exit(0);
}
execFileSync('gh', ['release', 'create', `v${version}`, '--repo', REPO, '--title', `Vivo ${version}`, '--notes', notes, ...files], { stdio: 'inherit' });
