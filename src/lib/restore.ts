/** The pure parts of the restore screen: how things are named and grouped. */

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

/** `1.4 GB`: base 1000, the way macOS shows sizes. */
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return '—';
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${unit === 0 || value >= 100 ? Math.round(value) : value.toFixed(1)} ${UNITS[unit]}`;
}

export interface Crumb { name: string; path: string }

/** The folders leading to `dir`, from the top: `/a/b` is `/`, `a`, `b`. */
export function crumbs(dir: string): Crumb[] {
  const parts = dir.split('/').filter(Boolean);
  return [{ name: '/', path: '/' }, ...parts.map((name, i) => ({ name, path: `/${parts.slice(0, i + 1).join('/')}` }))];
}

/** Where to start looking inside a snapshot: the folder it backed up, when it backed up just one. */
export function startFolder(paths: string[] | undefined): string {
  return paths && paths.length === 1 && paths[0]!.startsWith('/') ? paths[0]! : '/';
}

export interface Snap { id: string; time: number; paths?: string[] }
export interface DayGroup { start: number; snapshots: Snap[] }

/** Snapshots newest first, grouped by local day. */
export function groupByDay(snapshots: Snap[]): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const snap of [...snapshots].sort((a, b) => b.time - a.time)) {
    const d = new Date(snap.time * 1000);
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 1000;
    const last = groups[groups.length - 1];
    if (last && last.start === start) last.snapshots.push(snap);
    else groups.push({ start, snapshots: [snap] });
  }
  return groups;
}

/** The clock time of a snapshot, such as `2:05 AM`. */
export const clock = (time: number): string => new Date(time * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** What to call a few chosen items in a sentence: `a.txt`, or `a.txt and 2 more`. */
export function describeItems(paths: string[]): string {
  const names = paths.map((p) => p.split('/').filter(Boolean).pop() ?? p);
  if (names.length <= 1) return names[0] ?? 'nothing';
  return `${names[0]} and ${names.length - 1} more`;
}

export const OVERWRITE: Array<{ value: 'never' | 'if-newer' | 'if-changed' | 'always'; label: string }> = [
  { value: 'never', label: 'Keep files that are already there' },
  { value: 'if-newer', label: 'Replace only if the backup’s copy is newer' },
  { value: 'if-changed', label: 'Replace if the content differs' },
  { value: 'always', label: 'Replace everything' },
];
