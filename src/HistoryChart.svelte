<script lang="ts">
  import { dayLabel, snapshotCount, snapshotDays } from './lib/insight';
  import type { SnapshotHistory } from './lib/vivo';

  /** Snapshots per day over the last month; hover or focus a bar to read it. */
  let { history, now }: { history: SnapshotHistory; now: number } = $props();

  const days = $derived(snapshotDays(history, now, 30));
  const top = $derived(Math.max(1, ...days.map((d) => d.count)));
  const total = $derived(snapshotCount(history));
  let hovered = $state<number | null>(null);
  const caption = $derived.by(() => {
    if (hovered === null) return `${total} snapshot${total === 1 ? '' : 's'} kept · last 30 days`;
    const d = days[hovered]!;
    return `${dayLabel(d.start)} · ${d.count === 0 ? 'none' : d.count === 1 ? '1 snapshot' : `${d.count} snapshots`}`;
  });
</script>

<div>
  <p class="m-0 mb-1 flex items-baseline justify-between text-[11px] text-muted" aria-live="polite">
    <span>{caption}</span>
  </p>
  <div class="flex h-8 items-end gap-px" role="group" aria-label="Snapshots per day, last 30 days" onmouseleave={() => { hovered = null; }}>
    {#each days as day, i (day.start)}
      <button
        class="flex h-full flex-1 cursor-default items-end border-0 bg-transparent p-0"
        aria-label={`${dayLabel(day.start)}: ${day.count} ${day.count === 1 ? 'snapshot' : 'snapshots'}`}
        onmouseenter={() => { hovered = i; }} onfocus={() => { hovered = i; }}
      >
        <div
          class={`w-full rounded-sm ${day.count === 0 ? 'bg-hover' : hovered === i ? 'bg-accent' : 'bg-ok opacity-80'}`}
          style={`height: ${day.count === 0 ? 2 : Math.max(18, (day.count / top) * 100)}%`}
        ></div>
      </button>
    {/each}
  </div>
  <p class="m-0 mt-0.5 flex justify-between text-[10px] text-muted"><span>{dayLabel(days[0]!.start)}</span><span>today</span></p>
</div>
