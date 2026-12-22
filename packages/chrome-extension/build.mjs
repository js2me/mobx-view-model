import { copyFile, writeFile } from 'node:fs/promises';
import { build } from 'vite';
import devtoolsPackage from '../devtools/package.json' with { type: 'json' };
import manifest from './manifest.template.json' with { type: 'json' };
import { bridgeKey } from './src/bridge.ts';

await build({
  base: './',
  build: {
    target: 'es2022',
    modulePreload: false,
    rollupOptions: {
      input: ['devtools.html', 'panel.html', 'src/background.ts'],
      output: {
        entryFileNames: ({ name }) =>
          name === 'background' ? 'background.js' : 'assets/[name]-[hash].js',
      },
    },
  },
});
await copyFile('../../assets/logo.png', 'dist/icon.png');
await writeFile(
  'dist/manifest.json',
  `${JSON.stringify({ ...manifest, version: devtoolsPackage.version }, null, 2)}\n`,
);

// The inspector executes in the inspected page, never in the extension world.
// Keep it self-contained so the page needs no script tag or network access.
await build({
  publicDir: false,
  // Library mode leaves MobX's environment checks for its consumer. The
  // injected script runs directly in Chrome, where there is no Node process.
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    target: 'es2022',
    emptyOutDir: false,
    // Both clients can discover the same document at once. Run even the
    // bundled imports just once and leave a legacy app's core marker alone.
    rollupOptions: {
      output: {
        banner: `(() => {
          if (globalThis[Symbol.for(${JSON.stringify(bridgeKey)})]) return;
          const marker = Symbol.for('@view-model@');
          const existed = Object.hasOwn(globalThis, marker);
          try {`,
        footer: `} finally {
          if (!existed) Reflect.deleteProperty(globalThis, marker);
        }
        })();`,
      },
    },
    lib: {
      entry: 'src/page.ts',
      formats: ['iife'],
      name: 'ViewModels',
      fileName: () => 'page.js',
    },
  },
});
