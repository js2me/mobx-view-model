import { expect, type Page } from '@playwright/test';
import { test, url } from './browser';
import { openPanel, panelControls } from './devtools';

test.use({ autoDevTools: false });

async function openSidePanel(app: Page) {
  const context = app.context();
  const cdp = await context.browser()!.newBrowserCDPSession();
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent('serviceworker'));
  const id = new URL(worker.url()).host;

  // Trigger Chrome's toolbar action, including its temporary activeTab grant.
  // Opening panel.html as a regular page would bypass the side panel lifecycle.
  const clickIcon = async (page: Page) => {
    const { targetInfos } = await cdp.send('Target.getTargets', {
      filter: [{ type: 'tab' }],
    });
    const tab = targetInfos.find((target) => target.url === page.url());
    if (!tab) throw new Error('Missing Chrome tab');
    await cdp.send('Extensions.triggerAction', { id, targetId: tab.targetId });
    return tab.targetId;
  };

  const targetId = await clickIcon(app);
  const side = await panelControls(cdp, '/panel.html');
  return { ...side, cdp, targetId, clickIcon, worker };
}

test('the toolbar icon opens a working inspector without DevTools', async ({
  context,
}) => {
  const app = context.pages()[0];
  await app.goto(url);
  const side = await openSidePanel(app);
  await expect.poll(() => side.value('count')).toBe('2');
  const { targetInfos } = await side.cdp.send('Target.getTargets');
  expect(
    targetInfos.some((target) => target.url.startsWith('devtools://')),
  ).toBe(false);
  expect(
    await side.panel('document.querySelector("aside select").options.length'),
  ).toBe(2);
  expect(await side.panel('document.body.scrollWidth <= innerWidth')).toBe(
    true,
  );
  await side.click('[aria-label="Settings"]');
  expect(await side.text('.settings-menu')).toContain('System');
  await side.click('[aria-label="Settings"]');

  await side.action('count', 'Watch property changes');
  await expect
    .poll(() => side.exists('[data-label="watch history (1)"]'))
    .toBe(true);
  await app.locator('#increment').click();
  await expect.poll(() => side.value('count')).toBe('3');
  await side.submit('count', '7');
  await side.action('enabled', 'Toggle');
  await side.submit('increment', '4', true);
  await expect(app.locator('output')).toHaveText('[11,22,false,"USD",80]');
  await expect
    .poll(() => side.exists('[data-label="watch history (4)"]'))
    .toBe(true);
  await side.action('CounterVM', 'Force update bound view');
  await expect.poll(() => side.text('.notice')).toContain('force-updated');
  await side.chooseStore(1);
  await expect.poll(() => side.value('count')).toBe('80');
  await side.submit('count', '81');
  await expect(app.locator('output')).toHaveText('[11,22,false,"USD",81]');
  await expect(app.locator('#view-model-devtools')).toHaveCount(0);
});

test('follows tab grants and navigation, releases inactive stores and handles restricted pages', async ({
  context,
}) => {
  const app = context.pages()[0];
  await app.goto(url);
  const side = await openSidePanel(app);
  await expect.poll(() => side.value('count')).toBe('2');
  await side.click('[data-label="preferences"] .row-content');
  await expect.poll(() => side.value('currency')).toBe('"USD"');
  await expect(app.locator('body')).toHaveAttribute('data-observing', 'true');

  const next = await context.newPage();
  await next.goto(`${url}plugin.html`);
  await expect
    .poll(() => side.text('.empty'))
    .toContain('Click the MobX View Models');
  expect(await side.exists('[data-kind="vm"]')).toBe(false);
  await expect(app.locator('body')).toHaveAttribute('data-observing', 'false');
  await side.clickIcon(next);
  await expect.poll(() => side.value('price')).toBe('20');
  await side.submit('price', '17');
  await expect(next.locator('output')).toHaveText('51');
  expect(
    await next.evaluate(() => Symbol.for('@view-model@') in globalThis),
  ).toBe(false);
  await expect(app.locator('output')).toHaveText('[2,4,true,"USD",80]');

  await app.bringToFront();
  await expect.poll(() => side.value('currency')).toBe('"USD"');
  await side.submit('currency', '"EUR"');
  await expect(app.locator('output')).toHaveText('[2,4,true,"EUR",80]');
  await app.goto(`${url}empty.html`);
  await expect
    .poll(() => side.text('.empty'))
    .toContain('No ViewModel stores detected');
  expect(
    await app.evaluate(() => Symbol.for('@view-model@') in globalThis),
  ).toBe(false);
  await app.goto(url);
  await expect.poll(() => side.value('count')).toBe('2');
  expect(await side.exists('[data-label="currency"]')).toBe(false);
  await app.goto('chrome://version/');
  await expect
    .poll(() => side.text('.empty'))
    .toContain('Chrome blocks extensions');
  await app.goto(url);
  await expect
    .poll(() => side.text('.empty'))
    .toContain('Click the MobX View Models');
  await side.clickIcon(app);
  await expect.poll(() => side.value('count')).toBe('2');
  await next.bringToFront();
  await expect.poll(() => side.value('price')).toBe('17');
});

