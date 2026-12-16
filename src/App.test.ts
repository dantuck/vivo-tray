import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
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
    expect(screen.getByRole('region', { name: 'photos' })).toBeTruthy();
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

  it('keeps a healthy task folded until opened, then draws its history', async () => {
    const day = 86400;
    const now = Math.floor(Date.now() / 1000);
    const healthy = task('photos', {
      local: { verdict: 'ok', state: 'fresh', message: 'snapshot taken 2 hours ago', latest_snapshot: { id: 'a', time: now - 7200 } },
      remotes: [{ url: 'b2:bucket:photos', verdict: 'ok', state: 'synced', message: 'synced 2 hours ago', recovery: null, last_ok_at: now - 7200 }],
    });
    reply = (command) => (command === 'get_snapshots'
      ? { repos: [{ remote: false, error: null, snapshots: [{ id: 'a', time: now - 7200 }, { id: 'b', time: now - 3 * day }] }] }
      : report({ tasks: [healthy] }));
    render(App);
    const toggle = within(await screen.findByRole('region', { name: 'photos' })).getByRole('button', { name: /photos/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText(/synced 2 hours ago/)).toBeNull();
    await fireEvent.click(toggle);
    expect(screen.getByText(/synced 2 hours ago/)).toBeTruthy();
    expect(await screen.findByText(/2 restore points/)).toBeTruthy();
    expect(calls.some(([c, a]) => c === 'get_snapshots' && JSON.stringify(a) === '{"task":"photos"}')).toBe(true);
  });

  it('verifies a task on request and shows what vivo found', async () => {
    reply = (command) => (command === 'verify_task' ? 'All 1 repository is verified.' : command === 'get_snapshots' ? { repos: [] } : report());
    render(App);
    const card = await screen.findByRole('region', { name: 'photos' });
    await fireEvent.click(within(card).getByRole('button', { name: /photos/ }));
    await fireEvent.click(within(card).getByRole('button', { name: 'Verify now' }));
    expect(await within(card).findByText(/Verified just now · All 1 repository is verified\./)).toBeTruthy();
    expect(calls.filter(([c]) => c === 'verify_task').map(([, a]) => a)).toEqual([{ task: 'photos', remote: null }]);
  });

  it('verifies an off-site copy on its own, without touching the local result', async () => {
    const remote = { url: 'b2:bucket:photos', verdict: 'ok' as const, state: 'synced' as const, message: 'synced 2 hours ago', recovery: null, last_ok_at: 1 };
    reply = (command) => (command === 'verify_task' ? 'All 1 repository is verified.' : command === 'get_snapshots' ? { repos: [] } : report({ tasks: [task('photos', { remotes: [remote] })] }));
    render(App);
    const card = await screen.findByRole('region', { name: 'photos' });
    await fireEvent.click(within(card).getByRole('button', { name: /photos/ }));
    await fireEvent.click(within(card).getByRole('button', { name: 'Verify b2 bucket:photos' }));
    expect(await within(card).findByText(/Verified just now · All 1 repository is verified\./)).toBeTruthy();
    expect(calls.filter(([c]) => c === 'verify_task').map(([, a]) => a)).toEqual([{ task: 'photos', remote: 'b2:bucket:photos' }]);
    expect(within(card).queryByText(/Not recorded yet|Checked/)).not.toBeNull();
  });

  it('says so when a verification finds a problem, and cannot start while a backup runs', async () => {
    reply = (command) => (command === 'verify_task' ? new Error('pack abc is damaged') : command === 'get_snapshots' ? { repos: [] } : report());
    render(App);
    const card = await screen.findByRole('region', { name: 'photos' });
    await fireEvent.click(within(card).getByRole('button', { name: /photos/ }));
    await fireEvent.click(within(card).getByRole('button', { name: 'Verify now' }));
    expect(await within(card).findByText(/Verification failed · pack abc is damaged/)).toBeTruthy();
    cleanup();
    reply = () => report({ tasks: [task('photos', { running: true })], running: [{ pid: 1, task: 'photos', current: 'photos', started_at: 0 }] });
    render(App);
    expect((await screen.findByRole('button', { name: 'Verify now' }) as HTMLButtonElement).disabled).toBe(true);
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
    await screen.findByRole('region', { name: 'photos' });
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
    await screen.findByRole('region', { name: 'photos' });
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
      if (command === 'check_update') return { version: '0.2.0', notes: '### New\n- Something with `code`\n- **Bold** item' };
      return command === 'get_status' ? report() : undefined;
    };
    render(App);
    expect(await screen.findByText('Vivo 0.2.0 is available')).toBeTruthy();
    const notes = screen.getByTestId('notes');
    expect(notes.textContent).not.toContain('###');
    expect(notes.textContent).not.toContain('`');
    expect(notes.textContent).not.toContain('**');
    expect(notes.querySelectorAll('li').length).toBe(2);
    expect(notes.querySelector('code')?.textContent).toBe('code');
    expect(notes.querySelector('strong')?.textContent).toBe('Bold');
    await fireEvent.click(screen.getByRole('button', { name: 'Install and restart' }));
    expect(calls.some(([c]) => c === 'install_update')).toBe(true);
  });
});

