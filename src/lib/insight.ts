import { days as weekdays, dayName, parseSchedule } from './schedule';
import type { Report, SnapshotHistory, Task, Verdict } from './vivo';

const DAY = 86400;

export interface Freshness {
  /** 0 (just now) to 1 (as old as vivo allows); more than that is capped. */
  fraction: number;
  /** The age itself, in seconds. */
  age: number;
  verdict: Verdict;
}

/** How close a copy is to being stale. `maxAgeHours` is vivo's own limit (48 unless configured). */
export function freshness(at: number | null | undefined, now: number, maxAgeHours = 48): Freshness | null {
  if (at == null) return null;
  const age = Math.max(0, now - at);
  const fraction = Math.min(1, age / (maxAgeHours * 3600));
  return { fraction, age, verdict: fraction >= 1 ? 'problem' : fraction >= 0.75 ? 'note' : 'ok' };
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

export interface Day { start: number; end: number; count: number }

/** The start of the local day `back` days before the one `now` is in, in seconds. Built from a calendar date, so a
 *  daylight-saving change does not shift it. */
const dayStart = (now: number, back: number): number => {
  const d = new Date(now * 1000);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime() / 1000;
};

/** Snapshots per local day for the last `days` days, oldest first; the last bar is today. */
export function snapshotDays(history: SnapshotHistory, now: number, days = 30): Day[] {
  const bars: Day[] = Array.from({ length: days }, (_, i) => ({ start: dayStart(now, days - 1 - i), end: dayStart(now, days - 2 - i), count: 0 }));
  for (const repo of history.repos) {
    if (repo.remote) continue;
    for (const snap of repo.snapshots) {
      const bar = bars.find((b) => snap.time >= b.start && snap.time < b.end);
      if (bar) bar.count += 1;
    }
  }
  return bars;
}

/** Total snapshots kept, for the chart's caption. */
export const snapshotCount = (history: SnapshotHistory): number =>
  history.repos.filter((r) => !r.remote).reduce((n, r) => n + r.snapshots.length, 0);

/** "Dec 12" for a bar's tooltip. */
export const dayLabel = (start: number): string => new Date(start * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** "Mon" for the protection grid's columns. */
export const weekdayLabel = (start: number): string => new Date(start * 1000).toLocaleDateString(undefined, { weekday: 'short' });

/** A remote that is more than this much older than the local snapshot is "behind"; a normal sync lags by minutes. */
const BEHIND = 3600;

/** The oldest remote, when it trails the local snapshot; otherwise null, because then there is nothing to flag. */
export function remoteBehind(task: Task, now: number, maxAgeHours = 48): Freshness | null {
  const local = task.local?.latest_snapshot?.time;
  const synced = task.remotes.map((r) => r.last_ok_at).filter((t): t is number => typeof t === 'number');
  if (typeof local !== 'number' || synced.length === 0) return null;
  const oldest = Math.min(...synced);
  return local - oldest > BEHIND ? freshness(oldest, now, maxAgeHours) : null;
}

/** "remote 30h / 48h": how old the lagging remote is against what vivo allows. */
export function ageCaption(fresh: Freshness, maxAgeHours: number): string {
  const hours = Math.floor(fresh.age / 3600);
  const age = fresh.age < 3600 ? '<1h' : hours >= 48 ? `${Math.floor(hours / 24)}d` : `${hours}h`;
  return `remote ${age} / ${maxAgeHours}h`;
}

export interface Scheduled { when: string; /** The group that runs it, when the task has no schedule of its own. */ via: string | null }

/** What runs `task`: its own schedule, the unnamed one when it is the default task, or the schedule of a group that
 *  calls it. A current vivo says which groups (`runs_with`); an older one does not, and the report lists only tasks
 *  that back up something, so then the unnamed schedule is taken to be the default group's, which is a guess. */
export function scheduleFor(report: Report, task: Task): Scheduled | null {
  const own = report.schedules.find((s) => s.task === task.name)?.when;
  if (own) return { when: own, via: null };
  const unnamed = report.schedules.find((s) => s.task === null)?.when;
  if (report.default_task === task.name && unnamed) return { when: unnamed, via: null };
  if (task.runs_with) {
    for (const runner of task.runs_with) {
      const when = report.schedules.find((s) => (s.task ?? report.default_task) === runner)?.when;
      if (when) return { when, via: runner };
    }
    return null;
  }
  const fallback = report.default_task;
  return unnamed && fallback && !report.tasks.some((t) => t.name === fallback) ? { when: unnamed, via: fallback } : null;
}

/** The next time a `daily 03:00` / `weekly mon 03:00` schedule fires after `now`, in seconds. */
export function nextRun(when: string | null, now: number): number | null {
  if (!when) return null;
  const { at, weekly } = parseSchedule(when);
  const time = /^(\d{1,2}):(\d{2})$/.exec(at);
  if (!time) return null;
  const from = new Date(now * 1000);
  const weekday = weekly ? (weekdays.indexOf(weekly as (typeof weekdays)[number]) + 1) % 7 : null;
  for (let add = 0; add <= 7; add++) {
    const candidate = new Date(from.getFullYear(), from.getMonth(), from.getDate() + add, Number(time[1]), Number(time[2]));
    if (candidate.getTime() / 1000 <= now) continue;
    if (weekday !== null && candidate.getDay() !== weekday) continue;
    return candidate.getTime() / 1000;
  }
  return null;
}

/** "tomorrow 03:00 · in 9h" */
export function describeNext(next: number, now: number): string {
  const at = new Date(next * 1000);
  const today = new Date(now * 1000);
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const away = Math.round((midnight(at) - midnight(today)) / (DAY * 1000));
  const day = away <= 0 ? 'today' : away === 1 ? 'tomorrow' : dayName(weekdays[(at.getDay() + 6) % 7]!);
  const clock = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  const secs = next - now;
  const wait = secs < 3600 ? `in ${Math.max(1, Math.round(secs / 60))}m` : secs < 2 * DAY ? `in ${Math.round(secs / 3600)}h` : `in ${Math.round(secs / DAY)}d`;
  return `${day} ${clock} · ${wait}`;
}

/** A check that has not run for this long is worth a look; vivo may run it less often than a backup on purpose. */
const CHECK_STALE_DAYS = 14;

export interface Checked { at: number; verdict: Verdict }

/** When the repository was last verified (`restic check`), or null if vivo has never recorded one. */
export function lastChecked(task: Task, now: number): Checked | null {
  const at = task.steps?.check;
  if (typeof at !== 'number') return null;
  return { at, verdict: now - at > CHECK_STALE_DAYS * DAY ? 'note' : 'ok' };
}

export interface Gap { from: number; to: number }

/** How far back every scheduled run still has its own snapshot. vivo's `forget` keeps 7 dailies and 5 weeklies by
 *  default, so before this a long stretch is retention thinning, not a missed backup. */
export const gapWindowDays = (intervalHours: number): number => (intervalHours >= 168 ? 35 : 7);

/** How often a schedule is meant to produce a snapshot; unscheduled tasks get vivo's own age limit. */
export function intervalHours(when: string | null, maxAgeHours = 48): number {
  if (!when) return maxAgeHours;
  return parseSchedule(when).weekly ? 168 : 24;
}

/** Stretches with no snapshot for more than twice the schedule's interval, among the snapshots retention still
 *  keeps one per run of; oldest first. */
export function snapshotGaps(history: SnapshotHistory, interval: number, now: number): Gap[] {
  const since = now - gapWindowDays(interval) * DAY;
  const times = history.repos.filter((r) => !r.remote).flatMap((r) => r.snapshots.map((s) => s.time)).filter((t) => t >= since).sort((a, b) => a - b);
  const found: Gap[] = [];
  for (let i = 1; i < times.length; i++) {
    if (times[i]! - times[i - 1]! > 2 * interval * 3600) found.push({ from: times[i - 1]!, to: times[i]! });
  }
  return found;
}

/** Whether a day with no snapshot falls inside a gap, so the chart can mark it as unprotected. */
export const inGap = (gaps: Gap[], from: number, to: number): boolean => gaps.some((g) => g.from < to && g.to > from);

/** The longest of the gaps, or null. */
export const longestGap = (gaps: Gap[]): Gap | null => [...gaps].sort((a, b) => b.to - b.from - (a.to - a.from))[0] ?? null;

/** "4 days", "3 months": how far back a span reaches, coarse. */
export function span(secs: number): string {
  const d = Math.max(0, Math.floor(secs / DAY));
  if (d < 1) return 'less than a day';
  if (d < 60) return `${d} ${d === 1 ? 'day' : 'days'}`;
  if (d < 730) return `${Math.round(d / 30)} months`;
  return `${Math.round(d / 365)} years`;
}

/** The oldest local snapshot, so the panel can say how far back a restore reaches. */
export function oldestSnapshot(history: SnapshotHistory): number | null {
  const times = history.repos.filter((r) => !r.remote).flatMap((r) => r.snapshots.map((s) => s.time));
  return times.length ? Math.min(...times) : null;
}
