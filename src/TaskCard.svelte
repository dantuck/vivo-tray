<script lang="ts">
  import HistoryChart from './HistoryChart.svelte';
  import Meter from './Meter.svelte';
  import { ageCaption, describeNext, freshness, intervalHours, lastChecked, nextRun, remoteBehind, scheduleOf, taskFreshness } from './lib/insight';
  import { ago, byUrgency, permissionBlocked, recoveryNeedsAttention, remoteName } from './lib/summary';
  import { getSnapshots, openPrivacy, type Report, type SnapshotHistory, type Task, type Verdict } from './lib/vivo';

  let { task, report, now, busy, open, ontoggle, onbackup, onnotice }: {
    task: Task; report: Report; now: number; busy: boolean; open: boolean;
    ontoggle: () => void; onbackup: () => void; onnotice: (message: string) => void;
  } = $props();

  const colour: Record<Verdict, string> = { ok: 'text-ok', note: 'text-warn', problem: 'text-danger' };
  const fill: Record<Verdict, string> = { ok: 'bg-ok', note: 'bg-warn', problem: 'bg-danger' };
  const dot = (v: Verdict) => (v === 'ok' ? '●' : v === 'note' ? '◐' : '▲');

  const limit = $derived(report.max_age_hours ?? 48);
  const overall = $derived(taskFreshness(task, now, limit));
  const behind = $derived(remoteBehind(task, now, limit));
  const when = $derived(task.paused ? null : scheduleOf(report, task));
  const next = $derived(nextRun(when, now));
  const checked = $derived(lastChecked(task, now));
  const places = $derived((task.local ? 1 : 0) + task.remotes.length);
  const worst = $derived<Verdict>(task.problems > 0 ? 'problem' : [task.local?.verdict, ...task.remotes.map((r) => r.verdict)].includes('note') ? 'note' : 'ok');
  const snapshotAt = $derived(task.local?.latest_snapshot?.time ?? null);
  const summary = $derived(
    task.running ? 'Backing up now…'
      : snapshotAt !== null ? `Backed up ${ago(now - snapshotAt)}`
      : (task.local?.message ?? 'Not checked yet'),
  );
  const subtitle = $derived(
    task.running ? summary : next !== null ? `${summary} · next ${describeNext(next, now).split(' · ')[0]}` : `${summary} · ${places} ${places === 1 ? 'copy' : 'copies'}`,
  );

  let history = $state<SnapshotHistory | null>(null);
  let loaded = '';
  $effect(() => {
    // Read once the card is open, and again when a new snapshot lands.
    const key = `${task.name}:${snapshotAt}`;
    if (!open || loaded === key) return;
    loaded = key;
    getSnapshots(task.name)
      .then((h) => { history = Array.isArray(h?.repos) ? h : null; })
      .catch(() => { history = null; });
  });
</script>

<section class="card rounded-xl" aria-label={task.name}>
  <div class="flex items-center gap-1 px-3 py-2.5">
    <button class="flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-left text-ink" aria-expanded={open} onclick={ontoggle}>
      <span class={`text-[10px] text-muted chev ${open ? 'open' : ''}`} aria-hidden="true">▸</span>
      <span class={`text-xs ${colour[worst]}`} aria-hidden="true">{dot(worst)}</span>
      <span class="min-w-0">
        <span class="flex items-center gap-2">
          <h2 class="m-0 text-[13px] font-semibold tracking-tight">{task.name}</h2>
          {#if task.running}<span class="text-[11px] text-accent">running</span>{/if}
          {#if task.paused}<span class="rounded-full bg-hover px-2 text-[10px] text-warn">paused</span>{/if}
        </span>
        <span class="block truncate text-[11px] text-muted">{subtitle}</span>
      </span>
    </button>
    <button class="chip" disabled={busy} onclick={onbackup}>Back up</button>
  </div>
  <div class="flex items-center gap-2 px-3 pb-2.5 -mt-0.5">
    <div class="min-w-0 flex-1"><Meter fresh={overall} running={task.running} title={overall ? `Oldest copy is ${Math.round(overall.fraction * 100)}% of the ${limit} hours vivo allows` : ''} /></div>
    {#if behind && !task.running}<span class={`shrink-0 text-[10px] tabular-nums ${behind.verdict === 'ok' ? 'text-muted' : behind.verdict === 'note' ? 'text-warn' : 'text-danger'}`}>{ageCaption(behind, limit)}</span>{/if}
  </div>

  {#if open}
    <div class="border-t border-line px-3 py-2.5 reveal">
      {#if task.local}
        <p class={`m-0 text-xs ${colour[task.local.verdict]}`}>{dot(task.local.verdict)} <span class="text-ink">Latest backup</span> · {task.local.message}</p>
      {/if}
      {#each byUrgency(task.remotes) as remote (remote.url)}
        {@const f = freshness(remote.last_ok_at, now, limit)}
        <div class="mt-1.5">
          <p class={`m-0 text-xs break-words ${colour[remote.verdict]}`}>{dot(remote.verdict)} <span class="text-ink">{remoteName(remote.url)}</span> · {remote.message}</p>
          {#if f}<div class="ml-4 mt-1 h-0.5 overflow-hidden rounded-full bg-hover"><div class={`h-full rounded-full ${fill[f.verdict]}`} style={`width: ${Math.max(4, Math.round(f.fraction * 100))}%`}></div></div>{/if}
          {#if recoveryNeedsAttention(remote) && remote.recovery}
            <p class={`m-0 ml-4 mt-0.5 text-xs ${colour[remote.recovery.verdict]}`}>Recovery copy · {remote.recovery.message}</p>
          {/if}
        </div>
      {/each}
      {#if next !== null || checked}
        <dl class="m-0 mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
          {#if next !== null}<dt class="text-muted">Next backup</dt><dd class="m-0">{describeNext(next, now)}</dd>{/if}
          {#if checked}<dt class="text-muted">Integrity checked</dt><dd class={`m-0 ${checked.verdict === 'ok' ? '' : 'text-warn'}`}>{ago(now - checked.at)}</dd>{/if}
        </dl>
      {/if}
      {#if task.last_run.message}
        <p class={`m-0 mt-1.5 text-xs ${colour[task.last_run.verdict]}`}>Last run · {task.last_run.message}</p>
      {/if}
      {#if permissionBlocked(task)}
        <div class="mt-1.5 rounded-md border border-line bg-panel px-2 py-1.5 text-xs" role="note">
          <p class="m-0 text-muted">macOS stopped this backup reading a folder. One started here or on a schedule needs Full Disk Access for the <code>vivo</code> program, and one started from Terminal for Terminal.</p>
          <button class="chip mt-1.5" onclick={() => openPrivacy().catch((e) => onnotice(String(e)))}>Open Privacy settings</button>
        </div>
      {/if}
      {#each task.last_run.warnings as warning}
        <p class="m-0 mt-1 text-xs text-warn">Note · {warning}</p>
      {/each}
      {#if history && history.repos.some((r) => !r.remote && r.snapshots.length > 0)}
        <div class="mt-2.5 border-t border-line pt-2"><HistoryChart {history} {now} intervalHours={intervalHours(when, limit)} /></div>
      {/if}
    </div>
  {/if}
</section>
