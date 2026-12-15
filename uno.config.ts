import extractorSvelte from '@unocss/extractor-svelte';
import { defineConfig, presetWind4, transformerDirectives, transformerVariantGroup } from 'unocss';

export default defineConfig({
  presets: [presetWind4({ preflights: { reset: true } })],
  extractors: [extractorSvelte()],
  transformers: [transformerDirectives(), transformerVariantGroup()],
  theme: {
    colors: {
      panel: 'var(--panel)', raised: 'var(--raised)', hover: 'var(--hover)', line: 'var(--line)', ink: 'var(--ink)',
      muted: 'var(--muted)', accent: 'var(--accent)', danger: 'var(--danger)', ok: 'var(--ok)', warn: 'var(--warn)',
    },
  },
  shortcuts: {
    chip: 'whitespace-nowrap shrink-0 rounded-full border-0 bg-hover px-3 py-1 text-xs font-medium text-ink cursor-pointer hover:bg-line disabled:opacity-40 disabled:cursor-default',
    run: 'whitespace-nowrap shrink-0 rounded-full border-0 bg-accent px-3.5 py-1 text-xs font-semibold text-white cursor-pointer hover:brightness-110 disabled:opacity-40 disabled:cursor-default',
    field: 'min-w-0 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs text-ink',
    heading: 'm-0 mt-3 mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted',
    row: 'flex items-center gap-2 rounded-lg bg-panel px-2.5 py-1.5 text-xs',
    quiet: 'shrink-0 h-5 w-5 rounded-full border-0 bg-transparent p-0 text-sm leading-none text-muted cursor-pointer hover:bg-hover hover:text-danger disabled:opacity-40',
  },
});
