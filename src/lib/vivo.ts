import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

/** The report `vivo status --json` makes (schema 1). Only what the panel reads is typed. */
export type Verdict = 'ok' | 'note' | 'problem';

export interface Local {
  verdict: Verdict;
  state: 'fresh' | 'stale' | 'never' | 'none' | 'unreadable' | 'unchecked';
  message: string;
}
export interface Recovery { status: string; verdict: Verdict; message: string }
export interface Remote {
  url: string;
  verdict: Verdict;
  state: 'synced' | 'failed' | 'paused' | 'never';
  message: string;
  recovery: Recovery | null;
}
export interface RunReport { at: number | null; verdict: Verdict; error: string | null; warnings: string[]; message: string | null }
export interface Task {
  name: string;
  local: Local | null;
  remotes: Remote[];
  last_run: RunReport;
  running: boolean;
  problems: number;
}
export interface Schedule { task: string | null; when: string | null; backend: string }
export interface Run { pid: number; task: string; current: string; started_at: number }
export interface Report {
  schema: 1;
  vivo_version: string;
  generated_at: number;
  repos_checked: boolean;
  ok: boolean;
  problems: number;
  tasks: Task[];
  schedules: Schedule[];
  running: Run[];
}

/** Asks vivo for its status. A full one reads the backup repositories, so it takes a few seconds. */
export const getStatus = (full: boolean) => invoke<Report>('get_status', { full });
/** Starts a backup in the background; no task means the default one. */
export const runTask = (task: string | null) => invoke<void>('run_task', { task });
export const openLog = () => invoke<void>('open_log');
export const hidePanel = () => invoke<void>('hide');

export interface Health { vivo: string | null; reports: boolean; error: string | null; outdated: boolean; tools: Array<{ name: string; found: boolean }> }
/** What the setup card shows when vivo cannot be read. */
export const health = () => invoke<Health>('health');
/** Runs `vivo update`; the end of what it said. */
export const updateVivo = () => invoke<string>('update_vivo');
/** Opens System Settings at Full Disk Access. */
export const openPrivacy = () => invoke<void>('open_privacy');

export interface Offer { version: string; notes: string | null }
/** The newer version of this app on offer, or null. `asked` also answers with a notification. */
export const checkUpdate = (asked: boolean) => invoke<Offer | null>('check_update', { asked });
/** Restarts the app when it succeeds, so the promise only ever comes back with an error. */
export const installUpdate = () => invoke<void>('install_update');
export const onUpdateFound = (handle: () => void): Promise<UnlistenFn> => listen('update-found', handle);
/** The menu's "Check for updates…". */
export const onCheckUpdate = (handle: () => void): Promise<UnlistenFn> => listen('check-update', handle);
export const onUpdateProgress = (handle: (p: { downloaded: number; total: number | null }) => void): Promise<UnlistenFn> =>
  listen<{ downloaded: number; total: number | null }>('update-progress', (event) => handle(event.payload));

export const onStatus = (handle: (report: Report) => void): Promise<UnlistenFn> =>
  listen<Report>('status', (event) => handle(event.payload));
/** vivo could not give a report: not installed, too old, or its config will not load. */
export const onStatusError = (handle: (message: string) => void): Promise<UnlistenFn> =>
  listen<string>('status-error', (event) => handle(event.payload));
export const onShown = (handle: () => void): Promise<UnlistenFn> => listen('shown', handle);
