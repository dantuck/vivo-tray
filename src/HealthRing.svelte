<script lang="ts">
  import type { Verdict } from './lib/vivo';

  export interface Arc { verdict: Verdict; label: string; task: string }

  /** One arc per place a copy is kept, coloured by how it is doing; the middle says how many are fine.
   *  Hovering an arc reports what it stands for through `onhover`. */
  let { arcs, busy = false, label, onhover, onpick }: { arcs: Arc[]; busy?: boolean; label: string; onhover?: (label: string | null) => void; onpick?: (task: string) => void } = $props();
  const verdicts = $derived(arcs.map((a) => a.verdict));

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
      {#each arcs as arc, i}
        <!-- Mouse shortcut only: the week grid's rows do the same with the keyboard. -->
        <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
        <circle
          cx="18" cy="18" r="15.9155" fill="none" class={`${stroke[arc.verdict]} arc hover:opacity-70`} stroke-width="3.4" stroke-linecap="butt"
          style="pointer-events: stroke; cursor: pointer"
          stroke-dasharray={`${size - gap} ${100 - size + gap}`} stroke-dashoffset={-(i * size)}
          onclick={() => onpick?.(arc.task)} onmouseenter={() => onhover?.(arc.label)} onmouseleave={() => onhover?.(null)}
        />
      {/each}
    {/if}
  </svg>
  <span class="absolute inset-0 flex items-center justify-center text-[11px] font-semibold tabular-nums" aria-hidden="true">
    {busy ? '↻' : verdicts.length ? `${healthy}/${verdicts.length}` : '–'}
  </span>
</div>
