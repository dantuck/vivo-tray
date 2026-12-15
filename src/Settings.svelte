<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { changeConfig, getSettings, type Change, type Settings, type TaskSetting } from './lib/vivo';
  import { compactPath, middle } from './lib/path';
  import PathInput from './PathInput.svelte';
  import { dayName, days, describeSchedule, parseSchedule } from './lib/schedule';

  let { onback }: { onback: () => void } = $props();

  let settings = $state<Settings | null>(null);
  let error = $state<string | null>(null);
  let notice = $state<string | null>(null);
  // What was just done, said briefly and then dropped.
  let done = $state<string | null>(null);
  // The change that puts back what `done` removed, offered for a few seconds.
  let undo = $state<Change | null>(null);
  let doneTimer: ReturnType<typeof setTimeout> | undefined;
  let busy = $state(false);
  let open = $state<string | null>(null);
  let confirming = $state(false);
  // The folder whose path is being changed, and what it is being changed to.
  let editing = $state<string | null>(null);
  let edited = $state('');

  // Form fields, one set for the whole screen: only the open task shows its own.
  let newFolder = $state('');
  let at = $state('03:00');
  let weekly = $state('');
  let url = $state('');
  let credentials = $state('');
  let adding = $state(false);
  let taskName = $state('');
  let taskFolder = $state('');

  async function load() {
    try {
      settings = await getSettings();
      error = null;
    } catch (e) {
      error = String(e);
    }
  }

  const leaf = (path: string) => path.split('/').filter(Boolean).pop() ?? path;
  /** What a change did, in the words the person would use. */
  function said(change: Change): string {
    switch (change.kind) {
      case 'add_task': return `Added ${change.name.trim()}`;
      case 'remove_task': return `Removed ${change.name}`;
      case 'pause_task': return `Paused ${change.name}`;
      case 'resume_task': return `Resumed ${change.name}`;
      case 'set_default': return `${change.name} is now the default`;
      case 'add_folder': return `Now backing up ${leaf(change.path)}`;
      case 'remove_folder': return `Stopped backing up ${leaf(change.path)}`;
      case 'replace_folder': return `Now backing up ${leaf(change.to)}`;
      case 'set_schedule': return change.at ? `Scheduled ${change.task} for ${change.at}` : `Turned off the schedule for ${change.task}`;
      case 'add_remote': return 'Added the off-site copy';
      case 'remove_remote': return 'Removed the off-site copy';
    }
  }

  function tell(message: string, back: Change | null = null) {
    done = message;
    undo = back;
    clearTimeout(doneTimer);
    doneTimer = setTimeout(() => { done = null; undo = null; }, back ? 8000 : 3500);
  }

  async function undoLast() {
    const back = undo;
    if (!back) return;
    undo = null;
    await apply(back);
  }

  /** `back` is the change that undoes this one, offered afterwards. */
  async function apply(change: Change, back: Change | null = null): Promise<boolean> {
    busy = true;
    notice = null;
    try {
      await changeConfig(change);
      await load();
      tell(said(change), back);
      return true;
    } catch (e) {
      notice = String(e);
      return false;
    } finally {
      busy = false;
    }
  }

  function toggle(task: TaskSetting) {
    open = open === task.name ? null : task.name;
    confirming = false;
    editing = null;
    const s = parseSchedule(task.schedule);
    at = s.at;
    weekly = s.weekly;
    newFolder = url = '';
    credentials = settings?.credential_profiles?.[0] ?? '';
    notice = null;
  }

  async function addFolder(task: TaskSetting) {
    if (await apply({ kind: 'add_folder', task: task.name, path: newFolder })) newFolder = '';
  }
  async function saveFolder(task: TaskSetting) {
    if (editing === null) return;
    if (edited.trim() === editing || edited.trim() === editing.replace(/^\$HOME(?=\/|$)/, '~')) { editing = null; return; }
    if (await apply({ kind: 'replace_folder', task: task.name, from: editing, to: edited })) editing = null;
  }

  async function addTask() {
    if (await apply({ kind: 'add_task', name: taskName, folder: taskFolder })) {
      open = taskName.trim();
      adding = false;
      taskName = taskFolder = '';
    }
  }
  async function removeTask(task: TaskSetting) {
    confirming = false;
    if (await apply({ kind: 'remove_task', name: task.name })) open = null;
  }
  async function addRemote(task: TaskSetting) {
    if (await apply({ kind: 'add_remote', task: task.name, url, credentials })) url = '';
  }

  onMount(() => { void load(); return () => clearTimeout(doneTimer); });

  const validTime = $derived(/^([01]\d|2[0-3]):[0-5]\d$/.test(at.trim()));
  const validRemote = $derived(/^(rustfs|s3|b2):\S+/.test(url.trim()));
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

  async function startAdding() {
    adding = !adding;
    notice = null;
    if (adding) {
      await tick();
      document.getElementById('task-name')?.focus();
    }
  }
</script>

