import { type BrowserContext, expect, type Page } from '@playwright/test';
import { test, url } from './browser';
import { attach, openPanel, panelControls } from './devtools';

test.use({ autoDevTools: false });

async function openSidePanel(app: Page, from: 'toolbar' | 'menu' = 'toolbar') {
  const context = app.context();
  const cdp = await context.browser()!.newBrowserCDPSession();
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent('serviceworker'));
  const id = new URL(worker.url()).host;

  const { targetInfos } = await cdp.send('Target.getTargets', {
    filter: [{ type: 'tab' }],
  });
  const tab = targetInfos.find((target) => target.url === app.url());
  if (!tab) throw new Error('Missing Chrome tab');
  const { targetId } = tab;

  // Exercise Chrome's real panel lifecycle. The side panel menu opens it
  // without triggering the toolbar action or granting activeTab.
  if (from === 'toolbar') {
    await cdp.send('Extensions.triggerAction', { id, targetId });
  } else {
    const run = await attach(cdp, (url) => url.endsWith('/devtools.html'));
    const windowId = await worker.evaluate(
      async () => (await chrome.windows.getCurrent()).id,
    );
    await run(`chrome.sidePanel.open({ windowId: ${windowId} })`);
  }

  const side = await panelControls(cdp, '/panel.html');
  const close = () =>
    worker.evaluate(async () => {
      const [active] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      await chrome.sidePanel.close({ windowId: active.windowId });
    });
  return { ...side, cdp, targetId, worker, close };
}

