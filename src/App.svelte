<script lang="ts">
  import { onMount } from 'svelte';
  import Settings from './Settings.svelte';
  import { ago, byUrgency, headline, orderTasks, percent, permissionBlocked, recoveryNeedsAttention, remoteName, scheduleLine, setupChecks } from './lib/summary';
  import {
    checkUpdate, getStatus, health, hidePanel, installUpdate, onCheckUpdate, onOpenSettings, onShown, onStatus, onStatusError, onUpdateFound, onUpdateProgress,
    openLog, openPrivacy, runTask, updateVivo, type Health, type Offer, type Report, type Task, type Verdict,
  } from './lib/vivo';

  let settingsOpen = $state(false);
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

  const colour: Record<Verdict, string> = { ok: 'text-ok', note: 'text-warn', problem: 'text-danger' };
  const dot = (v: Verdict) => (v === 'ok' ? '●' : v === 'note' ? '◐' : '▲');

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
    const clock = setInterval(() => { now = Date.now() / 1000; }, 20_000);
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') void hidePanel(); };
    window.addEventListener('keydown', escape);
    return () => {
      clearInterval(clock);
      window.removeEventListener('keydown', escape);
      stops.forEach((stop) => void stop.then((f) => f()));
    };
  });
</script>

{#snippet taskCard(task: Task)}
  <section class="card rounded-xl px-3.5 py-3" aria-label={task.name}>
    <div class="flex items-center gap-2">
      <h2 class="m-0 text-[13px] font-semibold tracking-tight">{task.name}</h2>
      {#if task.running}<span class="text-[11px] text-accent">running</span>{/if}
      {#if task.paused}<span class="rounded-full bg-hover px-2 text-[10px] text-warn">paused</span>{/if}
      <span class="flex-1"></span>
      <button class="chip" disabled={busy} onclick={() => backUp(task.name)}>Back up</button>
    </div>
    {#if task.local}
      <p class={`m-0 mt-1 text-xs ${colour[task.local.verdict]}`}>{dot(task.local.verdict)} <span class="text-ink">Latest backup</span> · {task.local.message}</p>
    {/if}
    {#each byUrgency(task.remotes) as remote (remote.url)}
      <p class={`m-0 mt-0.5 text-xs break-words ${colour[remote.verdict]}`}>{dot(remote.verdict)} <span class="text-ink">{remoteName(remote.url)}</span> · {remote.message}</p>
      {#if recoveryNeedsAttention(remote) && remote.recovery}
        <p class={`m-0 ml-4 text-xs ${colour[remote.recovery.verdict]}`}>Recovery copy · {remote.recovery.message}</p>
      {/if}
    {/each}
    {#if task.last_run.message}
      <p class={`m-0 mt-0.5 text-xs ${colour[task.last_run.verdict]}`}>Last run · {task.last_run.message}</p>
    {/if}
    {#if permissionBlocked(task)}
      <div class="mt-1.5 rounded-md border border-line bg-panel px-2 py-1.5 text-xs" role="note">
        <p class="m-0 text-muted">macOS stopped this backup reading a folder. One started here or on a schedule needs Full Disk Access for the <code>vivo</code> program, and one started from Terminal for Terminal.</p>
        <button class="chip mt-1.5" onclick={() => openPrivacy().catch((e) => { notice = String(e); })}>Open Privacy settings</button>
      </div>
    {/if}
    {#each task.last_run.warnings as warning}
      <p class="m-0 mt-0.5 text-xs text-warn">Note · {warning}</p>
    {/each}
  </section>
{/snippet}

{#if settingsOpen}
  <Settings onback={() => { settingsOpen = false; }} />
{:else}
<main class="flex h-screen flex-col overflow-hidden rounded-2xl border border-line bg-panel text-ink">
  <header class="flex items-center gap-2 px-4 pt-4 pb-3">
    {#if head}
      <span class={head.tone === 'problem' ? 'text-danger' : head.tone === 'busy' ? 'text-accent' : 'text-ok'} aria-hidden="true">{head.tone === 'problem' ? '▲' : head.tone === 'busy' ? '↻' : '●'}</span>
      <h1 class="m-0 text-[15px] font-semibold tracking-tight" aria-live="polite">{head.text}</h1>
    {:else}
      <h1 class="m-0 text-sm font-semibold text-muted">{error ? 'Vivo' : 'Reading backup status…'}</h1>
    {/if}
    <span class="flex-1"></span>
    <button class="run" disabled={busy || !report} onclick={() => backUp(null)}>Back up now</button>
  </header>

  <div class="flex-1 overflow-y-auto px-3.5 pb-3">
    {#if offer}
      <div class="mb-2 card rounded-xl px-3.5 py-3 text-xs ring-1 ring-accent" role="status">
        <p class="m-0 font-semibold">Vivo {offer.version} is available</p>
        {#if offer.notes}<p class="m-0 mt-1 whitespace-pre-line break-words text-muted">{offer.notes}</p>{/if}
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
    {#if report}
      <div class="flex flex-col gap-2.5">
        {#each orderTasks(report.tasks) as task (task.name)}{@render taskCard(task)}{/each}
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
