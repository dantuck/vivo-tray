import { describe, expect, it } from 'vitest';
import { ageCaption, describeNext, freshness, inGap, intervalHours, lastChecked, longestGap, nextRun, remoteBehind, scheduleFor, snapshotGaps, span, snapshotDays, tally, taskFreshness } from './insight';
import type { Report, Task } from './vivo';

const HOUR = 3600;
const task = (extra: Partial<Task> = {}): Task => ({
  name: 't', local: { verdict: 'ok', state: 'fresh', message: '', latest_snapshot: { id: 'a', time: 100 } }, remotes: [],
  last_run: { at: 1, verdict: 'ok', error: null, warnings: [], message: null }, running: false, problems: 0, ...extra,
});

describe('freshness', () => {
  it('is a share of the allowed age, and turns from ok to note to problem', () => {
    expect(freshness(0, 12 * HOUR, 48)).toEqual({ fraction: 0.25, age: 12 * HOUR, verdict: 'ok' });
    expect(freshness(0, 40 * HOUR, 48)?.verdict).toBe('note');
    expect(freshness(0, 100 * HOUR, 48)).toEqual({ fraction: 1, age: 100 * HOUR, verdict: 'problem' });
  });
  it('is unknown without a time', () => expect(freshness(null, 5)).toBeNull());
  it('follows the oldest copy of a task', () => {
    const t = task({ remotes: [{ url: 'x', verdict: 'ok', state: 'synced', message: '', recovery: null, last_ok_at: 100 - 24 * HOUR }] });
    expect(taskFreshness(t, 100, 48)?.fraction).toBe(0.5 + 0);
  });
});

describe('ageCaption', () => {
  const cap = (h: number) => ageCaption(freshness(0, h * HOUR, 48)!, 48);
  it('reads hours against the limit, and days once past two', () => {
    expect(ageCaption(freshness(0, 600, 48)!, 48)).toBe('remote <1h / 48h');
    expect(cap(3)).toBe('remote 3h / 48h');
    expect(cap(72)).toBe('remote 3d / 48h');
  });
});

describe('remoteBehind', () => {
  const remote = (at: number) => ({ url: 'x', verdict: 'ok' as const, state: 'synced' as const, message: '', recovery: null, last_ok_at: at });
  it('flags only a remote that trails the local snapshot by more than an hour', () => {
    expect(remoteBehind(task({ remotes: [remote(100 - 60)] }), 200)).toBeNull();
    expect(remoteBehind(task({ remotes: [remote(100 - 5 * HOUR)] }), 100 + HOUR)?.age).toBe(6 * HOUR);
    expect(remoteBehind(task(), 200)).toBeNull();
  });
});

describe('tally', () => {
  it('counts each local repository and remote as a place', () => {
    const bad = task({ remotes: [{ url: 'x', verdict: 'problem', state: 'failed', message: '', recovery: null }] });
    const report = { tasks: [task(), bad] } as Report;
    expect(tally(report)).toEqual({ healthy: 2, total: 3, tasks: 2 });
  });
});

describe('snapshotDays', () => {
  const at = (d: number, h: number) => new Date(2026, 10, d, h).getTime() / 1000;
  it('buckets local snapshots by local day, ignoring remotes and the too old', () => {
    const now = at(30, 12);
    const history = {
      repos: [
        { remote: false, error: null, snapshots: [{ id: 'a', time: at(30, 0) + 60 }, { id: 'b', time: at(30, 9) }, { id: 'c', time: at(28, 23) }, { id: 'd', time: at(1, 1) }] },
        { remote: true, error: null, snapshots: [{ id: 'e', time: at(30, 1) }] },
      ],
    };
    const days = snapshotDays(history, now, 14);
    expect(days).toHaveLength(14);
    expect(days[13]!.count).toBe(2);
    expect(days[11]!.count).toBe(1);
    expect(days.reduce((n, d) => n + d.count, 0)).toBe(3);
    expect(days[13]!.end).toBeGreaterThan(now);
  });
});

const local = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime() / 1000;

describe('next run', () => {
  it('is the coming occurrence of a daily time', () => {
    expect(nextRun('daily 03:00', local(2026, 12, 15, 14))).toBe(local(2026, 12, 16, 3));
    expect(nextRun('daily 03:00', local(2026, 12, 15, 1))).toBe(local(2026, 12, 15, 3));
  });
  it('finds the weekday of a weekly one', () => {
    // 2026-12-15 is a Tuesday; the next Monday is the 21st.
    expect(nextRun('weekly mon 02:00', local(2026, 12, 15, 14))).toBe(local(2026, 12, 21, 2));
    expect(nextRun('weekly sun 02:00', local(2026, 12, 15, 14))).toBe(local(2026, 12, 20, 2));
  });
  it('is unknown without a usable schedule', () => {
    expect(nextRun(null, 5)).toBeNull();
    expect(nextRun('daily soon', 5)).toBeNull();
  });
  it('says the day, the time and how long to wait', () => {
    const now = local(2026, 12, 15, 14);
    expect(describeNext(local(2026, 12, 16, 3), now)).toBe('tomorrow 03:00 · in 13h');
    expect(describeNext(local(2026, 12, 15, 15, 30), now)).toBe('today 15:30 · in 90m'.replace('90m', '2h'));
    expect(describeNext(local(2026, 12, 21, 2), now)).toBe('Monday 02:00 · in 6d');
  });
});

