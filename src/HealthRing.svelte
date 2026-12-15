<script lang="ts">
  import type { Verdict } from './lib/vivo';

  /** One arc per place a copy is kept, coloured by how it is doing; the middle says how many are fine. */
  let { verdicts, busy = false, label }: { verdicts: Verdict[]; busy?: boolean; label: string } = $props();

  const stroke: Record<Verdict, string> = { ok: 'stroke-ok', note: 'stroke-warn', problem: 'stroke-danger' };
  const healthy = $derived(verdicts.filter((v) => v === 'ok').length);
  const size = $derived(100 / Math.max(1, verdicts.length));
  const gap = $derived(verdicts.length > 1 ? Math.min(3, size / 3) : 0);
</script>

<div class="relative h-11 w-11 shrink-0" role="img" aria-label={label}>
  <svg viewBox="0 0 36 36" class={`h-full w-full -rotate-90 ${busy ? 'spin' : ''}`} aria-hidden="true">
    <circle cx="18" cy="18" r="15.9155" fill="none" class="stroke-hover" stroke-width="3.4" />
    {#if busy}
      <circle cx="18" cy="18" r="15.9155" fill="none" class="stroke-accent" stroke-width="3.4" stroke-linecap="round" stroke-dasharray="28 72" />
    {:else}
      {#each verdicts as v, i}
        <circle
          cx="18" cy="18" r="15.9155" fill="none" class={`${stroke[v]} arc`} stroke-width="3.4" stroke-linecap="butt"
          stroke-dasharray={`${size - gap} ${100 - size + gap}`} stroke-dashoffset={-(i * size)}
        />
      {/each}
    {/if}
  </svg>
  <span class="absolute inset-0 flex items-center justify-center text-[11px] font-semibold tabular-nums" aria-hidden="true">
    {busy ? '↻' : verdicts.length ? `${healthy}/${verdicts.length}` : '–'}
  </span>
</div>