<main class="relative flex h-screen flex-col overflow-hidden rounded-2xl border border-line bg-panel text-ink">
  <header class="flex items-center gap-2 px-4 pt-4 pb-3">
    <button class="chip" onclick={onback}>‹ Back</button>
    <h1 class="m-0 text-[15px] font-semibold tracking-tight">Backup settings</h1>
    <span class="flex-1"></span>
    <button class="run" disabled={busy} onclick={startAdding}>{adding ? 'Cancel' : '+ New task'}</button>
  </header>

  <div class="flex-1 overflow-y-auto px-3.5 pb-16">
    {#if error}
      <p class="m-0 mb-2 rounded-lg bg-hover px-3 py-2 text-xs text-danger" role="alert">{error}</p>
    {/if}
    {#if adding}
      <section class="card mb-2.5 rounded-xl px-3.5 py-3 text-xs ring-1 ring-accent" aria-label="New task">
        <label class="heading mt-0 block" for="task-name">Name</label>
        <input id="task-name" class="field w-full" bind:value={taskName} placeholder="documents" />
        <span class="heading block">Folder to back up</span>
        <PathInput id="task-folder" label="Folder to back up" browse bind:value={taskFolder} onsubmit={() => { if (taskName.trim() && taskFolder.trim()) void addTask(); }} />
        <p class="m-0 mt-2 text-muted">The backup repository is placed beside your others. Add a schedule and an off-site copy afterwards.</p>
        <button class="run mt-3" disabled={busy || !taskName.trim() || !taskFolder.trim()} onclick={addTask}>Add task</button>
      </section>
    {/if}

    {#if settings}
      <div class="flex flex-col gap-2.5">
        {#each settings.tasks as task (task.name)}
          <section class="card rounded-xl px-3.5 py-3" aria-label={task.name}>
            <button class="flex w-full cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-left text-ink" aria-expanded={open === task.name} onclick={() => toggle(task)}>
              <span class={`w-3 text-base leading-none text-muted transition-transform ${open === task.name ? 'rotate-90' : ''}`} aria-hidden="true">›</span>
              <h2 class="m-0 text-[13px] font-semibold tracking-tight">{task.name}</h2>
              {#if task.name === settings.default_task}<span class="rounded-full bg-hover px-2 text-[10px] text-muted">default</span>{/if}
              {#if task.paused}<span class="rounded-full bg-hover px-2 text-[10px] text-warn">paused</span>{/if}
              <span class="flex-1"></span>
              <span class="text-[11px] text-muted">{task.has_backup ? `${plural(task.folders.length, 'folder')} · ${task.paused ? 'Paused' : describeSchedule(task.schedule)}` : 'runs other tasks'}</span>
            </button>

            {#if open === task.name}
              {#if !task.has_backup}
                <p class="m-0 mt-2 text-xs text-muted">This task runs {task.calls.join(', ') || 'other tasks'}. Edit it with <code>vivo manage</code>.</p>
              {:else}
                <h3 class="heading">Folders</h3>
                <div class="flex flex-col gap-1">
                  {#each task.folders as folder (folder)}
                    {#if editing === folder}
                      <!-- svelte-ignore a11y_no_static_element_interactions -->
                      <div class="row" onkeydown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); editing = null; } }}>
                        <PathInput label={`New path for ${folder}`} autofocus bind:value={edited} onsubmit={() => saveFolder(task)} />
                        <button class="quiet hover:text-ok" disabled={busy || !edited.trim()} aria-label="Save" title="Save (Enter)" onclick={() => saveFolder(task)}>✓</button>
                        <button class="quiet" aria-label="Cancel" title="Cancel (Esc)" onclick={() => { editing = null; }}>×</button>
                      </div>
                    {:else}
                      <div class="row group">
                        <span class="min-w-0 flex-1 truncate font-mono text-[11px]" title={folder}>{compactPath(folder)}</span>
                        <button class="chip" disabled={busy} aria-label={`Change ${folder}`} onclick={() => { editing = folder; edited = folder.replace(/^\$HOME(?=\/|$)/, '~'); }}>Edit</button>
                        <button class="quiet" disabled={busy} aria-label={`Stop backing up ${folder}`} title="Stop backing up this folder" onclick={() => apply({ kind: 'remove_folder', task: task.name, path: folder }, { kind: 'add_folder', task: task.name, path: folder })}>×</button>
                      </div>
                    {/if}
                  {:else}
                    <p class="m-0 text-xs text-muted">No folders yet.</p>
                  {/each}
                </div>
                <div class="mt-1.5 flex gap-1.5">
                  <PathInput label="Folder to add" browse bind:value={newFolder} onsubmit={() => { if (newFolder.trim()) void addFolder(task); }} />
                  <button class="chip" disabled={busy || !newFolder.trim()} onclick={() => addFolder(task)}>Add</button>
                </div>

                <h3 class="heading">Schedule</h3>
                <div class="flex items-center gap-1.5 text-xs">
                  <select class="field" aria-label="How often" bind:value={weekly}>
                    <option value="">Every day</option>
                    {#each days as day}<option value={day}>Every {dayName(day)}</option>{/each}
                  </select>
                  <input class={`field w-20 ${validTime ? '' : 'border-danger'}`} aria-label="Time" aria-invalid={!validTime} bind:value={at} placeholder="03:00" onkeydown={(e) => { if (e.key === 'Enter' && validTime && !busy) void apply({ kind: 'set_schedule', task: task.name, at: at.trim(), weekly: weekly || null }); }} />
                  <button class="chip" disabled={busy || !validTime || (at.trim() === parseSchedule(task.schedule).at && weekly === parseSchedule(task.schedule).weekly && task.schedule !== null)} onclick={() => apply({ kind: 'set_schedule', task: task.name, at: at.trim(), weekly: weekly || null })}>{task.schedule ? 'Update' : 'Turn on'}</button>
                  {#if task.schedule}
                    <button class="chip" disabled={busy} onclick={() => apply({ kind: 'set_schedule', task: task.name, at: null, weekly: null })}>Turn off</button>
                  {/if}
                </div>
                {#if !validTime}<p class="m-0 mt-1 text-[11px] text-danger">Use 24-hour time, like 03:00.</p>{/if}

                <h3 class="heading">Off-site copies</h3>
                <div class="flex flex-col gap-1">
                  {#each task.remotes as remote (remote.url)}
                    <div class="row">
                      <span class="min-w-0 flex-1 truncate font-mono text-[11px]" title={remote.url}>{middle(remote.url.replace(/^(rustfs|s3|b2):(https?:\/\/)?/, (m) => m.replace(/https?:\/\//, "")), 38)}</span>
                      <button class="quiet" disabled={busy} aria-label={`Remove ${remote.url}`} title="Remove this copy" onclick={() => apply({ kind: 'remove_remote', task: task.name, url: remote.url }, { kind: 'add_remote', task: task.name, url: remote.url, credentials: remote.credentials })}>×</button>
                    </div>
                  {:else}
                    <p class="m-0 text-xs text-muted">None. The only copy is on this Mac.</p>
                  {/each}
                </div>
                <div class="mt-1.5 flex flex-col gap-1.5">
                  <input class="field" aria-label="Address of the remote" bind:value={url} placeholder="rustfs:https://host/bucket" />
                  {#if url.trim() && !validRemote}<p class="m-0 text-[11px] text-danger">Start with rustfs:, s3: or b2:, for example rustfs:https://host/bucket.</p>{/if}
                  <div class="flex gap-1.5">
                    {#if settings.credential_profiles}
                      <select class="field flex-1" aria-label="Credentials" bind:value={credentials}>
                        {#each settings.credential_profiles as name}<option value={name}>{name}</option>{/each}
                      </select>
                    {:else}
                      <input class="field flex-1" aria-label="Credentials" bind:value={credentials} placeholder="credentials name" />
                    {/if}
                    <button class="chip" disabled={busy || !validRemote || !credentials.trim()} onclick={() => addRemote(task)}>Add remote</button>
                  </div>
                  <p class="m-0 text-[11px] text-muted">New access keys are added in Terminal with <code>vivo secrets edit</code>.</p>
                </div>
              {/if}
              <div class="mt-3 flex items-center gap-2 border-t border-line pt-2.5">
                {#if confirming}
                  <span class="flex-1 text-xs">Remove {task.name}? Its backups are not deleted.</span>
                  <button class="chip" onclick={() => { confirming = false; }}>Keep</button>
                  <button class="chip text-danger" disabled={busy} onclick={() => removeTask(task)}>Yes, remove it</button>
                {:else}
                  {#if task.has_backup}
                    <button class="chip" disabled={busy} title={task.paused ? 'Schedule it again' : 'Stop scheduling it and skip it when a group runs it'} onclick={() => apply({ kind: task.paused ? 'resume_task' : 'pause_task', name: task.name })}>{task.paused ? 'Resume' : 'Pause'}</button>
                  {/if}
                  {#if task.name !== settings.default_task}
                    <button class="chip" disabled={busy} title="The task that `vivo` runs when none is named" onclick={() => apply({ kind: 'set_default', name: task.name })}>Make default</button>
                  {/if}
                  <span class="flex-1"></span>
                  <button class="chip text-danger" disabled={busy} onclick={() => { confirming = true; }}>Remove task</button>
                {/if}
              </div>
            {/if}
          </section>
        {/each}
      </div>
    {:else if !error}
      <p class="m-0 text-xs text-muted">Reading the configuration…</p>
    {/if}
  </div>
  <!-- Messages float over the list, so showing one never moves what is under the cursor. -->
  {#if done || notice}
    <div class="pointer-events-none absolute inset-x-3.5 bottom-3 z-30 flex flex-col gap-1.5">
      {#if notice}
        <div class="float pointer-events-auto flex items-start gap-2 rounded-xl px-3 py-2 text-xs text-danger" role="alert">
          <span class="min-w-0 flex-1 break-words">{notice}</span>
          <button class="quiet" aria-label="Dismiss" onclick={() => { notice = null; }}>×</button>
        </div>
      {/if}
      {#if done}
        <div class="float pointer-events-auto flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs text-ok" role="status">
          <span class="min-w-0 flex-1">✓ {done}</span>
          {#if undo}<button class="chip" disabled={busy} onclick={undoLast}>Undo</button>{/if}
        </div>
      {/if}
    </div>
  {/if}
</main>
