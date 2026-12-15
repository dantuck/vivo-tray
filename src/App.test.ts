import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Report, Task } from './lib/vivo';

const calls: Array<[string, unknown]> = [];
let reply: (command: string, args: unknown) => unknown = () => undefined;

vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (command: string, args: unknown) => {
    calls.push([command, args]);
    const value = reply(command, args);
    // Tauri rejects with the command's error string.
    if (value instanceof Error) throw value.message;
    return value;
  },
}));
vi.mock('@tauri-apps/api/event', () => ({ listen: async () => () => {} }));

import App from './App.svelte';

const task = (name: string, extra: Partial<Task> = {}): Task => ({
  name,
  local: { verdict: 'ok', state: 'fresh', message: 'snapshot taken 2 hours ago' },
  remotes: [],
  last_run: { at: 1, verdict: 'ok', error: null, warnings: [], message: null },
  running: false,
  problems: 0,
  ...extra,
});
const report = (extra: Partial<Report> = {}): Report => ({
  schema: 1, vivo_version: '0.19.0', generated_at: Date.now() / 1000, repos_checked: true, ok: true, problems: 0,
  tasks: [task('photos')], schedules: [{ task: null, when: 'daily 03:00', backend: 'launchd' }], running: [], ...extra,
});

beforeEach(() => { calls.length = 0; });
afterEach(cleanup);

describe('the panel', () => {
  it('says all is well, and offers to back up', async () => {
    reply = () => report();
    render(App);
    expect(await screen.findByText('All backups are healthy')).toBeTruthy();
    expect(screen.getByText('photos')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Back up now' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('shows what is wrong first, in vivo\'s own words', async () => {
    const failing = task('filecabinet', {
      problems: 1,
      remotes: [{ url: 'rustfs:https://host/filecabinet', verdict: 'problem', state: 'failed', message: 'last sync FAILED 6 hours ago: boom', recovery: null }],
    });
    reply = () => report({ problems: 1, ok: false, tasks: [task('photos'), failing] });
    render(App);
    expect(await screen.findByText('1 problem')).toBeTruthy();
    expect(screen.getByText(/last sync FAILED 6 hours ago: boom/)).toBeTruthy();
    const cards = screen.getAllByRole('region').map((c) => c.getAttribute('aria-label'));
    expect(cards).toEqual(['filecabinet', 'photos']);
  });

  it('cannot start a second backup while one is running', async () => {
    reply = () => report({ tasks: [task('photos', { running: true })], running: [{ pid: 1, task: 'photos', current: 'photos', started_at: 0 }] });
    render(App);
    expect(await screen.findByText('Backing up photos…')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Back up now' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Back up' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('starts the named task, or the default one', async () => {
    reply = (command) => (command === 'get_status' ? report() : undefined);
    render(App);
    await screen.findByText('photos');
    await fireEvent.click(screen.getByRole('button', { name: 'Back up' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Back up now' }));
    expect(calls.filter(([c]) => c === 'run_task').map(([, args]) => args)).toEqual([{ task: 'photos' }, { task: null }]);
  });

  it('explains when vivo cannot be read, and offers another try', async () => {
    reply = (command) => (command === 'get_status' ? new Error('This version of vivo cannot report in JSON. Update it with `vivo update`.') : undefined);
    render(App);
    expect(await screen.findByText('Could not read the backup status')).toBeTruthy();
    expect(screen.getByText(/vivo update/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('shows why a backup could not be started', async () => {
    reply = (command) => (command === 'run_task' ? new Error('A backup is already running.') : report());
    render(App);
    await screen.findByText('photos');
    await fireEvent.click(screen.getByRole('button', { name: 'Back up now' }));
    await waitFor(() => expect(screen.getByText('A backup is already running.')).toBeTruthy());
  });

  it('walks someone through an old vivo, and updates it from the card', async () => {
    let updated = false;
    reply = (command) => {
      if (command === 'get_status') return updated ? report() : new Error('This version of vivo cannot report in JSON. Update it with `vivo update`.');
      if (command === 'health') return { vivo: '0.18.2', reports: false, error: 'old', outdated: true, tools: [{ name: 'restic', found: true }] };
      if (command === 'update_vivo') { updated = true; return 'Updated to 0.19.0'; }
      return undefined;
    };
    render(App);
    expect(await screen.findByText('vivo 0.18.2 is installed')).toBeTruthy();
    expect(screen.getByText('vivo cannot report its status')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Update vivo' }));
    expect(await screen.findByText('All backups are healthy')).toBeTruthy();
    expect(calls.some(([c]) => c === 'update_vivo')).toBe(true);
  });

  it('tells someone with no vivo how to get it', async () => {
    reply = (command) => {
      if (command === 'get_status') return new Error('vivo was not found.');
      if (command === 'health') return { vivo: null, reports: false, error: 'vivo was not found.', outdated: false, tools: [{ name: 'sops', found: false }] };
      return undefined;
    };
    render(App);
    expect(await screen.findByText('vivo is not installed')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy install command' })).toBeTruthy();
    expect(screen.getByText(/brew install restic sops age/)).toBeTruthy();
  });

  it('offers the folder-access setting when macOS blocked a backup', async () => {
    const blocked = task('docs', {
      problems: 1,
      last_run: { at: 1, verdict: 'problem', error: "vivo is not allowed to read '/Users/me/Documents'", warnings: [], message: '1 hour ago — blocked' },
    });
    reply = () => report({ problems: 1, ok: false, tasks: [blocked] });
    render(App);
    await fireEvent.click(await screen.findByRole('button', { name: 'Open Privacy settings' }));
    expect(calls.some(([c]) => c === 'open_privacy')).toBe(true);
  });

  it('shows an update and installs it when asked', async () => {
    reply = (command) => {
      if (command === 'check_update') return { version: '0.2.0', notes: '### New\n- Something' };
      return command === 'get_status' ? report() : undefined;
    };
    render(App);
    expect(await screen.findByText('Vivo 0.2.0 is available')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Install and restart' }));
    expect(calls.some(([c]) => c === 'install_update')).toBe(true);
  });
});
