import { copyFile } from 'node:fs/promises';
import { build } from 'vite';

await build({
  base: './',
  build: {
    target: 'es2022',
    modulePreload: false,
    rollupOptions: { input: ['devtools.html', 'panel.html'] },
  },
});
await copyFile('../../assets/logo.png', 'dist/icon.png');

// The inspector executes in the inspected page, never in the extension world.
// Keep it self-contained so the page needs no script tag or network access.
await build({
  publicDir: false,
  build: {
    target: 'es2022',
    emptyOutDir: false,
    lib: {
      entry: 'src/page.ts',
      formats: ['iife'],
      name: 'ViewModels',
      fileName: () => 'page.js',
    },
  },
});