describe('scheduleFor', () => {
  const report = (names: string[], defaultTask = 'backup') =>
    ({ default_task: defaultTask, tasks: names.map((name) => task({ name })), schedules: [{ task: null, when: 'daily 03:00', backend: 'launchd' }, { task: 'photos', when: 'weekly mon 02:00', backend: 'launchd' }] }) as Report;
  it('gives a task its own schedule first', () => {
    const r = report(['photos', 'filecabinet']);
    expect(scheduleFor(r, task({ name: 'photos' }))).toEqual({ when: 'weekly mon 02:00', via: null });
  });
  it('gives the default task the unnamed schedule', () => {
    expect(scheduleFor(report(['backup']), task({ name: 'backup' }))).toEqual({ when: 'daily 03:00', via: null });
  });
  it('gives the tasks of a default group its schedule, and says so', () => {
    expect(scheduleFor(report(['photos', 'filecabinet']), task({ name: 'filecabinet' }))).toEqual({ when: 'daily 03:00', via: 'backup' });
  });
  it('knows nothing when the default is itself a listed task that is another one', () => {
    expect(scheduleFor(report(['backup', 'other']), task({ name: 'other' }))).toBeNull();
  });
  it('trusts what vivo says runs a task, and guesses only when vivo does not say', () => {
    const r = report(['photos', 'filecabinet', 'lonely']);
    // Told: backup runs it, so its time is the unnamed schedule's.
    expect(scheduleFor(r, task({ name: 'filecabinet', runs_with: ['backup'] }))).toEqual({ when: 'daily 03:00', via: 'backup' });
    // Told: nothing runs it, so the guess about the default group is not made.
    expect(scheduleFor(r, task({ name: 'lonely', runs_with: [] }))).toBeNull();
    // Not told (an older vivo): the guess.
    expect(scheduleFor(r, task({ name: 'lonely' }))).toEqual({ when: 'daily 03:00', via: 'backup' });
  });
  it('finds a named group\'s own schedule through runs_with', () => {
    const r = { default_task: 'backup', tasks: [task({ name: 'a' })], schedules: [{ task: 'nightly', when: 'weekly sun 04:00', backend: 'launchd' }] } as Report;
    expect(scheduleFor(r, task({ name: 'a', runs_with: ['nightly'] }))).toEqual({ when: 'weekly sun 04:00', via: 'nightly' });
  });
});

describe('integrity check', () => {
  const DAY = 86400;
  it('is fine for two weeks and then worth a look, and unknown when never recorded', () => {
    expect(lastChecked(task({ steps: { check: 0 } }), 3 * DAY)?.verdict).toBe('ok');
    expect(lastChecked(task({ steps: { check: 0 } }), 20 * DAY)?.verdict).toBe('note');
    expect(lastChecked(task(), 5)).toBeNull();
  });
});

describe('gaps', () => {
  const DAY = 86400;
  const history = (times: number[]) => ({ repos: [{ remote: false, error: null, snapshots: times.map((time, i) => ({ id: String(i), time })) }] });
  it('are stretches longer than twice the schedule interval', () => {
    const gaps = snapshotGaps(history([0, DAY, 2 * DAY, 7 * DAY, 8 * DAY]), 24, 9 * DAY);
    expect(gaps).toEqual([{ from: 2 * DAY, to: 7 * DAY }]);
    expect(snapshotGaps(history([0, DAY, 2 * DAY]), 24, 3 * DAY)).toEqual([]);
  });
  it('ignore what retention has thinned out, older than the daily window', () => {
    expect(snapshotGaps(history([0, 20 * DAY, 29 * DAY, 30 * DAY]), 24, 31 * DAY)).toEqual([]);
  });
  it('allow a week between snapshots for a weekly schedule', () => {
    expect(intervalHours('weekly mon 02:00')).toBe(168);
    expect(intervalHours('daily 03:00')).toBe(24);
    expect(intervalHours(null, 48)).toBe(48);
  });
  it('mark the days inside them, and the longest recent one is reported', () => {
    const gaps = [{ from: 2 * DAY, to: 7 * DAY }];
    expect(inGap(gaps, 4 * DAY, 5 * DAY)).toBe(true);
    expect(inGap(gaps, 9 * DAY, 10 * DAY)).toBe(false);
    expect(longestGap([...gaps, { from: 0, to: DAY }])).toEqual(gaps[0]);
    expect(longestGap([])).toBeNull();
  });
  it('are described in days or months', () => {
    expect(span(5 * DAY)).toBe('5 days');
    expect(span(120 * DAY)).toBe('4 months');
  });
});