test('preserves drafts and watches on SPA navigation and clears them on reload', async ({
  context,
}) => {
  const app = context.pages()[0];
  await app.goto(url);
  const side = await openSidePanel(app);
  await side.action('count', 'Watch property changes');
  await expect
    .poll(() => side.exists('[data-label="watch history (1)"]'))
    .toBe(true);
  await app.locator('#increment').click();
  await expect.poll(() => side.value('count')).toBe('3');
  await side.action('count', 'Edit');
  await expect.poll(() => side.exists('.editor')).toBe(true);
  await side.panel('document.querySelector(".editor").value = "42"');
  await app.evaluate(() => history.pushState({}, '', '?cart'));
  await app.locator('#increment').click();
  await expect.poll(() => side.value('tripled')).toBe('12');
  expect(await side.panel('document.querySelector(".editor")?.value')).toBe(
    '42',
  );
  expect(await side.exists('[data-label="watch history (3)"]')).toBe(true);

  await app.reload();
  await expect.poll(() => side.value('count')).toBe('2');
  expect(await side.exists('.editor, [data-kind="historyHeader"]')).toBe(false);
  await expect(app.locator('output')).toHaveText('[2,4,true,"USD",80]');
});

test('the side panel and DevTools share live data with independent controls and lifetimes', async ({
  context,
}) => {
  const app = context.pages()[0];
  await app.goto(url);
  const side = await openSidePanel(app);
  await side.action('count', 'Watch property changes');
  await expect
    .poll(() => side.exists('[data-label="watch history (1)"]'))
    .toBe(true);
  await side.cdp.send('Target.openDevTools', { targetId: side.targetId });
  const tab = await openPanel(await context.newCDPSession(app));
  await expect.poll(() => tab.value('count')).toBe('2');
  expect(await tab.exists('[data-kind="historyHeader"]')).toBe(false);
  await tab.submit('count', '13');
  await expect.poll(() => side.value('count')).toBe('13');
  await expect
    .poll(() => side.exists('[data-label="watch history (2)"]'))
    .toBe(true);
  await side.submit('count', '15');
  await expect.poll(() => tab.value('count')).toBe('15');
  await tab.chooseStore(1);
  await expect.poll(() => tab.value('count')).toBe('80');
  await app.locator('#increment').click();
  await expect.poll(() => side.value('count')).toBe('16');
  await tab.select(false);
  await expect(app.locator('body')).toHaveAttribute('data-observing', 'true');
  await side.submit('count', '21');
  await expect(app.locator('output')).toHaveText('[21,42,true,"USD",80]');
  await side.worker.evaluate(async () => {
    const [active] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    await chrome.sidePanel.close({ windowId: active.windowId });
  });
  await expect(app.locator('body')).toHaveAttribute('data-observing', 'false');
  await tab.select(true);
  await expect.poll(() => tab.value('count')).toBe('80');
  await tab.chooseStore(0);
  await expect.poll(() => tab.value('count')).toBe('21');
});