test.describe('opening the side panel while DevTools is open', () => {
  test.use({ autoDevTools: true });

  test('connects to the active site without a toolbar click', async ({
    context,
  }) => {
    const app = context.pages()[0];
    await app.goto(url);
    await expect(app.locator('output')).toHaveText('[2,4,true,"USD",80]');
    const side = await openSidePanel(app, 'menu');
    await expect.poll(() => side.value('count')).toBe('2');
    await side.submit('count', '12');
    await expect(app.locator('output')).toHaveText('[12,24,true,"USD",80]');

    // Crossing origins revokes any temporary grant the previous site had.
    const secure = 'https://example.test/app';
    await app.route(secure, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<script>
        const model = { id: 'cart', amount: 42 };
        window.__MOBX_VM_PLUGIN_STORES__ = [{ viewModels: new Map([[model.id, model]]) }];
      </script>`,
      }),
    );
    await app.goto(secure);
    await expect.poll(() => side.value('amount')).toBe('42');
    expect(await side.exists('[data-label="count"]')).toBe(false);
    await side.submit('amount', '72');
    expect(
      await app.evaluate(
        () =>
          Reflect.get(
            globalThis,
            '__MOBX_VM_PLUGIN_STORES__',
          )[0].viewModels.get('cart').amount,
      ),
    ).toBe(72);
  });

  test('includes stores already discovered by DevTools on an older core', async ({
    context,
  }) => {
    const app = context.pages()[0];
    await app.goto(url);
    await app.evaluate(() => {
      // Older cores only expose storeCreate and its latest announcement.
      const { hooks } = Reflect.get(globalThis, Symbol.for('@view-model@'));
      delete hooks.getStores;
    });
    const tab = await openPanel(await context.newCDPSession(app));
    await expect.poll(() => tab.value('count')).toBe('80');
    await app.evaluate(() => {
      const { storeCreate } = Reflect.get(
        globalThis,
        Symbol.for('@view-model@'),
      ).hooks;
      const Store = storeCreate.lastPub[0].constructor;
      const cart = new Store();
      cart.viewModels.set('item', { id: 'item', quantity: 36 });
      Reflect.set(globalThis, 'appStores', [cart, new Store()]);
    });
    await expect.poll(() => tab.text('aside header .count')).toBe('3');

    const side = await openSidePanel(app, 'menu');
    await expect.poll(() => side.text('aside header .count')).toBe('3');
    await side.chooseStore(1);
    await expect.poll(() => side.value('quantity')).toBe('36');
    expect(await tab.value('count')).toBe('80');
    await tab.select(false);
    await side.submit('quantity', '42');
    await expect.poll(() => side.value('quantity')).toBe('42');
    await tab.select(true);
    await expect.poll(() => tab.text('aside header .count')).toBe('3');
    await tab.chooseStore(1);
    await expect.poll(() => tab.value('quantity')).toBe('42');
  });
});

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

test('automatically follows tabs and navigation, releases inactive stores and handles restricted pages', async ({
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
  await expect.poll(() => side.value('price')).toBe('20');
  expect(await side.exists('[data-label="count"]')).toBe(false);
  await expect(app.locator('body')).toHaveAttribute('data-observing', 'false');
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

test('explains restricted site access and resumes when access is restored', async ({
  context,
}) => {
  const first = context.pages()[0];
  await first.goto(url);
  const side = await openSidePanel(first);
  await expect.poll(() => side.value('count')).toBe('2');
  const next = await context.newPage();
  await next.goto(`${url}plugin.html`);
  await expect.poll(() => side.value('price')).toBe('20');

  const settings = await context.newPage();
  const id = new URL(side.worker.url()).host;
  await settings.goto(`chrome://extensions/?id=${id}`);
  const siteAccess = settings.getByRole('combobox');
  await siteAccess.selectOption('ON_CLICK');
  await next.bringToFront();
  await expect.poll(() => side.text('.empty')).toMatch(/site access/i);
  expect(await side.exists('[data-kind="vm"]')).toBe(false);
  await side.click('[aria-label="Refresh"]');
  await expect.poll(() => side.text('.empty')).toMatch(/site access/i);
  await settings.bringToFront();
  await siteAccess.selectOption('ON_ALL_SITES');
  await next.bringToFront();
  await expect.poll(() => side.value('price')).toBe('20');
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
  await side.close();
  await expect(app.locator('body')).toHaveAttribute('data-observing', 'false');
  await tab.select(true);
  await expect.poll(() => tab.value('count')).toBe('80');
  await tab.chooseStore(0);
  await expect.poll(() => tab.value('count')).toBe('21');
});

test('releases subscriptions even if the side panel misses its unload events', async ({
  context,
}) => {
  const app = context.pages()[0];
  await app.goto(url);
  const side = await openSidePanel(app);
  await expect(app.locator('body')).toHaveAttribute('data-observing', 'true');
  await side.click('[data-label="preferences"] .row-content');
  await expect.poll(() => side.value('currency')).toBe('"USD"');

  // Model Chrome tearing down the renderer without running the panel's
  // pagehide or visibilitychange handlers. Still close the real side panel.
  await side.panel(`(() => {
    const ignore = event => event.stopImmediatePropagation();
    window.addEventListener('pagehide', ignore, true);
    document.addEventListener('visibilitychange', ignore, true);
  })()`);
  await side.close();
  await expect(app.locator('body')).toHaveAttribute('data-observing', 'false');

  const reopened = await openSidePanel(app);
  await expect.poll(() => reopened.value('currency')).toBe('"USD"');
  await expect(app.locator('body')).toHaveAttribute('data-observing', 'true');
});

for (const client of ['side panel', 'DevTools']) {
  test.describe(`production MobX 6 in the ${client}`, () => {
    test.use({ autoDevTools: client === 'DevTools' });

    async function openEditor(context: BrowserContext, kind = 'getter') {
      const app = context.pages()[0];
      await app.goto(`${url}loading/dist/index.html?edit&isolated&${kind}`);
      const output = app.locator('output');
      await expect(output).toContainText('"title":"Start"');
      const inspector =
        client === 'DevTools'
          ? await openPanel(await context.newCDPSession(app))
          : await openSidePanel(app);

      async function edit(label: string, value: number | string) {
        const content = JSON.stringify(value);
        await inspector.submit(label, content);
        await expect
          .poll(
            async () => ({
              row: await inspector.value(label),
              app: JSON.parse(await output.innerText())[label],
            }),
            { message: label },
          )
          .toEqual({ row: content, app: value });
      }
      return { inspector, edit, output };
    }

    for (const kind of ['getter', 'computed']) {
      test(`edits reactive ${kind} and observable values repeatedly (isolated)`, async ({
        context,
      }) => {
        const { edit } = await openEditor(context, kind);
        await edit('doubled', 9);
        await edit('doubled', 11);
        await edit('caption', 'First');
        await edit('caption', 'Second');
        await edit('count', 3);
        await edit('count', 4);
        await edit('text', 'One');
        await edit('text', 'Two');
      });
    }

    for (const replace of [false, true]) {
      test(`edits nested title on ${replace ? 'replaced object' : 'fresh getter snapshot'} (isolated)`, async ({
        context,
      }) => {
        const { inspector, edit, output } = await openEditor(context);
        if (replace) {
          await inspector.submit('summary', '{"title":"New","count":1}');
          await expect(output).toContainText('"title":"New"');
        }
        await inspector.click('[data-label="summary"] .row-content');
        await expect
          .poll(() => inspector.value('title'))
          .toBe(replace ? '"New"' : '"Start"');
        await edit('title', 'Edited');
        await edit('title', 'Again');
        await expect
          .poll(() => inspector.text('[data-label="summary"] .override-label'))
          .toBe('(overridden)');
      });
    }

    const cases = [
      { kind: 'getter', query: '' },
      { kind: 'computed', query: '?computed' },
    ];
    if (client === 'side panel')
      cases.push({ kind: 'isolated getter', query: '?isolated' });

    for (const { kind, query } of cases) {
      test(`pins inherited setterless ${kind} values independently`, async ({
        context,
      }) => {
        const app = context.pages()[0];
        await app.goto(`${url}loading/dist/index.html${query}`);
        const output = app.locator('output');
        await expect(output).toHaveText('[1,false,false,false,true]');
        const inspector =
          client === 'DevTools'
            ? await openPanel(await context.newCDPSession(app))
            : await openSidePanel(app);

        async function check(
          source: boolean,
          loading: boolean,
          isLoading: boolean,
          ready: boolean,
        ) {
          await expect
            .poll(async () => {
              const notice = await inspector.text('.notice');
              if (notice?.includes('Cannot update property'))
                throw new Error(notice);
              return {
                output: await output.textContent(),
                rows: await Promise.all(
                  ['count', 'loading', 'isLoading', 'isPageReady'].map(
                    inspector.value,
                  ),
                ),
              };
            })
            .toEqual({
              output: JSON.stringify([7, source, loading, isLoading, ready]),
              rows: [7, loading, isLoading, ready].map(String),
            });
        }

        await inspector.submit('count', '7');
        await check(false, false, false, true);
        await app.getByRole('button').click();
        await check(true, true, true, false);

        await inspector.action('loading', 'Toggle');
        await check(true, false, false, true);
        await inspector.action('isLoading', 'Toggle');
        await check(true, false, true, false);
        await inspector.action('isPageReady', 'Toggle');
        await check(true, false, true, true);

        await inspector.action('loading', 'Toggle');
        await check(true, true, true, true);
        await inspector.action('isLoading', 'Toggle');
        await check(true, true, false, true);
        await inspector.action('isPageReady', 'Toggle');
        await check(true, true, false, false);

        // Changing the source again must not remove any pinned override.
        await app.getByRole('button').click();
        await check(false, true, false, false);
      });
    }
  });
}
