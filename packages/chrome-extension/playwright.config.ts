import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  reporter: 'list',
  timeout: 45000,
  webServer: {
    command:
      'node ../../node_modules/vite/bin/vite.js tests/fixture --host 127.0.0.1 --port 4193 --strictPort',
    url: 'http://127.0.0.1:4193',
    reuseExistingServer: !process.env.CI,
  },
});
