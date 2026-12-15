import { svelte } from '@sveltejs/vite-plugin-svelte';
import UnoCSS from 'unocss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [UnoCSS(), svelte()],
  clearScreen: false,
  // Not Jotlet's 1430 or Lantern's 1420, so all can run in development at once.
  server: { port: 1431, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  envPrefix: ['VITE_', 'TAURI_'],
  build: { target: 'es2022', minify: !process.env.TAURI_DEBUG, sourcemap: !!process.env.TAURI_DEBUG },
});
