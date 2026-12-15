import type { Report, SnapshotHistory, Task, Verdict } from './vivo';

const DAY = 86400;

export interface Freshness {
  /** 0 (just now) to 1 (as old as vivo allows); more than that is capped. */
  fraction: number;
  verdict: Verdict;
}

/** How close a copy is to being stale. `maxAgeHours` is vivo's own limit (48 unless configured). */
export function freshness(at: number | null | undefined, now: number, maxAgeHours = 48): Freshness | null {
  if (at == null) return null;
  const fraction = Math.min(1, Math.max(0, (now - at) / (maxAgeHours * 3600)));
  return { fraction, verdict: fraction >= 1 ? 'problem' : fraction >= 0.75 ? 'note' : 'ok' };
}

/** The oldest of the copies a task has is how stale the task really is, so a bar shows that one. */
export function taskFreshness(task: Task, now: number, maxAgeHours = 48): Freshness | null {
  const times = [task.local?.latest_snapshot?.time, ...task.remotes.map((r) => r.last_ok_at)];
  const known = times.filter((t): t is number => typeof t === 'number');
  return known.length === 0 ? null : freshness(Math.min(...known), now, maxAgeHours);
}

export interface Tally { healthy: number; total: number; tasks: number }

/** Every place a task keeps a copy (the local repository and each remote) counted by whether it is fine. */
export function tally(report: Report): Tally {
  let healthy = 0;
  let total = 0;
  for (const task of report.tasks) {
    const verdicts: Verdict[] = [...(task.local ? [task.local.verdict] : []), ...task.remotes.map((r) => r.verdict)];
    total += verdicts.length;
    healthy += verdicts.filter((v) => v === 'ok').length;
  }
  return { healthy, total, tasks: report.tasks.length };
}

/** The newest snapshot of any task, in seconds, or null while the repositories have not been read. */
export function newestSnapshot(report: Report): number | null {
  const times = report.tasks.map((t) => t.local?.latest_snapshot?.time).filter((t): t is number => typeof t === 'number');
  return times.length ? Math.max(...times) : null;
}

export interface Day { start: number; count: number }

/** Snapshots per day for the last `days` days, oldest first; the last bar is today. */
export function snapshotDays(history: SnapshotHistory, now: number, days = 30): Day[] {
  const today = Math.floor(now / DAY) * DAY;
  const bars: Day[] = Array.from({ length: days }, (_, i) => ({ start: today - (days - 1 - i) * DAY, count: 0 }));
  for (const repo of history.repos) {
    if (repo.remote) continue;
    for (const snap of repo.snapshots) {
      const index = days - 1 - Math.floor((today - Math.floor(snap.time / DAY) * DAY) / DAY);
      if (index >= 0 && index < days) bars[index]!.count += 1;
    }
  }
  return bars;
}

/** Total snapshots kept, for the chart's caption. */
export const snapshotCount = (history: SnapshotHistory): number =>
  history.repos.filter((r) => !r.remote).reduce((n, r) => n + r.snapshots.length, 0);

/** "Dec 12" for a bar's tooltip. */
export const dayLabel = (start: number): string =>
  new Date(start * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
