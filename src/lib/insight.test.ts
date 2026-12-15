import { describe, expect, it } from 'vitest';
import { freshness, snapshotDays, tally, taskFreshness } from './insight';
import type { Report, Task } from './vivo';

const HOUR = 3600;
const task = (extra: Partial<Task> = {}): Task => ({
  name: 't', local: { verdict: 'ok', state: 'fresh', message: '', latest_snapshot: { id: 'a', time: 100 } }, remotes: [],
  last_run: { at: 1, verdict: 'ok', error: null, warnings: [], message: null }, running: false, problems: 0, ...extra,
});

describe('freshness', () => {
  it('is a share of the allowed age, and turns from ok to note to problem', () => {
    expect(freshness(0, 12 * HOUR, 48)).toEqual({ fraction: 0.25, verdict: 'ok' });
    expect(freshness(0, 40 * HOUR, 48)?.verdict).toBe('note');
    expect(freshness(0, 100 * HOUR, 48)).toEqual({ fraction: 1, verdict: 'problem' });
  });
  it('is unknown without a time', () => expect(freshness(null, 5)).toBeNull());
  it('follows the oldest copy of a task', () => {
    const t = task({ remotes: [{ url: 'x', verdict: 'ok', state: 'synced', message: '', recovery: null, last_ok_at: 100 - 24 * HOUR }] });
    expect(taskFreshness(t, 100, 48)?.fraction).toBe(0.5 + 0);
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
  const DAY = 86400;
  it('buckets local snapshots by day, ignoring remotes and the too old', () => {
    const now = 40 * DAY + 5;
    const history = {
      repos: [
        { remote: false, error: null, snapshots: [{ id: 'a', time: 40 * DAY + 1 }, { id: 'b', time: 40 * DAY + 9 }, { id: 'c', time: 38 * DAY }, { id: 'd', time: 1 }] },
        { remote: true, error: null, snapshots: [{ id: 'e', time: 40 * DAY }] },
      ],
    };
    const days = snapshotDays(history, now, 30);
    expect(days).toHaveLength(30);
    expect(days[29]!.count).toBe(2);
    expect(days[27]!.count).toBe(1);
    expect(days.reduce((n, d) => n + d.count, 0)).toBe(3);
  });
});
