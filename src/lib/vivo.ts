import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

/** The report `vivo status --json` makes (schema 1). Only what the panel reads is typed. */
export type Verdict = 'ok' | 'note' | 'problem';

export interface Local {
  verdict: Verdict;
  state: 'fresh' | 'stale' | 'never' | 'none' | 'unreadable' | 'unchecked';
  message: string;
  latest_snapshot?: { id: string; time: number } | null;
}
export interface Recovery { status: string; verdict: Verdict; message: string }
export interface Remote {
  url: string;
  verdict: Verdict;
  state: 'synced' | 'failed' | 'paused' | 'never';
  message: string;
  recovery: Recovery | null;
  last_ok_at?: number | null;
}
export interface RunReport { at: number | null; verdict: Verdict; error: string | null; warnings: string[]; message: string | null }
export interface Task {
  name: string;
  local: Local | null;
  remotes: Remote[];
  last_run: RunReport;
  running: boolean;
  paused?: boolean;
  /** The scheduled tasks that run this one by calling it. Missing from a vivo older than the field. */
  runs_with?: string[];
  /** When each step last finished, in seconds; a step vivo has never run is missing. */
  steps?: { check?: number | null; forget?: number | null; sync?: number | null };
  problems: number;
}
export interface Schedule { task: string | null; when: string | null; backend: string }
export interface Run { pid: number; task: string; current: string; started_at: number }
export interface Report {
  schema: 1;
  vivo_version: string;
  generated_at: number;
  repos_checked: boolean;
  max_age_hours?: number;
  default_task?: string;
  ok: boolean;
  problems: number;
  tasks: Task[];
  schedules: Schedule[];
  running: Run[];
}

/** Asks vivo for its status. A full one reads the backup repositories, so it takes a few seconds. */
export const getStatus = (full: boolean) => invoke<Report>('get_status', { full });
/** The snapshots of a task's local repository, for the history chart. */
export interface SnapshotHistory { repos: Array<{ remote: boolean; url?: string; error: string | null; snapshots: Array<{ id: string; time: number; paths?: string[] }> }> }
/** `remote` reads the off-site copies instead, which goes over the network. */
export const getSnapshots = (task: string, remote = false) => invoke<SnapshotHistory>('get_snapshots', remote ? { task, remote: true } : { task });

/** One thing inside a snapshot. */
export interface Entry { name: string; path: string; kind: string; size: number | null; mtime: number | null }
export interface Listing { snapshot: string; dir: string; from: string; truncated: boolean; entries: Entry[] }
/** What is directly inside a folder of a snapshot; `from` is an off-site copy's address, none for the local repository. */
export const listSnapshotFiles = (task: string, snapshot: string, dir: string, from: string | null) => invoke<Listing>('list_snapshot_files', { task, snapshot, dir, from });
/** How big a whole snapshot is when restored, and how much room there is where it would go. */
export interface Estimate { bytes: number | null; files: number | null; free: number | null; place: string }
export const restoreEstimate = (task: string, snapshot: string, from: string | null, folder: string | null) => invoke<Estimate>('restore_estimate', { task, snapshot, from, folder });

export type Destination = { kind: 'new' } | { kind: 'folder'; path: string } | { kind: 'original' };
export type Overwrite = 'always' | 'if-changed' | 'if-newer' | 'never';
export interface RestoreRequest {
  task: string; snapshot: string; from: string | null; paths: string[]; destination: Destination;
  overwrite: Overwrite | null; verify: boolean; dry_run: boolean; confirm: string | null;
}
export interface RestoreResult { dry_run: boolean; whole: boolean; target: string; shown: string; summary: string | null; preview: string[] }
/** Restores, or with `dry_run` only says what it would. Rejects with what was wrong. */
export const restoreSnapshot = (request: RestoreRequest) => invoke<RestoreResult>('restore_snapshot', { request });
export const cancelRestore = () => invoke<void>('cancel_restore');
/** Shows what the last restore wrote in Finder. */
export const revealRestored = () => invoke<void>('reveal_restored');
/** Checks a task's local repository (a sample read back), or one of its off-site copies (its structure, nothing
 *  downloaded). Resolves with vivo's verdict, rejects with what was wrong. */
export const verifyTask = (task: string, remote: string | null = null) => invoke<string>('verify_task', { task, remote });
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

/** `vivo config show --json` (schema 1): what the configuration screens edit. */
export interface RemoteSetting { url: string; credentials: string }
export interface TaskSetting {
  name: string;
  description: string | null;
  has_backup: boolean;
  repo: string | null;
  folders: string[];
  exclude: string[];
  schedule: string | null;
  paused?: boolean;
  remotes: RemoteSetting[];
  calls: string[];
}
export interface Settings { schema: 1; default_task: string; tasks: TaskSetting[]; credential_profiles: string[] | null }

/** One change to the configuration; vivo makes it and says what it did. */
export type Change =
  | { kind: 'add_task'; name: string; folder: string }
  | { kind: 'remove_task'; name: string }
  | { kind: 'set_default'; name: string }
  | { kind: 'pause_task'; name: string }
  | { kind: 'resume_task'; name: string }
  | { kind: 'add_folder'; task: string; path: string }
  | { kind: 'remove_folder'; task: string; path: string }
  | { kind: 'replace_folder'; task: string; from: string; to: string }
  | { kind: 'set_schedule'; task: string; at: string | null; weekly: string | null }
  | { kind: 'add_remote'; task: string; url: string; credentials: string }
  | { kind: 'remove_remote'; task: string; url: string };

export const getSettings = () => invoke<Settings>('get_settings');
export const changeConfig = (change: Change) => invoke<string>('change_config', { change });
/** Asks macOS for a folder; null when cancelled. */
export const chooseFolder = (purpose: 'restore' | null = null) => invoke<string | null>('choose_folder', { purpose });

/** Folders that start with what has been typed. */
export const suggestFolders = (input: string) => invoke<string[]>('suggest_folders', { input });
/** The menu's "Settings…". */
export const onOpenSettings = (handle: () => void): Promise<UnlistenFn> => listen('open-settings', handle);

/** The vivo that first has what the restore screen asks of it (`snapshots --list`, `restore --dry-run`). */
export const RESTORE_VIVO = '0.22.0';
/** Whether `version` (such as `0.21.0`) is at least `needed`. */
export function atLeast(version: string | undefined, needed: string): boolean {
  const parse = (v: string) => v.split('-')[0]!.split('.').map((n) => Number.parseInt(n, 10));
  if (!version) return false;
  const have = parse(version);
  const want = parse(needed);
  for (let i = 0; i < 3; i++) {
    const a = have[i], b = want[i] ?? 0;
    if (Number.isNaN(a) || a === undefined) return false;
    if (a !== b) return a > b;
  }
  return true;
}
/** Restoring needs the vivo that can browse a snapshot. */
export const canRestore = (report: { vivo_version?: string } | null | undefined): boolean => atLeast(report?.vivo_version, RESTORE_VIVO);
