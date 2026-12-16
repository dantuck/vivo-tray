<script lang="ts">
  import { onMount, tick } from 'svelte';
  import Restore from './Restore.svelte';
  import Settings from './Settings.svelte';
  import Notes from './Notes.svelte';
  import HealthRing, { type Arc } from './HealthRing.svelte';
  import TaskCard from './TaskCard.svelte';
  import Protection from './Protection.svelte';
  import { newestSnapshot, scheduleFor, tally } from './lib/insight';
  import { ago, elapsed, headline, orderTasks, percent, permissionBlocked, recoveryNeedsAttention, remoteName, scheduleLine, setupChecks } from './lib/summary';
  import {
    checkUpdate, getSnapshots, getStatus, health, hidePanel, installUpdate, onCheckUpdate, onOpenSettings, onShown, onStatus, onStatusError, onUpdateFound, onUpdateProgress,
    openLog, runTask, updateVivo, type Health, type Offer, type Report, type SnapshotHistory, type Task, type Verdict,
  } from './lib/vivo';

  let settingsOpen = $state(false);
  // The task whose snapshots are being looked through, and the day a click on its chart named.
  let restoring = $state<{ name: string; day: number | null } | null>(null);
  let report = $state<Report | null>(null);
  let error = $state<string | null>(null);
  let refreshing = $state(false);
  let notice = $state<string | null>(null);
  let setup = $state<Health | null>(null);
  let working = $state<string | null>(null);
  let offer = $state<Offer | null>(null);
  let progress = $state<string | null>(null);
  // Ticks so "updated 2 minutes ago" stays true while the panel is open.
  let now = $state(Date.now() / 1000);

  const head = $derived(report ? headline(report) : null);
  const busy = $derived((report?.running.length ?? 0) > 0);
  // Looked up in the report each time, so it follows the task as vivo reports it.
  const restoringTask = $derived(restoring ? report?.tasks.find((t) => t.name === restoring!.name) : undefined);

  const counts = $derived(report ? tally(report) : null);
  const arcs = $derived<Arc[]>(
    report
      ? report.tasks.flatMap((t) => [
          ...(t.local ? [{ verdict: t.local.verdict, label: `${t.name} · latest backup · ${t.local.message}`, task: t.name }] : []),
          ...t.remotes.map((r) => ({ verdict: r.verdict, label: `${t.name} · ${remoteName(r.url)} · ${r.message}`, task: t.name })),
        ])
      : [],
  );
  let pointed = $state<string | null>(null);
  const newest = $derived(report ? newestSnapshot(report) : null);
  const subline = $derived(
    !report ? ''
      : report.running[0] ? `Running for ${elapsed(now - report.running[0].started_at)}`
      : [`${report.tasks.length} ${report.tasks.length === 1 ? 'task' : 'tasks'}`, newest !== null ? `newest snapshot ${ago(now - newest)}` : null].filter(Boolean).join(' · '),
  );

  // Each task's snapshot history feeds both its chart and the week grid, so it is read once, here, whenever a full
  // read shows a newer snapshot.
  let histories = $state<Record<string, SnapshotHistory>>({});
  const seen: Record<string, string> = {};
  $effect(() => {
    if (!report?.repos_checked) return;
    for (const t of report.tasks) {
      const key = `${t.local?.latest_snapshot?.time ?? ''}`;
      if (seen[t.name] === key) continue;
      seen[t.name] = key;
      getSnapshots(t.name)
        .then((h) => { if (Array.isArray(h?.repos)) histories[t.name] = h; })
        .catch(() => { delete seen[t.name]; });
    }
  });
  const rows = $derived(report ? report.tasks.map((t) => ({ name: t.name, history: histories[t.name] ?? null, when: t.paused ? null : (scheduleFor(report!, t)?.when ?? null) })) : []);

  /** Opens a task's card and brings it into view. */
  async function pick(name: string) {
    opened[name] = true;
    await tick();
    document.getElementById(`task-${name}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  // Cards that need a look open themselves; a click, or Expand all, decides the rest.
  let opened = $state<Record<string, boolean>>({});
  const needsLook = (t: Task) => t.problems > 0 || t.running || !!t.last_run.warnings.length || t.local?.verdict === 'note' || t.remotes.some((r) => r.verdict !== 'ok');
  const isOpen = (t: Task) => opened[t.name] ?? needsLook(t);
  const allOpen = $derived(!!report && report.tasks.every(isOpen));
  function toggleAll() {
    if (!report) return;
    opened = Object.fromEntries(report.tasks.map((t) => [t.name, !allOpen]));
  }

  async function refresh() {
    refreshing = true;
    try {
      report = await getStatus(true);
      error = null;
      setup = null;
    } catch (e) {
      error = String(e);
      await explain();
    } finally {
      refreshing = false;
    }
  }

  /** Looks at why vivo cannot be read, for the setup card. */
  async function explain() {
    try {
      setup = await health();
    } catch {
      setup = null;
    }
  }

  async function updateTheVivo() {
    working = 'Updating vivo…';
    notice = null;
    try {
      await updateVivo();
      await refresh();
    } catch (e) {
      notice = String(e);
    } finally {
      working = null;
    }
  }

  const installCommand = 'curl -sSf https://raw.githubusercontent.com/dantuck/vivo/main/install.sh | sh';
  async function copyInstall() {
    try {
      await navigator.clipboard.writeText(installCommand);
      notice = 'Copied. Paste it in Terminal, then try again.';
    } catch {
      notice = installCommand;
    }
  }

  async function lookForUpdate(asked: boolean) {
    try {
      offer = (await checkUpdate(asked)) ?? (asked ? null : offer);
    } catch {
      // Not asked for, or offline: keep whatever is already offered.
    }
  }

  async function install() {
    working = 'Downloading the update…';
    notice = null;
    try {
      await installUpdate();
    } catch (e) {
      notice = String(e);
      working = null;
      progress = null;
    }
  }

  async function backUp(task: string | null) {
    notice = null;
    try {
      await runTask(task);
    } catch (e) {
      notice = String(e);
    }
  }

  async function showLog() {
    try {
      await openLog();
    } catch (e) {
      notice = String(e);
    }
  }

  // Ticks so "updated 2 minutes ago" stays true, and a running backup's clock moves.
  $effect(() => {
    const clock = setInterval(() => { now = Date.now() / 1000; }, busy ? 1000 : 20_000);
    return () => clearInterval(clock);
  });

  onMount(() => {
    const stops = [
      onStatus((r) => { report = r; error = null; setup = null; }),
      onStatusError((m) => { error = m; void explain(); }),
      onOpenSettings(() => { settingsOpen = true; }),
      onShown(() => { now = Date.now() / 1000; }),
      onUpdateFound(() => void lookForUpdate(false)),
      onCheckUpdate(() => void lookForUpdate(true)),
      onUpdateProgress((p) => { progress = percent(p.downloaded, p.total); }),
    ];
    void lookForUpdate(false);
    // The first report may already be waiting.
    getStatus(false).then((r) => { report ??= r; }).catch((e) => { error ??= String(e); void explain(); });
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') void hidePanel(); };
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('keydown', escape);
      stops.forEach((stop) => void stop.then((f) => f()));
    };
  });
</script>

{#if restoring && restoringTask}
  <Restore task={restoringTask} {now} {busy} day={restoring.day} history={histories[restoring.name] ?? null} onback={() => { restoring = null; }} />
{:else if settingsOpen}
  <Settings onback={() => { settingsOpen = false; }} />
{:else}
<main class="flex h-screen flex-col overflow-hidden rounded-2xl border border-line bg-panel text-ink">
  <header class="flex items-center gap-3 px-4 pt-4 pb-3">
    {#if head}
      <HealthRing {arcs} onhover={(l) => { pointed = l; }} onpick={(t) => void pick(t)} busy={head.tone === 'busy'} label={counts ? `${counts.healthy} of ${counts.total} copies healthy` : ''} />
      <div class="min-w-0 flex-1">
        <h1 class="m-0 text-[15px] font-semibold leading-tight tracking-tight" aria-live="polite">{head.text}</h1>
        <p class="m-0 mt-0.5 truncate text-[11px] text-muted" title={pointed ?? subline}>{pointed ?? subline}</p>
      </div>
    {:else}
      <h1 class="m-0 flex-1 text-sm font-semibold text-muted">{error ? 'Vivo' : 'Reading backup status…'}</h1>
    {/if}
    <button class="run" disabled={busy || !report} onclick={() => backUp(null)}>Back up now</button>
  </header>

  <div class="flex-1 overflow-y-auto px-3.5 pb-3">
    {#if offer}
      <div class="mb-2 card rounded-xl px-3.5 py-3 text-xs ring-1 ring-accent" role="status">
        <p class="m-0 font-semibold">Vivo {offer.version} is available</p>
        {#if offer.notes}<Notes notes={offer.notes} />{/if}
        <button class="run mt-2" disabled={working !== null} onclick={install}>{working ?? 'Install and restart'}{progress ? ` ${progress}` : ''}</button>
      </div>
    {/if}
    {#if error}
      <div class="card rounded-xl px-3.5 py-3 text-xs" role="alert">
        {#if setup}
          <p class="m-0 font-semibold">Set up vivo</p>
          <ul class="m-0 mt-1 list-none p-0">
            {#each setupChecks(setup) as check}
              <li class={check.ok ? 'text-ok' : 'text-danger'}>{check.ok ? '✓' : '✕'} <span class="text-ink">{check.label}</span>{#if check.detail}<span class="block break-words text-muted">{check.detail}</span>{/if}</li>
            {/each}
          </ul>
          {#if !setup.vivo}
            <p class="m-0 mt-2 break-all font-mono text-[11px] text-muted">{installCommand}</p>
            <button class="chip mt-2" onclick={copyInstall}>Copy install command</button>
          {:else if setup.outdated}
            <button class="run mt-2" disabled={working !== null} onclick={updateTheVivo}>{working ?? 'Update vivo'}</button>
          {/if}
          {#if setup.tools.some((t) => !t.found)}
            <p class="m-0 mt-2 text-muted">vivo also needs restic, sops and age: <code>brew install restic sops age</code></p>
          {/if}
        {:else}
          <p class="m-0 font-semibold text-danger">Could not read the backup status</p>
          <p class="m-0 mt-1 break-words text-muted">{error}</p>
        {/if}
        <button class="chip mt-2" disabled={refreshing} onclick={refresh}>Try again</button>
      </div>
    {/if}
    {#if notice}<p class="m-0 mb-2 text-xs text-danger" role="alert">{notice}</p>{/if}
    {#if !report && !error}
      <div class="flex flex-col gap-2.5" aria-hidden="true">
        {#each [0, 1, 2] as i (i)}
          <div class="card h-[74px] rounded-xl pulse"></div>
        {/each}
      </div>
    {/if}
    {#if report}
      <Protection {rows} {now} limit={report.max_age_hours ?? 48} onpick={(n) => void pick(n)} />
      {#if report.tasks.length > 1}
        <div class="mb-1.5 flex items-center justify-between px-1 text-[11px] text-muted">
          <span>Tasks</span>
          <button class="cursor-pointer border-0 bg-transparent p-0 text-[11px] text-muted hover:text-ink" onclick={toggleAll}>{allOpen ? 'Collapse all' : 'Expand all'}</button>
        </div>
      {/if}
      <div class="flex flex-col gap-2.5">
        {#each orderTasks(report.tasks) as task (task.name)}
          <TaskCard
            {task} {report} {now} {busy} open={isOpen(task)} history={histories[task.name] ?? null}
            ontoggle={() => { opened[task.name] = !isOpen(task); }}
            onbackup={() => backUp(task.name)}
            onrestore={(day) => { restoring = { name: task.name, day }; }}
            onnotice={(m) => { notice = m; }}
          />
        {/each}
      </div>
    {/if}
  </div>

  <footer class="flex items-center gap-1.5 border-t border-line px-4 py-2.5 text-[11px] text-muted">
    <span class="min-w-0 flex-1 truncate" title={report ? scheduleLine(report) : ''}>
      {#if report}{scheduleLine(report)} · updated {ago(now - report.generated_at)}{/if}
    </span>
    <button class="chip" disabled={!report} onclick={() => { settingsOpen = true; }}>Settings</button>
    <button class="chip" onclick={showLog}>Log</button>
    <button class="chip" disabled={refreshing} onclick={refresh}>{refreshing ? 'Reading…' : 'Refresh'}</button>
  </footer>
</main>
{/if}
