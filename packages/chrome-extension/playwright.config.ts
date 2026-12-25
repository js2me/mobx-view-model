import { defineConfig } from '@playwright/test';

const vite = 'node ../../node_modules/vite/bin/vite.js';

export default defineConfig({
  testDir: './tests',
  reporter: 'list',
  timeout: 45000,
  webServer: {
    command: `${vite} build tests/fixture/loading --base ./ && ${vite} tests/fixture --host 127.0.0.1 --port 4193 --strictPort`,
    url: 'http://127.0.0.1:4193',
    reuseExistingServer: !process.env.CI,
  },
});
