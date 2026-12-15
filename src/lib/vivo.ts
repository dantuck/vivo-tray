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

export const onStatus = (handle: (report: Report) => void): Promise<UnlistenFn> =>
  listen<Report>('status', (event) => handle(event.payload));
/** vivo could not give a report: not installed, too old, or its config will not load. */
export const onStatusError = (handle: (message: string) => void): Promise<UnlistenFn> =>
  listen<string>('status-error', (event) => handle(event.payload));
export const onShown = (handle: () => void): Promise<UnlistenFn> => listen('shown', handle);
