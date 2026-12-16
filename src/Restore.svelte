<script lang="ts">
  import { onMount } from 'svelte';
  import { dayLabel } from './lib/insight';
  import { OVERWRITE, clock, crumbs, describeItems, formatBytes, groupByDay, startFolder, type Snap } from './lib/restore';
  import { ago, plural, remoteName } from './lib/summary';
  import {
    cancelRestore, chooseFolder, getSnapshots, listSnapshotFiles, restoreEstimate, restoreSnapshot, revealRestored, type Destination, type Entry,
    type Estimate, type Listing, type Overwrite, type RestoreResult, type SnapshotHistory, type Task,
  } from './lib/vivo';

  /** `day` is the start of a day whose snapshots to show first (a click on the history chart). */
  let { task, now, busy, day, history, onback }: { task: Task; now: number; busy: boolean; day: number | null; history: SnapshotHistory | null; onback: () => void } = $props();

  type Step = 'pick' | 'browse' | 'options' | 'whole' | 'working' | 'done';
  let step = $state<Step>('pick');
  let error = $state<string | null>(null);

  // Where to read from: this Mac's repository, or one of its off-site copies.
  let from = $state<string | null>(null);
  let snaps = $state<Snap[] | null>(null);
  // svelte-ignore state_referenced_locally -- the day only picks where to start; the screen is opened anew for another
  let onlyDay = $state<number | null>(day);
  let snap = $state<Snap | null>(null);

  const days = $derived(groupByDay(snaps ?? []));
  const groups = $derived.by(() => {
    const wanted = onlyDay === null ? [] : days.filter((g) => g.start === onlyDay);
    return wanted.length > 0 ? wanted : days;
  });
  const filtered = $derived(onlyDay !== null && groups[0]?.start === onlyDay && days.length > 1);

  async function load() {
    snaps = null;
    error = null;
    try {
      const history = await getSnapshots(task.name, from !== null);
      const repo = history.repos.find((r) => (from === null ? !r.remote : r.url === from));
      if (repo?.error) error = repo.error;
      snaps = repo?.snapshots ?? [];
    } catch (e) {
      error = String(e);
      snaps = [];
    }
  }
  /** This Mac's snapshots are already known to the panel; reading a repository takes seconds and wakes the disk. */
  function read() {
    const known = from === null ? history?.repos.find((r) => !r.remote) : undefined;
    if (known) {
      snaps = known.snapshots;
      error = null;
    } else {
      void load();
    }
  }
  onMount(read);
  function setSource(url: string | null) {
    from = url;
    onlyDay = null;
    read();
  }

  // Browsing: what is chosen is kept as folders are opened and left.
  let dir = $state('/');
  let listing = $state<Listing | null>(null);
  let loading = $state(false);
  let selected = $state<Record<string, Entry>>({});
  const chosen = $derived(Object.values(selected));
  const paths = $derived(chosen.map((e) => e.path));

  async function open(path: string) {
    if (!snap) return;
    loading = true;
    error = null;
    try {
      listing = await listSnapshotFiles(task.name, snap.id, path, from);
      dir = path;
    } catch (e) {
      error = String(e);
    } finally {
      loading = false;
    }
  }
  function browse(s: Snap) {
    snap = s;
    selected = {};
    whole = false;
    step = 'browse';
    void open(startFolder(s.paths));
  }
  function toggle(entry: Entry) {
    if (selected[entry.path]) delete selected[entry.path];
    else selected[entry.path] = entry;
  }

  // What to do with the chosen items.
  let where = $state<'new' | 'folder' | 'original'>('new');
  let folder = $state<string | null>(null);
  let overwrite = $state<Overwrite>('never');
  let verify = $state(true);
  let understood = $state(false);
  let typed = $state('');
  let estimate = $state<Estimate | null>(null);
  let estimating = $state(false);
  // Set when the room could not be worked out and the person restores anyway.
  let skipSpace = $state(false);
  let preview = $state<RestoreResult | null>(null);
  // What the preview was made for: change anything and it no longer applies.
  let previewFor = $state('');
  let previewing = $state(false);
  let result = $state<RestoreResult | null>(null);

  function reset() {
    where = 'new';
    folder = null;
    overwrite = 'never';
    verify = true;
    understood = false;
    typed = '';
    estimate = null;
    skipSpace = false;
    error = null;
  }
  function choosing(s: Snap) {
    snap = s;
    whole = false;
    reset();
    step = 'options';
  }
  /** Everything in the snapshot: the one restore that gets a long warning. */
  function wholeOf(s: Snap) {
    snap = s;
    selected = {};
    whole = true;
    reset();
    step = 'whole';
    void measure();
  }
  async function measure() {
    if (!snap) return;
    estimating = true;
    estimate = null;
    try {
      estimate = await restoreEstimate(task.name, snap.id, from, where === 'folder' ? folder : null);
    } catch (e) {
      error = String(e);
    } finally {
      estimating = false;
    }
  }

  async function pickFolder() {
    const path = await chooseFolder('restore').catch((e) => { error = String(e); return null; });
    if (path) {
      folder = path;
      where = 'folder';
      if (step === 'whole') void measure();
    }
  }

  // Whether the whole snapshot is being restored, rather than chosen items. Its own state: the working and done
  // screens still need to know.
  let whole = $state(false);
  const destination = $derived<Destination>(where === 'folder' && folder ? { kind: 'folder', path: folder } : where === 'original' ? { kind: 'original' } : { kind: 'new' });
  const replaces = $derived(where === 'original' && overwrite !== 'never');
  const spaceKnown = $derived(!!estimate && estimate.bytes !== null && estimate.free !== null);
  const tooBig = $derived(!!estimate && estimate.bytes !== null && estimate.free !== null && estimate.bytes > estimate.free);
  const ready = $derived(
    !busy && snap !== null && !previewing
      && (where !== 'folder' || folder !== null)
      && (whole ? typed.trim() === task.name && !tooBig && !estimating && (spaceKnown || skipSpace) : paths.length > 0 && (!replaces || understood)),
  );

  function request(dry: boolean) {
    return {
      task: task.name, snapshot: snap!.id, from, paths: whole ? [] : paths, destination,
      overwrite: whole ? null : where === 'new' ? null : overwrite, verify, dry_run: dry,
      confirm: dry ? null : whole ? typed.trim() : replaces ? 'original' : null,
    };
  }

  const asked = $derived(snap ? JSON.stringify(request(true)) : '');
  const shownPreview = $derived(preview !== null && previewFor === asked ? preview : null);
  async function check() {
    previewing = true;
    error = null;
    try {
      previewFor = asked;
      preview = await restoreSnapshot(request(true));
    } catch (e) {
      error = String(e);
    } finally {
      previewing = false;
    }
  }
  async function go() {
    error = null;
    const wanted = request(false);
    step = 'working';
    try {
      result = await restoreSnapshot(wanted);
      step = 'done';
    } catch (e) {
      error = String(e);
      step = whole ? 'whole' : 'options';
    }
  }

  function back() {
    error = null;
    if (step === 'browse' || step === 'whole') step = 'pick';
    else if (step === 'options') step = chosen.length > 0 ? 'browse' : 'pick';
    else if (step === 'done') step = 'pick';
    else onback();
  }
  const TITLES: Record<Step, string> = { pick: 'Restore', browse: 'Choose what to restore', options: 'Restore options', whole: 'Restore everything', working: 'Restoring…', done: 'Restored' };
  const when = (s: Snap) => `${dayLabel(s.time)}, ${clock(s.time)}`;
