<script lang="ts">
  import { parseNotes, type Span } from './lib/notes';
  let { notes }: { notes: string } = $props();
  const blocks = $derived(parseNotes(notes));
</script>

{#snippet inline(parts: Span[])}
  {#each parts as part}
    {#if part.code}<code class="rounded bg-hover px-1 font-mono text-[11px] text-ink">{part.text}</code>
    {:else if part.bold}<strong class="font-semibold text-ink">{part.text}</strong>
    {:else}{part.text}{/if}
  {/each}
{/snippet}

<div class="mt-1.5 break-words text-muted" data-testid="notes">
  {#each blocks as block}
    {#if block.kind === 'heading'}
      <p class="m-0 mt-2 text-[11px] font-semibold uppercase tracking-wide first:mt-0">{@render inline(block.spans)}</p>
    {:else if block.kind === 'list'}
      <ul class="m-0 mt-0.5 list-disc space-y-0.5 pl-4">
        {#each block.items as item}<li>{@render inline(item)}</li>{/each}
      </ul>
    {:else}
      <p class="m-0 mt-1">{@render inline(block.spans)}</p>
    {/if}
  {/each}
</div>
