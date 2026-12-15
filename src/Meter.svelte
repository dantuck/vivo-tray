<script lang="ts">
  import type { Freshness } from './lib/insight';

  /** How far a copy is through the age vivo allows; indeterminate while a backup runs. */
  let { fresh, running = false, title = '' }: { fresh: Freshness | null; running?: boolean; title?: string } = $props();
  const fill = { ok: 'bg-ok', note: 'bg-warn', problem: 'bg-danger' } as const;
</script>

<div class="h-1 overflow-hidden rounded-full bg-hover" {title}>
  {#if running}
    <div class="h-full w-1/3 rounded-full bg-accent shimmer"></div>
  {:else if fresh}
    <div class={`h-full rounded-full ${fill[fresh.verdict]} grow`} style={`width: ${Math.max(4, Math.round(fresh.fraction * 100))}%`}></div>
  {/if}
</div>
