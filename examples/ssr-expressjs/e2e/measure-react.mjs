import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { build } from 'esbuild';

const root = resolve(import.meta.dirname, '../../..');
const packages = resolve(root, 'packages');
const variants = { current: packages };
if (process.argv[2]) variants.baseline = resolve(process.argv[2]);
const browser = await chromium.launch();

async function openPage(modules, dir) {
  const bundle = await build({
    entryPoints: [resolve(import.meta.dirname, 'react-list.tsx')],
    bundle: true,
    minify: true,
    write: false,
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    alias: {
      react: resolve(modules, 'react'),
      'react-dom': resolve(modules, 'react-dom'),
      'mobx-react-lite': resolve(modules, 'mobx-react-lite'),
      mobx: resolve(modules, 'mobx'),
      yummies: resolve(packages, 'core/node_modules/yummies'),
      'mobx-view-model': resolve(dir, 'core/dist/index.js'),
      'mobx-view-model-react': resolve(dir, 'react/dist/index.js'),
    },
  });
  const page = await browser.newPage();
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  return page;
}

try {
  console.log('Chromium', browser.version());
  for (const major of [18, 19]) {
    const modules = resolve(root, 'tests/react-regressions/react' + major, 'node_modules');
    const pages = {};
    for (const [name, dir] of Object.entries(variants)) {
      pages[name] = await openPage(modules, dir);
    }
    console.log('React', await pages.current.evaluate(() => window.reactVersion));
    const rows = [];
    for (const scenario of ['mount', 'all', 'lookup', 'one', 'memo']) {
      const samples = Object.fromEntries(Object.keys(pages).map(name => [name, []]));
      for (let round = 0; round < 20; round++) {
        const order = Object.keys(pages);
        if (round % 2) order.reverse();
        for (const name of order) {
          const result = await pages[name].evaluate(key => window.measure(key), scenario);
          if (round >= 5) samples[name].push(result);
        }
      }
      for (const [variant, results] of Object.entries(samples)) {
        const row = { scenario, variant };
        for (const key of Object.keys(results[0])) {
          const values = results.map(result => result[key]).sort((a, b) => a - b);
          row[key] = Number(values[Math.floor(values.length / 2)].toFixed(3));
        }
        rows.push(row);
      }
    }
    console.table(rows);
    for (const page of Object.values(pages)) await page.close();
  }
} finally {
  await browser.close();
}
