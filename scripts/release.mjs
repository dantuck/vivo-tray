// The release feed: the notes for a version from CHANGELOG.md, and the `latest.json` the installed app reads.
// Pure functions, so they are tested; scripts/publish-release.mjs does the publishing.

export const REPO = 'dantuck/vivo-tray';

/** The "### Heading" sections of one version's entry, as Markdown, or null if CHANGELOG.md has none. */
export function notesFor(changelog, version) {
  const lines = changelog.split('\n');
  const start = lines.findIndex((line) => new RegExp(`^## ${version.replaceAll('.', '\\.')}( |$)`).test(line));
  if (start < 0) return null;
  const end = lines.findIndex((line, i) => i > start && line.startsWith('## '));
  const body = lines.slice(start + 1, end < 0 ? undefined : end).join('\n').trim();
  return body || null;
}

/** The date in "## x.y.z - YYYY-MM-DD", or null. */
export function dateFor(changelog, version) {
  const match = changelog.match(new RegExp(`^## ${version.replaceAll('.', '\\.')} - (\\d{4}-\\d{2}-\\d{2})`, 'm'));
  return match ? match[1] : null;
}

/** The static update file Tauri's updater reads. `signature` is the text of the `.sig` file. */
export function latestJson({ version, notes, date, signature, repo = REPO }) {
  if (!signature?.trim()) throw new Error('the update has no signature');
  return {
    version,
    notes,
    pub_date: new Date(`${date}T12:00:00Z`).toISOString(),
    platforms: {
      'darwin-aarch64': {
        signature: signature.trim(),
        url: `https://github.com/${repo}/releases/download/v${version}/Vivo.app.tar.gz`,
      },
    },
  };
}
