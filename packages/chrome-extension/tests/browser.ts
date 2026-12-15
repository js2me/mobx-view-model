import { resolve } from 'node:path';
import { test as base, expect } from '@playwright/test';

export const url = 'http://127.0.0.1:4193/';
const extension = resolve(process.env.EXTENSION_DIR ?? 'dist');

export const test = base.extend<{ autoDevTools: boolean }>({
  autoDevTools: [true, { option: true }],
  context: async ({ playwright, autoDevTools }, use) => {
    const context = await playwright.chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      viewport: null,
      args: [
        `--disable-extensions-except=${extension}`,
        `--load-extension=${extension}`,
        ...(autoDevTools ? ['--auto-open-devtools-for-tabs'] : []),
        '--window-size=1600,1100',
      ],
    });
    const errors: string[] = [];
    context.on('weberror', (error) => errors.push(error.error().message));
    try {
      await use(context);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  },
});
