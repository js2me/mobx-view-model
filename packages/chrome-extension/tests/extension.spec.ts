import { resolve } from 'node:path';
import { test as base, expect } from '@playwright/test';
import { openPanel } from './devtools';

const url = 'http://127.0.0.1:4193/';
const extension = resolve(process.env.EXTENSION_DIR ?? 'dist');

const test = base.extend({
  context: async ({ playwright }, use) => {
    const context = await playwright.chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      viewport: null,
      args: [
        `--disable-extensions-except=${extension}`,
        `--load-extension=${extension}`,
        '--auto-open-devtools-for-tabs',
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

test('inspects and edits live models from the Chrome DevTools tab', async ({
  context,
}) => {
  const app = context.pages()[0];
  await app.goto(url);
  const output = app.locator('output');
  await expect(output).toHaveText('[2,4,true,"USD",80]');
  const cdp = await context.newCDPSession(app);
  const {
    panel,
    select,
    exists,
    click,
    text,
    value,
    action,
    submit,
    chooseStore,
  } = await openPanel(cdp);
  await expect.poll(() => value('count')).toBe('2');
  expect(await panel('document.querySelectorAll(".store").length')).toBe(2);
  await expect(app.locator('#view-model-devtools')).toHaveCount(0);
  await click('[data-label="CounterVM"] [title^="Save into"]');
  await expect
    .poll(() => app.evaluate(() => Reflect.get(globalThis, '$temp1')?.count))
    .toBe(2);

  await action('count', 'Watch property changes');
  await expect
    .poll(() => exists('[data-label="watch history (1)"]'))
    .toBe(true);
  await app.locator('#increment').click();
  await expect.poll(() => value('count')).toBe('3');
  await action('count', 'Copy');
  await expect.poll(() => text('.notice')).toContain('Copied to clipboard');
  await submit('count', '9');
  await expect(output).toHaveText('[9,18,true,"USD",80]');
  await action('enabled', 'Toggle');
  await submit('increment', '6', true);
  await expect(output).toHaveText('[15,30,false,"USD",80]');
  await expect
    .poll(() => exists('[data-label="watch history (4)"]'))
    .toBe(true);
  await click('[data-label="preferences"] .row-content');
  await submit('currency', '"EUR"');
  await expect(output).toHaveText('[15,30,false,"EUR",80]');
  await submit('doubled', '100');
  await expect(output).toHaveText('[15,100,false,"EUR",80]');
  await action('CounterVM', 'Force update bound view');
  await expect.poll(() => text('.notice')).toContain('force-updated');

  await chooseStore(1);
  await expect.poll(() => value('count')).toBe('80');
  expect(await exists('[data-kind="historyHeader"]')).toBe(false);
  await submit('count', '81');
  await expect(output).toHaveText('[15,100,false,"EUR",81]');
  await chooseStore(0);
  await expect.poll(() => value('count')).toBe('15');
  await app.locator('#remove').click();
  await expect.poll(() => exists('[data-label="DetailsVM"]')).toBe(false);
  await app.locator('#attach').click();
  await expect.poll(() => exists('[data-label="DetailsVM"]')).toBe(true);

  await expect(app.locator('body')).toHaveAttribute('data-observing', 'true');
  await select(false);
  await expect(app.locator('body')).toHaveAttribute('data-observing', 'false');
  await select(true);
  await expect(app.locator('body')).toHaveAttribute('data-observing', 'true');
  await expect.poll(() => value('currency')).toBe('"EUR"');
  await app.locator('#increment').click();
  await expect.poll(() => value('count')).toBe('16');
  await expect
    .poll(() => exists('[data-label="watch history (2)"]'))
    .toBe(true);
  await app.goto(`${url}empty.html`);
  await expect
    .poll(() => text('.empty'))
    .toContain('No ViewModel stores detected');
  expect(
    await app.evaluate(() => Symbol.for('@view-model@') in globalThis),
  ).toBe(false);
  await app.goto(url);
  await expect.poll(() => value('count')).toBe('2');
  expect(await exists('[data-kind="historyHeader"]')).toBe(false);
});

test('attaches late and renders only the visible slice of a large store', async ({
  context,
}) => {
  const app = context.pages()[0];
  await app.goto(`${url}empty.html`);
  const { panel, text, exists, click, value, submit } = await openPanel(
    await context.newCDPSession(app),
  );
  await expect
    .poll(() => text('.empty'))
    .toContain('No ViewModel stores detected');
  await app.evaluate(() => {
    const viewModels = new Map();
    for (let index = 0; index < 3000; index++) {
      const id = `item-${index}`;
      viewModels.set(id, { id, price: index });
    }
    Reflect.set(globalThis, '__MOBX_VM_PLUGIN_STORES__', [{ viewModels }]);
  });
  await expect.poll(() => text('.store .count')).toBe('3000');
  expect(await panel('document.querySelectorAll(".row").length')).toBeLessThan(
    80,
  );
  expect(await exists('[title="Object item-2999"]')).toBe(false);
  const bottom = () =>
    panel('document.querySelector(".viewport").scrollTop = 1e7');
  await bottom();
  await click('[title="Object item-2999"]');
  await expect
    .poll(() => exists('[title="Object item-2999"][aria-expanded="true"]'))
    .toBe(true);
  await bottom();
  await expect.poll(() => value('price')).toBe('2999');
  await submit('price', '4000');
  expect(
    await app.evaluate(
      () =>
        Reflect.get(globalThis, '__MOBX_VM_PLUGIN_STORES__')[0].viewModels.get(
          'item-2999',
        ).price,
    ),
  ).toBe(4000);
});

test('shows store fields, search suggestions, view settings and registered Extras', async ({
  context,
}) => {
  const app = context.pages()[0];
  await app.goto(url);
  const { panel, exists, click, value, submit, text } = await openPanel(
    await context.newCDPSession(app),
  );
  await click('[data-label="Store data"] .row-content');
  await submit('region', '"CA"');
  await expect.poll(() => value('region')).toBe('"CA"');
  await click('[data-label="Store data"] .row-content');
  await click('[title="List view"]');
  await click('[aria-label="Collapse all"]');
  await expect.poll(() => exists('[data-label="count"]')).toBe(false);
  expect(await exists('[data-label="DetailsVM"]')).toBe(true);
  await click('[title="Tree view"]');
  await click('[aria-label="Expand all"]');
  await expect.poll(() => value('count')).toBe('2');

  await panel(`(() => {
    const input = document.querySelector('.search input');
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'preferences.cu');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await expect.poll(() => text('#suggestion-0')).toContain('currency');
  expect(await text('.completion')).toBe('preferences.currency');
  await panel(
    `document.querySelector('.search input').dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true}))`,
  );
  await expect
    .poll(() => panel('document.querySelector(".search input").value'))
    .toBe('preferences.currency');
  await expect.poll(() => value('currency')).toBe('"USD"');
  await click('[aria-label="Clear search"]');
  await app.locator('#extras').click();
  await expect.poll(() => text('.store')).toContain('Cart');
  expect(await panel('document.querySelectorAll(".store").length')).toBe(2);
  await submit('note', '"edited"');
  await expect(app.locator('#note')).toHaveText('edited');
  await app.locator('#disconnect').click();
  await expect.poll(() => exists('[data-label="Extras"]')).toBe(false);
  await expect.poll(() => value('count')).toBe('2');
  await expect(app.locator('#view-model-devtools')).toHaveCount(0);
});

test('inspects a Vite registry with MobX 7 and a strict script policy', async ({
  context,
}) => {
  const app = context.pages()[0];
  await app.goto(`${url}plugin.html`);
  const output = app.locator('output');
  await expect(output).toHaveText('60');
  const { panel, value, submit } = await openPanel(
    await context.newCDPSession(app),
  );
  await expect.poll(() => value('price')).toBe('20');
  expect(await panel('document.querySelectorAll(".store").length')).toBe(1);
  await submit('price', '15');
  await expect(output).toHaveText('45');
  await submit('adjust', '5', true);
  await expect(output).toHaveText('60');
  await expect.poll(() => value('total')).toBe('60');
  expect(
    await app.evaluate(() => Symbol.for('@view-model@') in globalThis),
  ).toBe(false);
  expect(
    await app.evaluate(() => Reflect.get(globalThis, '__mobxGlobals').version),
  ).toBe(7);
});

test('refreshes expanded arrays, Maps and Sets and shares a store with the popup', async ({
  context,
}) => {
  const app = context.pages()[0];
  await app.goto(url);
  const { panel, exists, click, value, action, submit } = await openPanel(
    await context.newCDPSession(app),
  );
  await action('count', 'Watch property changes');
  await expect
    .poll(() => exists('[data-label="watch history (1)"]'))
    .toBe(true);
  const expand = async (label: string, expanded = true) => {
    const selector = `[data-label="${label}"] .row-content`;
    await click(selector);
    await expect
      .poll(() => exists(`${selector}[aria-expanded="${expanded}"]`), {
        message: label,
      })
      .toBe(true);
  };
  await expand('tags');
  await expand('totals');
  await expand('flags');
  await app.locator('#collections').click();
  await expect.poll(() => value('2')).toBe('"three"');
  await expect.poll(() => value('"May" ⇒')).toBe('53');
  await expect
    .poll(() =>
      panel(
        `Array.from(document.querySelectorAll('[data-label="0"] .value'), el => el.innerText)`,
      ),
    )
    .toContain('"viewer"');
  await submit('"May" ⇒', '54');
  await expect.poll(() => value('"May" ⇒')).toBe('54');
  await expand('totals', false);
  await expand('tags', false);
  await expand('flags', false);
  await app.locator('#increment').click();
  await expect
    .poll(() => exists('[data-label="watch history (2)"]'))
    .toBe(true);
  await app.locator('#popup').click();
  await expect.poll(() => value('origin')).toBe('"popup"');
  expect(await panel('document.querySelectorAll(".store").length')).toBe(2);
  await app.locator('#destroy').click();
  await expect.poll(() => exists('[data-label="Extras"]')).toBe(false);
  expect(await exists('[data-label="watch history (2)"]')).toBe(true);
});
