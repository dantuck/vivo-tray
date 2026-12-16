<script lang="ts">
  import { dayLabel, gapWindowDays, inGap, longestGap, oldestSnapshot, snapshotCount, snapshotDays, snapshotGaps, span } from './lib/insight';
  import { plural } from './lib/summary';
  import type { SnapshotHistory } from './lib/vivo';

  /** Snapshots per day over the last month; hover or focus a bar to read it. A day with none, inside a stretch
   *  longer than the schedule explains, is marked as a gap. */
  let { history, now, intervalHours, onpick }: { history: SnapshotHistory; now: number; intervalHours: number; onpick?: ((dayStart: number) => void) | undefined } = $props();

  const days = $derived(snapshotDays(history, now, 30));
  const top = $derived(Math.max(1, ...days.map((d) => d.count)));
  const total = $derived(snapshotCount(history));
  const oldest = $derived(oldestSnapshot(history));
  const gaps = $derived(snapshotGaps(history, intervalHours, now));
  const worst = $derived(longestGap(gaps));
  const windowDays = $derived(gapWindowDays(intervalHours));
  let hovered = $state<number | null>(null);

  const caption = $derived.by(() => {
    if (hovered === null) return `${plural(total, 'restore point')}${oldest !== null ? ` · reaches back ${span(now - oldest)}` : ''}`;
    const d = days[hovered]!;
    const what = d.count === 0 ? (inGap(gaps, d.start, d.end) ? 'no snapshot (gap)' : 'none') : plural(d.count, 'snapshot');
    return `${dayLabel(d.start)} · ${what}`;
  });
</script>

<div>
  <p class="m-0 mb-1 text-[11px] text-muted" aria-live="polite">{caption}</p>
  <div class="flex h-8 items-end gap-px" role="group" aria-label="Snapshots per day, last 30 days" onmouseleave={() => { hovered = null; }}>
    {#each days as day, i (day.start)}
      <button
        class={`flex h-full flex-1 items-end border-0 bg-transparent p-0 ${day.count > 0 && onpick ? 'cursor-pointer' : 'cursor-default'}`}
        aria-label={`${dayLabel(day.start)}: ${plural(day.count, 'snapshot')}${day.count > 0 && onpick ? ', choose one to restore from' : ''}`}
        onmouseenter={() => { hovered = i; }} onfocus={() => { hovered = i; }}
        onclick={() => { if (day.count > 0) onpick?.(day.start); }}
      >
        <div
          class={`w-full rounded-sm ${day.count > 0 ? (hovered === i ? 'bg-accent' : 'bg-ok opacity-80') : inGap(gaps, day.start, day.end) ? 'bg-warn opacity-70' : 'bg-hover'}`}
          style={`height: ${day.count === 0 ? (inGap(gaps, day.start, day.end) ? 40 : 2) : Math.max(18, (day.count / top) * 100)}%`}
        ></div>
      </button>
    {/each}
  </div>
  <p class="m-0 mt-0.5 flex justify-between text-[10px] text-muted"><span>{dayLabel(days[0]!.start)} · older snapshots are thinned by retention{onpick ? ' · click a day to restore from it' : ''}</span><span>today</span></p>
  <p class={`m-0 mt-1 text-[11px] ${worst ? 'text-warn' : 'text-muted'}`}>
    {#if worst}Longest gap: {span(worst.to - worst.from)} ({dayLabel(worst.from)} – {dayLabel(worst.to)}){:else}No gaps in the last {windowDays} days{/if}
  </p>
</div>
