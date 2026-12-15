import { describe, expect, it } from 'vitest';
import { ago, byUrgency, elapsed, headline, orderTasks, percent, permissionBlocked, remoteName, scheduleLine, setupChecks } from './summary';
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

describe('permissionBlocked', () => {
  it('recognises the blocked-folder failure by vivo\'s own words', () => {
    const failed = (error: string | null) => task('t', { last_run: { at: 1, verdict: 'problem', error, warnings: [], message: null } });
    expect(permissionBlocked(failed("vivo is not allowed to read '/Users/me/Documents'"))).toBe(true);
    expect(permissionBlocked(failed('macOS is blocking access. Add the app...'))).toBe(true);
    expect(permissionBlocked(failed('1 remote sync(s) failed'))).toBe(false);
    expect(permissionBlocked(failed(null))).toBe(false);
  });
});

describe('setupChecks', () => {
  const health = (extra: Partial<import('./vivo').Health> = {}) => ({
    vivo: '0.18.2', reports: false, error: 'This version of vivo cannot report in JSON.', outdated: true,
    tools: [{ name: 'restic', found: true }, { name: 'sops', found: false }, { name: 'age', found: true }], ...extra,
  });
  it('lists what is fine and what is not, with the reason', () => {
    const checks = setupChecks(health());
    expect(checks.map((c) => [c.ok, c.label])).toEqual([
      [true, 'vivo 0.18.2 is installed'], [false, 'vivo cannot report its status'],
      [true, 'restic found'], [false, 'sops not found'], [true, 'age found'],
    ]);
    expect(checks[1]?.detail).toContain('cannot report in JSON');
  });
  it('does not ask about status when vivo is missing', () => {
    expect(setupChecks(health({ vivo: null })).map((c) => c.label)[0]).toBe('vivo is not installed');
    expect(setupChecks(health({ vivo: null })).some((c) => c.label.includes('report'))).toBe(false);
  });
});

describe('percent', () => {
  it('shows progress only when the size is known', () => {
    expect(percent(50, 200)).toBe('25%');
    expect(percent(500, 200)).toBe('100%');
    expect(percent(50, null)).toBe('');
  });
});

describe('elapsed', () => {
  it('counts seconds, then minutes, then hours', () => {
    expect(elapsed(42)).toBe('42s');
    expect(elapsed(134)).toBe('2m 14s');
    expect(elapsed(3900)).toBe('1h 05m');
    expect(elapsed(-5)).toBe('0s');
  });
});
