import type {
  InspectorRequest,
  InspectorSnapshot,
} from 'mobx-view-model-devtools/inspector';
import {
  bridgeKey,
  inspectPage,
  type SidePanelSession,
  sidePanelPort,
} from './bridge';
import type { Target } from './target';

function evaluate<T>(expression: string) {
  return new Promise<T>((resolve, reject) => {
    chrome.devtools.inspectedWindow.eval<T>(expression, (result, exception) => {
      if (exception) {
        reject(
          new Error(
            exception.isException ? exception.value : exception.description,
          ),
        );
      } else {
        resolve(result);
      }
    });
  });
}

let pageScript: string | undefined;

/** One token per visible panel and navigation. Never replay mutations after a disconnect. */
export class Connection {
  private readonly token = crypto.randomUUID();
  private port?: chrome.runtime.Port;
  private closed = false;

  constructor(private readonly target: Target) {}

  private trackSidePanel() {
    if (this.target === 'devtools' || this.port || this.closed) return;
    const port = chrome.runtime.connect({ name: sidePanelPort });
    this.port = port;
    port.onDisconnect.addListener(() => {
      // An idle MV3 worker may restart. Rebind on the next visible read.
      if (this.port === port) this.port = undefined;
    });
    port.postMessage({
      tabId: this.target.tabId,
      documentId: this.target.documentIds[0],
      token: this.token,
    } satisfies SidePanelSession);
  }

  private async invoke(request: InspectorRequest | null) {
    const args: Parameters<typeof inspectPage> = [
      bridgeKey,
      this.target === 'devtools' ? 'devtools' : 'side',
      this.token,
      request,
    ];
    if (this.target === 'devtools') {
      return evaluate<ReturnType<typeof inspectPage>>(
        `(${inspectPage})(...${JSON.stringify(args)})`,
      );
    }
    const [frame] = await chrome.scripting.executeScript({
      target: this.target,
      world: 'MAIN',
      func: inspectPage,
      args,
    });
    if (frame?.result === undefined) throw new Error('Page did not respond');
    return frame.result;
  }

  private async install() {
    if (this.target !== 'devtools') {
      await chrome.scripting.executeScript({
        target: this.target,
        world: 'MAIN',
        files: ['page.js'],
      });
      return;
    }
    if (!pageScript) {
      const response = await fetch(chrome.runtime.getURL('page.js'));
      if (!response.ok) throw new Error('Cannot load the bundled inspector');
      pageScript = await response.text();
    }
    if (!this.closed) await evaluate(`${pageScript}\n; null`);
  }

  async read(request: InspectorRequest): Promise<InspectorSnapshot | null> {
    this.trackSidePanel();
    let result = await this.invoke(request);
    if (result === 'install' && !request.command && !this.closed) {
      await this.install();
      if (this.closed) return null;
      result = await this.invoke(request);
    }
    if (result === 'expired' || result === 'install')
      throw new Error('Page changed. Reconnecting…');
    return result;
  }

  async copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (error) {
      // Chrome's console helper is only available inside DevTools.
      if (this.closed || this.target !== 'devtools') throw error;
      await evaluate(`copy(${JSON.stringify(text)}); null`);
    }
  }

  close() {
    this.closed = true;
    if (this.port) {
      this.port.disconnect();
      this.port = undefined;
      return;
    }
    void this.invoke(null).catch(() => {
      // Navigation may already have removed the previous execution context.
    });
  }
}
