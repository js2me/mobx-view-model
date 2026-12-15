import type { CDPSession } from '@playwright/test';
import { expect } from '@playwright/test';

// Playwright doesn't expose the DevTools frontend or its extension frames
// as Pages. Attach to the real targets in this test browser via CDP.
export async function attach(
  cdp: CDPSession,
  matches: (url: string) => boolean,
) {
  let targetId: string | undefined;
  await expect
    .poll(async () => {
      const { targetInfos } = await cdp.send('Target.getTargets');
      targetId = targetInfos.find(({ url }) => matches(url))?.targetId;
      return targetId;
    })
    .toBeTruthy();
  const { sessionId } = await cdp.send('Target.attachToTarget', {
    targetId: targetId!,
  });
  let sequence = 0;
  return function evaluate<T = unknown>(expression: string) {
    const id = ++sequence;
    const message = JSON.stringify({
      id,
      method: 'Runtime.evaluate',
      params: {
        expression,
        returnByValue: true,
        awaitPromise: true,
        userGesture: true,
      },
    });
    return new Promise<T>((resolve, reject) => {
      function receive(event: { sessionId: string; message: string }) {
        if (sessionId !== event.sessionId) return;
        const response = JSON.parse(event.message);
        if (response.id !== id) return;
        cdp.off('Target.receivedMessageFromTarget', receive);
        const error =
          response.error?.message ??
          response.result.exceptionDetails?.exception?.description;
        if (error) reject(new Error(error));
        else resolve(response.result.result.value);
      }
      cdp.on('Target.receivedMessageFromTarget', receive);
      cdp
        .send('Target.sendMessageToTarget', { sessionId, message })
        .catch(reject);
    });
  };
}

export async function openPanel(cdp: CDPSession) {
  await expect
    .poll(async () =>
      (await cdp.send('Target.getTargets')).targetInfos.some(
        ({ url }) =>
          url.startsWith('chrome-extension://') &&
          url.endsWith('/devtools.html'),
      ),
    )
    .toBe(true);
  const devtools = await attach(cdp, (url) => url.startsWith('devtools://'));
  const select = (extension: boolean) =>
    devtools(`(async () => {
    const ui = await import('./ui/legacy/legacy.js');
    const tabs = ui.InspectorView.InspectorView.instance().tabbedPane;
    const id = ${extension} ? tabs.tabIds().find(id => id.endsWith('ViewModels')) : 'elements';
    return !!id && tabs.selectTab(id, true);
  })()`);
  await expect.poll(() => select(true)).toBe(true);
  return { select, ...(await panelControls(cdp, '/panel.html?devtools')) };
}

export async function panelControls(cdp: CDPSession, path: string) {
  const panel = await attach(
    cdp,
    (url) => url.startsWith('chrome-extension://') && url.endsWith(path),
  );
  const query = (selector: string) =>
    `document.querySelector(${JSON.stringify(selector)})`;
  const text = (selector: string) =>
    panel<string>(`${query(selector)}?.textContent`);
  const exists = (selector: string) => panel<boolean>(`!!${query(selector)}`);
  const click = async (selector: string) => {
    await expect.poll(() => exists(selector), { message: selector }).toBe(true);
    await panel(`${query(selector)}.click()`);
  };
  const row = (label: string) => `[data-label=${JSON.stringify(label)}]`;
  const value = (label: string) => text(`${row(label)} .value`);
  const action = (label: string, title: string) =>
    click(`${row(label)} [title=${JSON.stringify(title)}]`);
  const submit = async (label: string, content: string, call = false) => {
    await action(label, call ? 'Call' : 'Edit');
    const editor = `${row(label)} .editor`;
    await expect.poll(() => exists(editor)).toBe(true);
    await panel(`${query(editor)}.value = ${JSON.stringify(content)}`);
    await action(label, call ? 'Call function' : 'Apply');
    await expect.poll(() => exists(editor)).toBe(false);
  };
  const chooseStore = (index: number) =>
    panel(`(() => {
    const select = document.querySelector('aside select');
    select.selectedIndex = ${index};
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  return {
    panel,
    exists,
    click,
    text,
    value,
    action,
    submit,
    chooseStore,
  };
}
