import { expect, test } from '@playwright/test';

for (const core of ['8', '9', '10', '11']) {
  for (const runtime of ['shared', 'isolated']) {
    test(`standalone edits observables and toggles decorated computeds on core ${core} (${runtime})`, async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(`/compatibility.html?core=${core}&runtime=${runtime}`);
      const row = (key: string) =>
        page.locator('[data-depth]').filter({
          has: page.getByText(key, { exact: true }),
        });
      const count = row('count');
      const enabled = row('enabled');
      const check = async (value: number, flag: boolean) => {
        const summary = `${value}/${flag}`;
        await expect(page.locator('output')).toHaveText(summary);
        await expect(
          count.getByText(String(value), { exact: true }),
        ).toBeVisible();
        await expect(
          enabled.getByText(String(flag), { exact: true }),
        ).toBeVisible();
        await expect(
          row('summary').getByText(`"${summary}"`, { exact: true }),
        ).toBeVisible();
      };

      await check(2, true);
      await count.hover();
      await count.getByTitle('Edit', { exact: true }).click();
      await count.getByRole('textbox').fill('0');
      await count.getByRole('textbox').press('Enter');
      await check(0, false);
      for (const flag of [true, false]) {
        await enabled.hover();
        await enabled.getByTitle('Toggle', { exact: true }).click();
        await check(0, flag);
      }
      await count.hover();
      await count.getByTitle('Edit', { exact: true }).click();
      await count.getByRole('textbox').fill('5');
      await count.getByTitle('Apply', { exact: true }).click();
      await check(5, false);

      await page
        .getByRole('button', { name: 'Close devtools', exact: true })
        .click();
      await page
        .getByRole('button', { name: 'Toggle ViewModel Devtools', exact: true })
        .click();
      await check(5, false);
      await enabled.hover();
      await enabled.getByTitle('Toggle', { exact: true }).click();
      await check(5, true);
      expect(errors).toEqual([]);
    });
  }
}

for (const core of ['8.0', '8', '9', '10', '11']) {
  for (const order of ['host-first', 'devtools-first']) {
    for (const popup of ['opened', 'persisted-open']) {
      test(`${core === '8.0' ? 'explicitly connects' : 'auto-connects'} core ${core} (${order}, ${popup}) and tracks store changes`, async ({
        page,
      }) => {
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.goto(
          `/compatibility.html?core=${core}&order=${order}&popup=${popup}`,
        );
        await expect(
          page.getByText('CompatibilityVM', { exact: true }),
        ).toBeVisible();

        const search = page.getByRole('textbox', {
          name: 'Search ViewModels and properties',
        });
        await search.fill('no-matching-model-481516');
        await expect(
          page.getByText('No matching ViewModels or properties', {
            exact: true,
          }),
        ).toBeVisible();
        await search.fill('');
        await expect(
          page.getByText('CompatibilityVM', { exact: true }),
        ).toBeVisible();

        await page.evaluate(() => (globalThis as any).compatibility.add());
        await expect(page.getByText('AddedVM', { exact: true })).toBeVisible();

        await page.evaluate(() => (globalThis as any).compatibility.replace());
        await expect(
          page.getByText('ReplacementVM', { exact: true }),
        ).toBeVisible();
        await expect(page.getByText('AddedVM', { exact: true })).toHaveCount(0);

        await page.evaluate(() => (globalThis as any).compatibility.remove());
        await expect(
          page.getByText('ReplacementVM', { exact: true }),
        ).toHaveCount(0);

        await page.evaluate(async () => {
          const devtools = (globalThis as any).ViewModelDevtools.define();
          devtools.hidePopup();
          await (globalThis as any).compatibility.add();
          devtools.showPopup();
        });
        await expect(page.getByText('AddedVM', { exact: true })).toBeVisible();

        await page.evaluate(() => (globalThis as any).compatibility.newStore());
        await expect(
          page.getByText('NewStoreVM', { exact: true }),
        ).toBeVisible();
        await expect(
          page.getByText('CompatibilityVM', { exact: true }),
        ).toHaveCount(0);
        expect(errors).toEqual([]);
      });
    }
  }
}

