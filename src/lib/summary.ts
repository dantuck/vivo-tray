import type { Health, Report, Remote, Task, Verdict } from './vivo';

/** "3 hours ago", coarse on purpose, like `vivo status`. */
export function ago(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  if (s < 60) return 'just now';
  const [n, unit] = s < 3600 ? [Math.floor(s / 60), 'minute'] : s < 86400 ? [Math.floor(s / 3600), 'hour'] : [Math.floor(s / 86400), 'day'];
  return `${n} ${unit}${n === 1 ? '' : 's'} ago`;
}

/** `1 snapshot`, `2 snapshots`. */
export const plural = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** `rustfs:https://host/bucket` becomes `host/bucket`; `b2:bucket:path` becomes `b2 bucket:path`. */
export function remoteName(url: string): string {
  const rest = url.replace(/^[a-z0-9]+:(?=https?:)/i, '').replace(/^https?:\/\//, '');
  return rest.startsWith('b2:') ? `b2 ${rest.slice(3)}` : rest;
}

export interface Headline { tone: 'ok' | 'problem' | 'busy'; text: string }

/** What the top of the panel says. */
export function headline(report: Report): Headline {
  const running = report.running[0];
  if (running) {
    return { tone: 'busy', text: running.current === running.task ? `Backing up ${running.task}…` : `Backing up ${running.current}…` };
  }
  if (report.problems > 0) return { tone: 'problem', text: report.problems === 1 ? '1 problem' : `${report.problems} problems` };
  return { tone: 'ok', text: 'All backups are healthy' };
}

/** The remotes of a task that need a look first: problems, then notes, then the rest. */
export function byUrgency<T extends { verdict: Verdict }>(rows: T[]): T[] {
  const rank: Record<Verdict, number> = { problem: 0, note: 1, ok: 2 };
  return [...rows].sort((a, b) => rank[a.verdict] - rank[b.verdict]);
}

/** Tasks that are being worked on or have something wrong come first; the rest keep their order. */
export function orderTasks(tasks: Task[]): Task[] {
  const rank = (t: Task) => (t.problems > 0 ? 0 : t.running ? 1 : 2);
  return tasks.map((t, i) => ({ t, i })).sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i).map(({ t }) => t);
}

/** Whether a remote's recovery copy deserves a row: only when it is not fine. */
export const recoveryNeedsAttention = (r: Remote): boolean => !!r.recovery && r.recovery.verdict !== 'ok';

/** `daily 03:00 · photos daily 02:00` */
export function scheduleLine(report: Report): string {
  if (report.schedules.length === 0) return 'Not scheduled';
  return report.schedules.map((s) => `${s.task ?? 'default'} ${s.when ?? ''}`.trim()).join(' · ');
}

/** macOS stopped a backup reading a folder: vivo's own words, from its blocked-folder message. */
export const permissionBlocked = (task: Task): boolean => /not allowed to read|macOS is blocking/i.test(task.last_run.error ?? '');

export interface Check { ok: boolean; label: string; detail?: string }

/** The checklist the setup card shows. */
export function setupChecks(h: Health): Check[] {
  const checks: Check[] = [
    h.vivo ? { ok: true, label: `vivo ${h.vivo} is installed` } : { ok: false, label: 'vivo is not installed' },
  ];
  if (h.vivo) {
    checks.push(h.reports ? { ok: true, label: 'vivo can report its status' } : { ok: false, label: 'vivo cannot report its status', ...(h.error ? { detail: h.error } : {}) });
  }
  for (const tool of h.tools) checks.push({ ok: tool.found, label: tool.found ? `${tool.name} found` : `${tool.name} not found` });
  return checks;
}

/** `42%` of a download, or nothing when its size is unknown. */
export const percent = (downloaded: number, total: number | null): string => (total ? `${Math.min(100, Math.round((downloaded * 100) / total))}%` : '');

/** "42s", "2m 14s", "1h 05m": how long a backup has run. */
export function elapsed(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`;
}
