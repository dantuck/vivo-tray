<script lang="ts">
  import { onMount } from 'svelte';
  import { ago, byUrgency, headline, orderTasks, recoveryNeedsAttention, remoteName, scheduleLine } from './lib/summary';
  import { getStatus, hidePanel, onShown, onStatus, onStatusError, openLog, runTask, type Report, type Task, type Verdict } from './lib/vivo';

  let report = $state<Report | null>(null);
  let error = $state<string | null>(null);
  let refreshing = $state(false);
  let notice = $state<string | null>(null);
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
    } catch (e) {
      error = String(e);
    } finally {
      refreshing = false;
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
      onStatus((r) => { report = r; error = null; }),
      onStatusError((m) => { error = m; }),
      onShown(() => { now = Date.now() / 1000; }),
    ];
    // The first report may already be waiting.
    getStatus(false).then((r) => { report ??= r; }).catch((e) => { error ??= String(e); });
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
  <section class="rounded-lg border border-line bg-raised px-3 py-2" aria-label={task.name}>
    <div class="flex items-center gap-2">
      <h2 class="m-0 text-[13px] font-semibold">{task.name}</h2>
      {#if task.running}<span class="text-[11px] text-accent">running</span>{/if}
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
    {#each task.last_run.warnings as warning}
      <p class="m-0 mt-0.5 text-xs text-warn">Note · {warning}</p>
    {/each}
  </section>
{/snippet}

<main class="flex h-screen flex-col overflow-hidden rounded-xl border border-line bg-panel text-ink">
  <header class="flex items-center gap-2 px-3 pt-3 pb-2">
    {#if head}
      <span class={head.tone === 'problem' ? 'text-danger' : head.tone === 'busy' ? 'text-accent' : 'text-ok'} aria-hidden="true">{head.tone === 'problem' ? '▲' : head.tone === 'busy' ? '↻' : '●'}</span>
      <h1 class="m-0 text-sm font-semibold" aria-live="polite">{head.text}</h1>
    {:else}
      <h1 class="m-0 text-sm font-semibold text-muted">{error ? 'Vivo' : 'Reading backup status…'}</h1>
    {/if}
    <span class="flex-1"></span>
    <button class="run" disabled={busy || !report} onclick={() => backUp(null)}>Back up now</button>
  </header>

  <div class="flex-1 overflow-y-auto px-3 pb-2">
    {#if error}
      <div class="rounded-lg border border-line bg-raised px-3 py-2 text-xs" role="alert">
        <p class="m-0 font-semibold text-danger">Could not read the backup status</p>
        <p class="m-0 mt-1 break-words text-muted">{error}</p>
        <button class="chip mt-2" disabled={refreshing} onclick={refresh}>Try again</button>
      </div>
    {/if}
    {#if notice}<p class="m-0 mb-2 text-xs text-danger" role="alert">{notice}</p>{/if}
    {#if report}
      <div class="flex flex-col gap-2">
        {#each orderTasks(report.tasks) as task (task.name)}{@render taskCard(task)}{/each}
      </div>
    {/if}
  </div>

  <footer class="flex items-center gap-2 border-t border-line px-3 py-2 text-[11px] text-muted">
    <span class="min-w-0 flex-1 truncate" title={report ? scheduleLine(report) : ''}>
      {#if report}{scheduleLine(report)} · updated {ago(now - report.generated_at)}{/if}
    </span>
    <button class="chip" onclick={showLog}>Log</button>
    <button class="chip" disabled={refreshing} onclick={refresh}>{refreshing ? 'Reading…' : 'Refresh'}</button>
  </footer>
</main>