</script>

<main class="relative flex h-screen flex-col overflow-hidden rounded-2xl border border-line bg-panel text-ink">
  <header class="flex items-center gap-2 px-4 pt-4 pb-3">
    <button class="chip" disabled={step === 'working'} onclick={step === 'pick' ? onback : back}>‹ Back</button>
    <h1 class="m-0 min-w-0 flex-1 truncate text-[15px] font-semibold tracking-tight">{TITLES[step]} <span class="font-normal text-muted">· {task.name}</span></h1>
  </header>

  <div class="flex-1 overflow-y-auto px-3.5 pb-4 text-xs">
    {#if busy && step !== 'working'}
      <p class="m-0 mb-2 rounded-lg bg-hover px-3 py-2 text-warn" role="status">A backup is running. You can look around, but restoring waits until it has finished.</p>
    {/if}
    {#if error}<p class="m-0 mb-2 rounded-lg bg-hover px-3 py-2 break-words text-danger" role="alert">{error}</p>{/if}

    {#if step === 'pick'}
      {#if task.remotes.length > 0}
        <div class="mb-2 flex flex-wrap items-center gap-1.5">
          <span class="text-muted">Restore from</span>
          <button class={`chip ${from === null ? 'ring-1 ring-accent' : ''}`} onclick={() => setSource(null)}>This Mac</button>
          {#each task.remotes as remote (remote.url)}
            <button class={`chip ${from === remote.url ? 'ring-1 ring-accent' : ''}`} onclick={() => setSource(remote.url)} title="Reading an off-site copy goes over the network">{remoteName(remote.url)}</button>
          {/each}
        </div>
      {/if}
      {#if snaps === null}
        <p class="m-0 text-muted" role="status">Reading the snapshots…</p>
      {:else if groups.length === 0}
        <p class="m-0 text-muted">There are no snapshots here yet.</p>
      {:else}
        {#if filtered}
          <p class="m-0 mb-1.5 text-muted">Snapshots from {dayLabel(onlyDay!)}. <button class="cursor-pointer border-0 bg-transparent p-0 text-accent" onclick={() => { onlyDay = null; }}>Show all</button></p>
        {/if}
        {#each groups as group (group.start)}
          <p class="heading">{dayLabel(group.start)}</p>
          {#each group.snapshots as s (s.id)}
            <div class="card mb-1.5 flex items-center gap-2 rounded-xl px-3 py-2">
              <div class="min-w-0 flex-1">
                <p class="m-0 font-medium">{clock(s.time)} <span class="font-normal text-muted">· {ago(now - s.time)}</span></p>
                {#if s.paths?.length}<p class="m-0 truncate text-[11px] text-muted" title={s.paths.join('\n')}>{s.paths.join(', ')}</p>{/if}
              </div>
              <button class="run" onclick={() => browse(s)}>Choose files…</button>
              <button class="chip" disabled={busy} onclick={() => wholeOf(s)} title="Copies the whole snapshot into a new folder">Everything…</button>
            </div>
          {/each}
        {/each}
        <p class="m-0 mt-2 text-[11px] text-muted">Restoring never changes your backups. Files go into a new folder unless you choose otherwise.</p>
      {/if}

    {:else if step === 'browse' && snap}
      <p class="m-0 mb-1.5 text-muted">Snapshot from {when(snap)}</p>
      <nav class="mb-1.5 flex flex-wrap items-center gap-0.5" aria-label="Folder">
        {#each crumbs(dir) as crumb, i (crumb.path)}
          {#if i > 0}<span class="text-muted">›</span>{/if}
          <button class="cursor-pointer rounded border-0 bg-transparent px-1 py-0.5 text-xs hover:bg-hover {crumb.path === dir ? 'font-semibold text-ink' : 'text-accent'}" disabled={crumb.path === dir} onclick={() => open(crumb.path)}>{crumb.name}</button>
        {/each}
      </nav>
      {#if loading && !listing}
        <p class="m-0 text-muted" role="status">Reading…</p>
      {:else if listing}
        <ul class="card m-0 list-none rounded-xl p-1" aria-label="Contents" aria-busy={loading}>
          {#each listing.entries as entry (entry.path)}
            <li class="flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-hover">
              <input type="checkbox" aria-label={`Restore ${entry.name}`} checked={!!selected[entry.path]} onchange={() => toggle(entry)} />
              {#if entry.kind === 'dir'}
                <button class="min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-ink" onclick={() => open(entry.path)} title={entry.path}>📁 {entry.name}</button>
              {:else}
                <span class="min-w-0 flex-1 truncate" title={entry.path}>{entry.name}</span>
                <span class="shrink-0 tabular-nums text-muted">{formatBytes(entry.size)}</span>
              {/if}
            </li>
          {:else}
            <li class="px-2 py-1.5 text-muted">Nothing in this folder.</li>
          {/each}
        </ul>
        {#if listing.truncated}<p class="m-0 mt-1 text-[11px] text-warn">This folder is large; only the first {listing.entries.length} items are shown. Choose the folder itself to restore all of it.</p>{/if}
      {/if}
      <div class="sticky bottom-0 -mx-3.5 mt-2 flex items-center gap-2 border-t border-line bg-panel px-3.5 py-2">
        <span class="min-w-0 flex-1 truncate text-muted">{chosen.length === 0 ? 'Tick the files or folders you want back.' : `${plural(chosen.length, 'item')} chosen · ${describeItems(paths)}`}</span>
        {#if chosen.length > 0}<button class="chip" onclick={() => { selected = {}; }}>Clear</button>{/if}
        <button class="run" disabled={chosen.length === 0 || chosen.length > 100} onclick={() => choosing(snap!)}>Restore…</button>
      </div>

    {:else if (step === 'options' || step === 'whole') && snap}
      {#if whole}
        <section class="rounded-xl border border-danger bg-panel px-3 py-2.5" aria-label="Restore everything">
          <p class="m-0 text-[13px] font-semibold text-danger">Restore the whole snapshot?</p>
          <p class="m-0 mt-1">This copies <strong>everything</strong> from {when(snap)} into a folder. Your current files are not touched, but it can take a long time and a lot of disk space. If you only need a few files, go back and choose them.</p>
          <p class="m-0 mt-1.5 text-muted" role="status">
            {#if estimating}Working out how big it is…
            {:else if estimate && estimate.bytes !== null}About <strong class="text-ink">{formatBytes(estimate.bytes)}</strong> in {(estimate.files ?? 0).toLocaleString()} files and folders · {formatBytes(estimate.free)} free where it is going
            {:else}Size unknown.{/if}
          </p>
          {#if !estimating && !spaceKnown}
            <label class="mt-1.5 flex items-start gap-2"><input type="checkbox" bind:checked={skipSpace} /> <span>I could not check for free space; restore anyway</span></label>
          {/if}
          {#if tooBig}<p class="m-0 mt-1 font-semibold text-danger" role="alert">There is not enough free space for this. Choose a folder on a bigger disk, or restore only what you need.</p>{/if}
        </section>
      {:else}
        <p class="m-0 text-muted">Restoring {plural(paths.length, 'item')} from {when(snap)}: <span class="text-ink">{describeItems(paths)}</span></p>
      {/if}

      <p class="heading">Put it in</p>
      <label class="mb-1 flex items-start gap-2"><input type="radio" name="where" value="new" bind:group={where} onchange={() => { if (whole) void measure(); }} />
        <span><strong>A new folder</strong> <span class="text-muted">· ~/vivo-restore/{task.name}/{snap.id}. Nothing is overwritten.</span></span></label>
      <label class="mb-1 flex items-start gap-2"><input type="radio" name="where" value="folder" bind:group={where} onchange={() => { if (!folder) void pickFolder(); }} />
        <span><strong>A folder I choose</strong>{#if folder} <span class="break-all text-muted">· {folder}</span>{/if} <button class="chip ml-1" onclick={pickFolder}>Choose…</button></span></label>
      {#if !whole}
        <label class="mb-1 flex items-start gap-2"><input type="radio" name="where" value="original" bind:group={where} />
          <span><strong>Where it came from</strong> <span class="text-muted">· puts it back among your files</span></span></label>
        {#if where !== 'new'}
          <label class="heading block" for="rule">If a file is already there</label>
          <select id="rule" class="field w-full" bind:value={overwrite} onchange={() => { understood = false; }}>
            {#each OVERWRITE as o (o.value)}<option value={o.value}>{o.label}</option>{/each}
          </select>
        {/if}
        {#if replaces}
          <div class="mt-2 rounded-lg border border-warn px-2.5 py-2" role="note">
            <p class="m-0 text-warn">This can replace files on this Mac with older copies from the backup, and what is replaced cannot be brought back. Run a preview first to see what it would touch.</p>
            <label class="mt-1.5 flex items-start gap-2"><input type="checkbox" bind:checked={understood} /> <span>I understand this replaces files on this Mac</span></label>
          </div>
        {/if}
      {/if}

      <label class="mt-2.5 flex items-start gap-2"><input type="checkbox" bind:checked={verify} /> <span>Check the restored files against the backup <span class="text-muted">(slower, catches damage)</span></span></label>

      {#if whole}
        <label class="heading block" for="type-name">Type <code>{task.name}</code> to confirm</label>
        <input id="type-name" class="field w-full" bind:value={typed} autocomplete="off" spellcheck="false" placeholder={task.name} />
      {/if}

      {#if shownPreview}
        <section class="card mt-2.5 rounded-xl px-3 py-2" aria-label="Preview" role="status">
          <p class="m-0 font-semibold">Preview · nothing was written</p>
          <p class="m-0 mt-0.5 text-muted">{shownPreview.summary ?? 'Nothing would be restored.'}</p>
          {#if shownPreview.preview.length > 0}
            <ul class="m-0 mt-1 max-h-28 list-none overflow-y-auto p-0 font-mono text-[11px] text-muted">
              {#each shownPreview.preview as line (line)}<li class="truncate" title={line}>{line}</li>{/each}
            </ul>
          {/if}
        </section>
      {/if}

      <div class="mt-3 flex items-center gap-2">
        <button class="chip" disabled={busy || previewing || (where === 'folder' && !folder) || (!whole && paths.length === 0)} onclick={check}>{previewing ? 'Checking…' : 'Preview'}</button>
        <span class="flex-1"></span>
        <button class={`run ${whole || replaces ? '!bg-danger' : ''}`} disabled={!ready} onclick={go}>{whole ? 'Restore everything' : replaces ? 'Replace files' : 'Restore'}</button>
      </div>

    {:else if step === 'working'}
      <div class="flex flex-col items-center gap-3 py-10 text-center" role="status">
        <p class="m-0 text-[13px] font-semibold">Restoring {whole ? 'everything' : plural(paths.length, 'item')}…</p>
        <p class="m-0 max-w-[280px] text-muted">You can close this window; the restore keeps going. Come back to see how it finished.</p>
        <button class="chip" onclick={() => void cancelRestore()}>Stop</button>
      </div>

    {:else if step === 'done' && result}
      <section class="card rounded-xl px-3 py-3" role="status">
        <p class="m-0 text-[13px] font-semibold text-ok">● Restored</p>
        <p class="m-0 mt-1 break-all">{whole ? 'Everything is in' : 'Your files are in'} <code>{result.target}</code></p>
        {#if result.summary}<p class="m-0 mt-1 text-muted">{result.summary}</p>{/if}
        {#if verify}<p class="m-0 mt-1 text-muted">The restored files were checked against the backup.</p>{/if}
        <div class="mt-2.5 flex gap-2">
          <button class="run" onclick={() => void revealRestored().catch((e) => { error = String(e); })}>Show in Finder</button>
          <button class="chip" onclick={back}>Done</button>
        </div>
      </section>
    {/if}
  </div>
</main>