describe('the settings screen', () => {
  const settings = {
    schema: 1, default_task: 'photos', credential_profiles: ['aws'],
    tasks: [{ name: 'photos', description: null, has_backup: true, repo: '/r', folders: ['$HOME/Pictures'], exclude: [], schedule: 'daily 03:00', remotes: [], calls: [] }],
  };

  async function open() {
    reply = (command, args) =>
      command === 'get_settings' ? settings
        : command === 'change_config' ? 'ok'
        : command === 'suggest_folders' ? ((args as { input: string }).input.startsWith('~/No') ? ['~/Notes/', '~/Novels/'] : [])
        : report();
    render(App);
    const button = await screen.findByRole('button', { name: 'Settings' });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    await fireEvent.click(button);
    await fireEvent.click(await screen.findByText('photos'));
  }

  it('shows a task\'s folders and schedule', async () => {
    await open();
    expect(screen.getByText('~/Pictures')).toBeTruthy();
    expect(screen.getByText('1 folder · Every day at 03:00')).toBeTruthy();
  });

  it('adds a folder by asking vivo to', async () => {
    await open();
    await fireEvent.input(screen.getByLabelText('Folder to add'), { target: { value: '~/Notes' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(calls).toContainEqual(['change_config', { change: { kind: 'add_folder', task: 'photos', path: '~/Notes' } }]));
  });

  it('asks before removing a task', async () => {
    await open();
    await fireEvent.click(screen.getByRole('button', { name: 'Remove task' }));
    expect(calls.some(([c]) => c === 'change_config')).toBe(false);
    await fireEvent.click(screen.getByRole('button', { name: 'Yes, remove it' }));
    await waitFor(() => expect(calls).toContainEqual(['change_config', { change: { kind: 'remove_task', name: 'photos' } }]));
  });

  it('offers folders as a path is typed, and a pick or Tab fills it in', async () => {
    await open();
    const input = screen.getByLabelText('Folder to add') as HTMLInputElement;
    await fireEvent.focus(input);
    await fireEvent.input(input, { target: { value: '~/No' } });
    expect(await screen.findByRole('option', { name: '~/Notes/' })).toBeTruthy();
    await fireEvent.mouseDown(screen.getByRole('option', { name: '~/Novels/' }));
    expect(input.value).toBe('~/Novels/');
    // Tab takes the first one on offer.
    await fireEvent.input(input, { target: { value: '~/No' } });
    await screen.findByRole('option', { name: '~/Notes/' });
    await fireEvent.keyDown(input, { key: 'Tab' });
    expect(input.value).toBe('~/Notes/');
  });

  it('makes another task the default', async () => {
    reply = (command) => (command === 'get_settings'
      ? { ...settings, default_task: 'docs', tasks: [...settings.tasks, { ...settings.tasks[0], name: 'docs' }] }
      : command === 'change_config' ? 'ok' : report());
    render(App);
    const button = await screen.findByRole('button', { name: 'Settings' });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    await fireEvent.click(button);
    await fireEvent.click(await screen.findByText('photos'));
    await fireEvent.click(screen.getByRole('button', { name: 'Make default' }));
    await waitFor(() => expect(calls).toContainEqual(['change_config', { change: { kind: 'set_default', name: 'photos' } }]));
  });

  it('changes a folder in place', async () => {
    await open();
    await fireEvent.click(screen.getByRole('button', { name: 'Change $HOME/Pictures' }));
    const input = screen.getByLabelText('New path for $HOME/Pictures') as HTMLInputElement;
    expect(input.value).toBe('~/Pictures');
    await fireEvent.input(input, { target: { value: '$HOME/Photos' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls).toContainEqual(['change_config', { change: { kind: 'replace_folder', task: 'photos', from: '$HOME/Pictures', to: '$HOME/Photos' } }]));
  });

  it('says what it did', async () => {
    await open();
    await fireEvent.input(screen.getByLabelText('Folder to add'), { target: { value: '~/Notes' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('✓ Now backing up Notes')).toBeTruthy();
  });

  it('will not take a time or remote address that vivo would refuse', async () => {
    await open();
    await fireEvent.input(screen.getByLabelText('Time'), { target: { value: '25:00' } });
    expect(screen.getByText('Use 24-hour time, like 03:00.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Update' }) as HTMLButtonElement).disabled).toBe(true);
    await fireEvent.input(screen.getByLabelText('Address of the remote'), { target: { value: 'ftp://x' } });
    expect(screen.getByText(/Start with rustfs:, s3: or b2:/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Add remote' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('offers to undo removing a folder, and puts it back', async () => {
    await open();
    await fireEvent.click(screen.getByRole('button', { name: 'Stop backing up $HOME/Pictures' }));
    expect(await screen.findByText('✓ Stopped backing up Pictures')).toBeTruthy();
    // Nothing asked for confirmation first.
    await fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(calls).toContainEqual(['change_config', { change: { kind: 'add_folder', task: 'photos', path: '$HOME/Pictures' } }]));
  });

  it('undoes removing an off-site copy with the same credentials', async () => {
    const remote = { url: 'rustfs:https://h/b', credentials: 'aws' };
    reply = (command) => (command === 'get_settings'
      ? { ...settings, tasks: [{ ...settings.tasks[0], remotes: [remote] }] }
      : command === 'change_config' ? 'ok' : report());
    render(App);
    const button = await screen.findByRole('button', { name: 'Settings' });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    await fireEvent.click(button);
    await fireEvent.click(await screen.findByText('photos'));
    await fireEvent.click(screen.getByRole('button', { name: `Remove ${remote.url}` }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(calls).toContainEqual(['change_config', { change: { kind: 'add_remote', task: 'photos', ...remote } }]));
  });

  it('pauses a task and shows when it is paused', async () => {
    await open();
    await fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    await waitFor(() => expect(calls).toContainEqual(['change_config', { change: { kind: 'pause_task', name: 'photos' } }]));
    expect(await screen.findByText('✓ Paused photos')).toBeTruthy();
  });

  it('offers to resume a paused task', async () => {
    reply = (command) => (command === 'get_settings'
      ? { ...settings, tasks: [{ ...settings.tasks[0], paused: true }] }
      : command === 'change_config' ? 'ok' : report());
    render(App);
    const button = await screen.findByRole('button', { name: 'Settings' });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    await fireEvent.click(button);
    await fireEvent.click(await screen.findByText('1 folder · Paused'));
    await fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    await waitFor(() => expect(calls).toContainEqual(['change_config', { change: { kind: 'resume_task', name: 'photos' } }]));
  });
});
