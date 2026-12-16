import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from './lib/vivo';

const calls: Array<[string, any]> = [];
let reply: (command: string, args: any) => unknown = () => undefined;

vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (command: string, args: unknown) => {
    calls.push([command, args]);
    const value = reply(command, args);
    if (value instanceof Error) throw value.message;
    return value;
  },
}));

import Restore from './Restore.svelte';

const now = Math.floor(Date.now() / 1000);
const task = { name: 'photos', local: null, remotes: [], last_run: { at: 1, verdict: 'ok', error: null, warnings: [], message: null }, running: false, problems: 0 } as unknown as Task;
const snapshots = { repos: [{ remote: false, error: null, snapshots: [{ id: '2e0f7cd6', time: now - 3600, paths: ['/Users/me/Docs'] }] }] };
const listing = { snapshot: '2e0f7cd6', dir: '/Users/me/Docs', from: 'local', truncated: false, entries: [
  { name: 'Taxes', path: '/Users/me/Docs/Taxes', kind: 'dir', size: null, mtime: null },
  { name: 'a.txt', path: '/Users/me/Docs/a.txt', kind: 'file', size: 4, mtime: now },
] };

beforeEach(() => {
  calls.length = 0;
  reply = (command) => command === 'get_snapshots' ? snapshots : command === 'list_snapshot_files' ? listing : command === 'restore_estimate' ? { bytes: 5_000_000, files: 12, free: 900_000_000, place: '/Users/me/vivo-restore' }
    : command === 'restore_snapshot' ? { dry_run: false, whole: true, target: '/Users/me/vivo-restore/photos/2e0f7cd6', shown: '/x', summary: 'Restored 12 files', preview: [] } : undefined;
});
afterEach(cleanup);

const open = (props: Partial<{ busy: boolean }> = {}) => render(Restore, { task, now, busy: false, day: null, history: null, onback: () => {}, ...props });

