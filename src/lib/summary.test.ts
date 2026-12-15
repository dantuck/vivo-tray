import { describe, expect, it } from 'vitest';
import { ago, byUrgency, headline, orderTasks, remoteName, scheduleLine } from './summary';
import type { Report, Task } from './vivo';

const task = (name: string, extra: Partial<Task> = {}): Task => ({
  name, local: null, remotes: [], last_run: { at: null, verdict: 'ok', error: null, warnings: [], message: null }, running: false, problems: 0, ...extra,
});
const report = (extra: Partial<Report> = {}): Report => ({
  schema: 1, vivo_version: '0.19.0', generated_at: 0, repos_checked: true, ok: true, problems: 0, tasks: [], schedules: [], running: [], ...extra,
});

describe('ago', () => {
  it('is coarse, like vivo status', () => {
    expect(ago(5)).toBe('just now');
    expect(ago(60)).toBe('1 minute ago');
    expect(ago(3 * 3600 + 10)).toBe('3 hours ago');
    expect(ago(2 * 86400)).toBe('2 days ago');
    expect(ago(-5)).toBe('just now');
  });
});

describe('remoteName', () => {
  it('drops the scheme', () => {
    expect(remoteName('rustfs:https://host.example/synology')).toBe('host.example/synology');
    expect(remoteName('b2:dantuck-filecabinet:synology')).toBe('b2 dantuck-filecabinet:synology');
    expect(remoteName('s3:https://s3.amazonaws.com/bucket')).toBe('s3.amazonaws.com/bucket');
  });
});

describe('headline', () => {
  it('says what is happening, then what is wrong, then that all is well', () => {
    expect(headline(report())).toEqual({ tone: 'ok', text: 'All backups are healthy' });
    expect(headline(report({ problems: 1 })).text).toBe('1 problem');
    expect(headline(report({ problems: 3 })).text).toBe('3 problems');
    const running = [{ pid: 1, task: 'backup', current: 'synology', started_at: 0 }];
    expect(headline(report({ problems: 3, running }))).toEqual({ tone: 'busy', text: 'Backing up synology…' });
  });
});

describe('ordering', () => {
  it('puts problems first, then running tasks, keeping the config order otherwise', () => {
    const tasks = [task('a'), task('b', { running: true }), task('c', { problems: 2 }), task('d')];
    expect(orderTasks(tasks).map((t) => t.name)).toEqual(['c', 'b', 'a', 'd']);
  });
  it('sorts rows by urgency without changing the original', () => {
    const rows = [{ verdict: 'ok' as const }, { verdict: 'problem' as const }, { verdict: 'note' as const }];
    expect(byUrgency(rows).map((r) => r.verdict)).toEqual(['problem', 'note', 'ok']);
    expect(rows[0]?.verdict).toBe('ok');
  });
});

describe('scheduleLine', () => {
  it('names the default task and says when nothing is scheduled', () => {
    expect(scheduleLine(report())).toBe('Not scheduled');
    const schedules = [{ task: null, when: 'daily 03:00', backend: 'launchd' }, { task: 'photos', when: 'daily 02:00', backend: 'launchd' }];
    expect(scheduleLine(report({ schedules }))).toBe('default daily 03:00 · photos daily 02:00');
  });
});