for (const core of ['8.0', '8']) {
  for (const order of ['host-first', 'devtools-first']) {
    test(`explicitly connects the module entry to core ${core} (${order}) with isolated MobX`, async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(
        `/compatibility.html?core=${core}&entry=module&order=${order}`,
      );
      await expect(
        page.getByText('CompatibilityVM', { exact: true }),
      ).toBeVisible();
      const label = page
        .locator('[data-depth]')
        .filter({ has: page.getByText('legacyLabel', { exact: true }) });
      await label.hover();
      await label.getByTitle('Edit', { exact: true }).click();
      await label.getByRole('textbox').fill('"updated"');
      await label.getByRole('textbox').press('Enter');
      await expect(label.getByText('"updated"', { exact: true })).toBeVisible();
      await page.evaluate(() => (globalThis as any).compatibility.add());
      await expect(page.getByText('AddedVM', { exact: true })).toBeVisible();
      await page.evaluate(() => (globalThis as any).compatibility.replace());
      await expect(
        page.getByText('ReplacementVM', { exact: true }),
      ).toBeVisible();
      await page.evaluate(() => (globalThis as any).compatibility.remove());
      await expect(
        page.getByText('ReplacementVM', { exact: true }),
      ).toHaveCount(0);
      const search = page.getByRole('textbox', {
        name: 'Search ViewModels and properties',
      });
      await search.fill('no-matching-model-481516');
      await expect(
        page.getByText('No matching ViewModels or properties', { exact: true }),
      ).toBeVisible();
      await search.fill('');
      await page.evaluate(() => (globalThis as any).compatibility.newStore());
      await expect(page.getByText('NewStoreVM', { exact: true })).toBeVisible();
      expect(errors).toEqual([]);
    });
  }
}

for (const runtime of ['shared', 'isolated']) {
  test(`standalone pins a plain getter on core 9 (${runtime})`, async ({
    page,
  }) => {
    await page.goto(`/compatibility.html?core=9&runtime=${runtime}&getter`);
    const row = page.locator('[data-depth]').filter({
      has: page.getByText('isLoading', { exact: true }),
    });
    await expect(page.locator('output')).toHaveText('[false,false]');
    for (const flag of [true, false, true]) {
      await row.hover();
      await row.getByTitle('Toggle', { exact: true }).click();
      await expect(page.locator('output')).toHaveText(
        JSON.stringify([flag, false]),
      );
      await expect(row.getByText(String(flag), { exact: true })).toBeVisible();
    }
  });
}

test('standalone edits a fresh getter snapshot on core 9 (isolated)', async ({
  page,
}) => {
  await page.goto('/compatibility.html?core=9&runtime=isolated&snapshot');
  const output = page.locator('output');
  const expected = { quantity: 2, title: 'Start' };
  await expect(output).toHaveText(JSON.stringify(expected));
  await page.getByText('snapshot', { exact: true }).click();

  for (const [key, value, submit] of [
    ['quantity', 5, 'Enter'],
    ['title', 'First', 'Apply'],
    ['quantity', 7, 'Apply'],
    ['title', 'Second', 'Enter'],
  ] as const) {
    const row = page.locator('[data-depth="--"]').filter({
      has: page.getByText(key, { exact: true }),
    });
    const content = JSON.stringify(value);
    await row.hover();
    await row.getByTitle('Edit', { exact: true }).click();
    const input = row.getByRole('textbox');
    await input.fill(content);
    if (submit === 'Enter') await input.press('Enter');
    else await row.getByTitle('Apply', { exact: true }).click();

    Object.assign(expected, { [key]: value });
    await Promise.all([
      expect(row.getByText(content, { exact: true })).toBeVisible(),
      expect(output).toHaveText(JSON.stringify(expected)),
    ]);
  }
});
