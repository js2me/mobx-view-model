import type {
  InspectorRequest,
  InspectorSnapshot,
} from 'mobx-view-model-devtools/inspector';
import { bridgeKey } from './bridge';

const bridge = `globalThis[Symbol.for(${JSON.stringify(bridgeKey)})]`;
const probe = `(globalThis[Symbol.for('@view-model@')]?.hooks?.storeCreate ||
  globalThis[Symbol.for('VIEW_MODELS_CONFIG')]?.hooks?.storeCreate ||
  globalThis.__MOBX_VM_PLUGIN_STORES__?.length ||
  globalThis.ViewModelDevtools?.instance?.inspector ||
  globalThis[Symbol.for('mobx-view-model-devtools.sources')]?.size) ? "install" : null`;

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
  private readonly token = JSON.stringify(crypto.randomUUID());
  private closed = false;

  async read(request: InspectorRequest): Promise<InspectorSnapshot | null> {
    const args = `${this.token}, ${JSON.stringify(request)}`;
    const result = await evaluate<InspectorSnapshot | 'install' | null>(
      `${bridge}?.read(${args}) ?? (${probe})`,
    );
    if (result !== 'install') return result;
    if (request.command) throw new Error('Page changed. Reconnecting…');
    if (!pageScript) {
      const response = await fetch(chrome.runtime.getURL('page.js'));
      if (!response.ok) throw new Error('Cannot load the bundled inspector');
      pageScript = await response.text();
    }
    if (this.closed) return null;
    // A legacy-only app must remain free to load its own current core later.
    // The bundled core initializes its default marker during import.
    return evaluate<InspectorSnapshot>(
      `(() => {
        if (!${bridge}) {
          const marker = Symbol.for('@view-model@');
          const existed = Object.hasOwn(globalThis, marker);
          try {\n${pageScript}\n}
          finally { if (!existed) Reflect.deleteProperty(globalThis, marker); }
        }
        return ${bridge}.open(${args});
      })()`,
    );
  }

  async copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Focus may have moved to the app during the round trip. Chrome's
      // console helper works in this case without a clipboard permission.
      if (this.closed) throw new Error('Panel closed');
      await evaluate(`copy(${JSON.stringify(text)}); null`);
    }
  }

  close() {
    this.closed = true;
    void evaluate(`${bridge}?.close(${this.token}) ?? null`).catch(() => {
      // Navigation may already have removed the previous execution context.
    });
  }
}
