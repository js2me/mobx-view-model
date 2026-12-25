import type {
  InspectorRequest,
  InspectorSnapshot,
} from 'mobx-view-model-devtools/inspector';

export const bridgeKey = 'mobx-view-model-devtools.chrome.v2';
export const sidePanelPort = 'view-models-side-panel';
export interface SidePanelSession {
  tabId: number;
  documentId: string;
  token: string;
}
export type Client = 'devtools' | 'side';
export type PageSession = (
  token: string,
  request: InspectorRequest | null,
) => InspectorSnapshot | 'expired' | null;

// Chrome serializes this function into the main frame. Keep it closure-free.
export function inspectPage(
  key: string,
  client: Client,
  token: string,
  request: InspectorRequest | null,
): ReturnType<PageSession> | 'install' {
  const bridge: Record<Client, PageSession> | undefined = Reflect.get(
    globalThis,
    Symbol.for(key),
  );
  if (bridge) return bridge[client](token, request);
  if (!request) return null;
  if (request.command) return 'expired';
  if (
    Reflect.get(globalThis, Symbol.for('@view-model@'))?.hooks?.storeCreate ||
    Reflect.get(globalThis, Symbol.for('VIEW_MODELS_CONFIG'))?.hooks
      ?.storeCreate ||
    Reflect.get(globalThis, '__MOBX_VM_PLUGIN_STORES__')?.length ||
    Reflect.get(globalThis, 'ViewModelDevtools')?.instance?.inspector ||
    Reflect.get(globalThis, Symbol.for('mobx-view-model-devtools.sources'))
      ?.size
  )
    return 'install';
  return null;
}
