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
    chip: 'rounded-md border border-line bg-transparent px-2.5 py-1 text-xs text-ink cursor-pointer hover:bg-hover disabled:opacity-40 disabled:cursor-default',
    run: 'shrink-0 rounded-md border-0 bg-accent px-3 py-1 text-xs font-semibold text-white cursor-pointer disabled:opacity-40 disabled:cursor-default',
  },
});
