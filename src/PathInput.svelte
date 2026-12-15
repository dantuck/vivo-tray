<script lang="ts">
  import { onMount } from 'svelte';
  import { chooseFolder, suggestFolders } from './lib/vivo';

  let {
    value = $bindable(''),
    label,
    id,
    placeholder = '~/Documents',
    browse = false,
    autofocus = false,
    onsubmit,
  }: { value?: string; label: string; id?: string; placeholder?: string; browse?: boolean; autofocus?: boolean; onsubmit?: () => void } = $props();

  let input = $state<HTMLInputElement | null>(null);
  onMount(() => { if (autofocus) input?.focus(); });

  let suggestions = $state<string[]>([]);
  let active = $state(-1);
  let focused = $state(false);
  let problem = $state<string | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Answers can arrive out of order; only the newest one counts.
  let asked = 0;

  const listId = `paths-${Math.random().toString(36).slice(2, 8)}`;
  // A field that was emptied (after Add, say) has nothing to complete.
  $effect(() => {
    if (!value.trim()) suggestions = [];
  });

  const shown = $derived(focused && suggestions.length > 0);

  function lookUp() {
    clearTimeout(timer);
    const mine = ++asked;
    timer = setTimeout(async () => {
      const typed = value;
      if (!typed.trim()) { suggestions = []; return; }
      try {
        const found = await suggestFolders(typed);
        if (mine !== asked) return;
        // Offering exactly what is already typed is no help.
        suggestions = Array.isArray(found) ? found.filter((s) => s !== typed) : [];
        active = -1;
      } catch {
        if (mine === asked) suggestions = [];
      }
    }, 120);
  }

  function accept(path: string) {
    value = path;
    active = -1;
    // A folder ends in "/", so what is inside it is offered next.
    lookUp();
  }

  function onkeydown(e: KeyboardEvent) {
    if (shown) {
      if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % suggestions.length; return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); active = (active <= 0 ? suggestions.length : active) - 1; return; }
      if (e.key === 'Tab' || (e.key === 'Enter' && active >= 0)) {
        e.preventDefault();
        accept(suggestions[active >= 0 ? active : 0] ?? value);
        return;
      }
      if (e.key === 'Escape') {
        // Closes the list, not the panel.
        e.stopPropagation();
        suggestions = [];
        return;
      }
    }
    if (e.key === 'Enter') onsubmit?.();
  }

  async function choose() {
    problem = null;
    try {
      const path = await chooseFolder();
      if (path) { value = path; suggestions = []; }
    } catch (e) {
      problem = String(e);
    }
  }
</script>

<div class="relative min-w-0 flex-1">
  <div class="flex gap-1.5">
    <input
      bind:this={input}
      {id}
      class="field min-w-0 flex-1"
      role="combobox"
      aria-label={label}
      aria-expanded={shown}
      aria-controls={listId}
      aria-autocomplete="list"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      {placeholder}
      bind:value
      oninput={lookUp}
      onfocus={() => { focused = true; lookUp(); }}
      onblur={() => { focused = false; }}
      {onkeydown}
    />
    {#if browse}<button class="chip" type="button" onclick={choose}>Choose…</button>{/if}
  </div>
  {#if shown}
    <ul id={listId} class="float absolute inset-x-0 top-full z-20 m-0 mt-1 max-h-36 list-none overflow-y-auto rounded-lg p-1" role="listbox" aria-label="Folders">
      {#each suggestions as path, i (path)}
        <!-- mousedown, not click: the input would lose focus first and close the list. -->
        <li
          role="option"
          aria-selected={i === active}
          class={`cursor-pointer truncate rounded-md px-2 py-1 font-mono text-[11px] ${i === active ? 'bg-accent text-white' : 'hover:bg-hover'}`}
          onmousedown={(e) => { e.preventDefault(); accept(path); }}
        >{path}</li>
      {/each}
    </ul>
  {/if}
  {#if problem}<p class="m-0 mt-1 text-[11px] text-danger" role="alert">{problem}</p>{/if}
</div>