describe('restoring a whole snapshot', () => {
  it('stays disabled until the task name is typed, then asks for exactly that', async () => {
    open();
    await fireEvent.click(await screen.findByRole('button', { name: 'Everything…' }));
    const go = await screen.findByRole('button', { name: 'Restore everything' });
    await waitFor(() => expect(screen.getByText(/free where it is going/)).toBeTruthy());
    expect((go as HTMLButtonElement).disabled).toBe(true);

    await fireEvent.input(screen.getByLabelText(/Type/), { target: { value: 'photo' } });
    expect((go as HTMLButtonElement).disabled).toBe(true);
    await fireEvent.input(screen.getByLabelText(/Type/), { target: { value: 'photos' } });
    expect((go as HTMLButtonElement).disabled).toBe(false);

    await fireEvent.click(go);
    const [, args] = calls.find(([c]) => c === 'restore_snapshot')!;
    expect(args.request).toMatchObject({ task: 'photos', snapshot: '2e0f7cd6', paths: [], destination: { kind: 'new' }, confirm: 'photos', dry_run: false, verify: true });
  });

  it('refuses when there is not enough room', async () => {
    const roomy = reply;
    reply = (c, a) => (c === 'restore_estimate' ? { bytes: 5_000_000, files: 1, free: 1_000, place: '/' } : roomy(c, a));
    open();
    await fireEvent.click(await screen.findByRole('button', { name: 'Everything…' }));
    await fireEvent.input(await screen.findByLabelText(/Type/), { target: { value: 'photos' } });
    await screen.findByText(/not enough free space/);
    expect((screen.getByRole('button', { name: 'Restore everything' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('does not go ahead blind when the room could not be checked, unless told to', async () => {
    const roomy = reply;
    reply = (c, a) => { if (c === 'restore_estimate') throw new Error('timed out'); return roomy(c, a); };
    open();
    await fireEvent.click(await screen.findByRole('button', { name: 'Everything…' }));
    await fireEvent.input(await screen.findByLabelText(/Type/), { target: { value: 'photos' } });
    const go = screen.getByRole('button', { name: 'Restore everything' }) as HTMLButtonElement;
    const skip = await screen.findByLabelText(/could not check for free space/);
    expect(go.disabled).toBe(true);
    await fireEvent.click(skip);
    expect(go.disabled).toBe(false);
  });

  it('is not offered while a backup runs', async () => {
    open({ busy: true });
    expect(((await screen.findByRole('button', { name: 'Everything…' })) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('restoring a few files', () => {
  async function chooseTxt() {
    open();
    await fireEvent.click(await screen.findByRole('button', { name: 'Choose files…' }));
    await fireEvent.click(await screen.findByLabelText('Restore a.txt'));
    await fireEvent.click(screen.getByRole('button', { name: 'Restore…' }));
  }

  it('defaults to a new folder, and starts inside the folder that was backed up', async () => {
    await chooseTxt();
    expect(calls.find(([c]) => c === 'list_snapshot_files')![1]).toMatchObject({ dir: '/Users/me/Docs' });
    await fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    const [, args] = calls.find(([c]) => c === 'restore_snapshot')!;
    expect(args.request).toMatchObject({ paths: ['/Users/me/Docs/a.txt'], destination: { kind: 'new' }, overwrite: null, confirm: null });
  });

  it('puts files back in place only after a rule is set and the risk is acknowledged', async () => {
    await chooseTxt();
    await fireEvent.click(await screen.findByLabelText(/Where it came from/));
    // Keeping what is there loses nothing, so it needs no acknowledgement.
    expect((screen.getByRole('button', { name: 'Restore' }) as HTMLButtonElement).disabled).toBe(false);
    await fireEvent.change(screen.getByLabelText('If a file is already there'), { target: { value: 'always' } });
    const replace = await screen.findByRole('button', { name: 'Replace files' });
    expect((replace as HTMLButtonElement).disabled).toBe(true);
    await fireEvent.click(screen.getByLabelText(/I understand/));
    expect((replace as HTMLButtonElement).disabled).toBe(false);
    await fireEvent.click(replace);
    const [, args] = calls.find(([c]) => c === 'restore_snapshot')!;
    expect(args.request).toMatchObject({ destination: { kind: 'original' }, overwrite: 'always', confirm: 'original' });
  });

  it('previews without writing', async () => {
    reply = ((prev) => (c: string, a: unknown) => (c === 'restore_snapshot' ? { dry_run: true, whole: false, target: '/t', shown: '/t', summary: 'Restored 1 / 1 files/dirs', preview: ['/Users/me/Docs/a.txt'] } : (prev as any)(c, a)))(reply);
    await chooseTxt();
    await fireEvent.click(await screen.findByRole('button', { name: 'Preview' }));
    await screen.findByText(/nothing was written/);
    expect(calls.filter(([c]) => c === 'restore_snapshot').map(([, a]) => a.request.dry_run)).toEqual([true]);
  });

  it('drops a preview once what it was made for has changed', async () => {
    reply = ((prev) => (c: string, a: unknown) => (c === 'restore_snapshot' ? { dry_run: true, whole: false, target: '/t', shown: '/t', summary: 'one', preview: [] } : (prev as any)(c, a)))(reply);
    await chooseTxt();
    await fireEvent.click(await screen.findByRole('button', { name: 'Preview' }));
    await screen.findByText(/nothing was written/);
    await fireEvent.click(screen.getByLabelText(/Check the restored files/));
    await waitFor(() => expect(screen.queryByText(/nothing was written/)).toBeNull());
  });
});

describe('reading snapshots', () => {
  it('uses the list the panel already has instead of reading the repository again', async () => {
    open({ history: snapshots } as any);
    await screen.findByRole('button', { name: 'Choose files…' });
    expect(calls.some(([c]) => c === 'get_snapshots')).toBe(false);
  });

  it('reads an off-site copy over the network only when asked', async () => {
    render(Restore, { task: { ...task, remotes: [{ url: 'b2:bucket:photos' }] } as unknown as Task, now, busy: false, day: null, history: snapshots, onback: () => {} });
    await fireEvent.click(await screen.findByRole('button', { name: /b2 bucket/ }));
    await waitFor(() => expect(calls.find(([c]) => c === 'get_snapshots')![1]).toEqual({ task: 'photos', remote: true }));
  });
});
