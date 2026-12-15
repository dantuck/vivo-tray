<script lang="ts">
  import { dayLabel, inGap, intervalHours, snapshotDays, snapshotGaps, weekdayLabel, type Day } from './lib/insight';
  import type { SnapshotHistory } from './lib/vivo';

  export interface Row { name: string; history: SnapshotHistory | null; when: string | null }

  /** One row per task and one cell per day for the last week: was a snapshot made, or was there a gap? Click a row to open its card. */
  let { rows, now, limit, onpick }: { rows: Row[]; now: number; limit: number; onpick: (name: string) => void } = $props();

  const DAYS = 7;
  type Cell = Day & { state: 'ok' | 'gap' | 'none' | 'unknown' };

  const grid = $derived(
    rows.map((row) => {
      if (!row.history) return { name: row.name, cells: null as Cell[] | null };
      const gaps = snapshotGaps(row.history, intervalHours(row.when, limit), now);
      const cells = snapshotDays(row.history, now, DAYS).map((d): Cell => ({ ...d, state: d.count > 0 ? 'ok' : inGap(gaps, d.start, d.end) ? 'gap' : 'none' }));
      return { name: row.name, cells };
    }),
  );
  const heads = $derived(snapshotDays({ repos: [] }, now, DAYS));
  const known = $derived(grid.flatMap((r) => r.cells ?? []));
  const missed = $derived(known.filter((c) => c.state === 'gap').length);

  let pointed = $state<string | null>(null);
  const say = (name: string, c: Cell) => `${name} · ${dayLabel(c.start)} · ${c.count === 0 ? (c.state === 'gap' ? 'no snapshot (gap)' : 'none yet') : c.count === 1 ? '1 snapshot' : `${c.count} snapshots`}`;
  const fill = { ok: 'bg-ok opacity-80', gap: 'bg-warn opacity-80', none: 'bg-hover', unknown: 'bg-hover' } as const;
</script>

<div class="card mb-2.5 rounded-xl px-3 py-2.5" role="group" aria-label="Last 7 days">
  <div class="flex items-baseline justify-between text-[11px] text-muted">
    <span class="truncate" aria-live="polite">{pointed ?? (known.length === 0 ? 'Last 7 days' : missed === 0 ? 'Last 7 days · every run has a snapshot' : `Last 7 days · ${missed} missed ${missed === 1 ? 'day' : 'days'}`)}</span>
  </div>
  <div class="mt-1.5 grid items-center gap-x-2 gap-y-1" style={`grid-template-columns: minmax(0, 5.5rem) repeat(${DAYS}, minmax(0, 1fr))`} onmouseleave={() => { pointed = null; }} role="presentation">
    <span></span>
    {#each heads as day}<span class="text-center text-[9px] text-muted">{weekdayLabel(day.start).slice(0, 2)}</span>{/each}
    {#each grid as row (row.name)}
      <button class="cursor-pointer truncate border-0 bg-transparent p-0 text-left text-[11px] text-ink hover:underline" onclick={() => onpick(row.name)}>{row.name}</button>
      {#each row.cells ?? Array.from({ length: DAYS }, () => null) as cell}
        {#if cell}
          <button
            class={`h-3.5 cursor-pointer rounded-[3px] border-0 p-0 ${fill[cell.state]} hover:opacity-100`}
            aria-label={say(row.name, cell)}
            onmouseenter={() => { pointed = say(row.name, cell); }} onfocus={() => { pointed = say(row.name, cell); }} onclick={() => onpick(row.name)}
          ></button>
        {:else}
          <span class="h-3.5 rounded-[3px] bg-hover pulse"></span>
        {/if}
      {/each}
    {/each}
  </div>
</div>
