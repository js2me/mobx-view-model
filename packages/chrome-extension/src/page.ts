import {
  DevtoolsSession,
  type InspectorRequest,
} from 'mobx-view-model-devtools/inspector';
import { bridgeKey } from './bridge';

let inspector: DevtoolsSession | undefined;
let owner: string | undefined;
let timer: number | undefined;

function close() {
  clearTimeout(timer);
  inspector?.destroy();
  inspector = undefined;
  owner = undefined;
}

function read(token: string, request: InspectorRequest) {
  if (!inspector || owner !== token) return null;
  // A DevTools window may close without delivering onHidden or pagehide.
  clearTimeout(timer);
  timer = window.setTimeout(close, 10000);
  return inspector.read(request);
}

window.addEventListener('pagehide', close);
Reflect.set(globalThis, Symbol.for(bridgeKey), {
  open(token: string, request: InspectorRequest) {
    if (owner) close();
    inspector ??= new DevtoolsSession();
    owner = token;
    return read(token, request);
  },
  read,
  close(token: string) {
    if (token !== owner) return;
    clearTimeout(timer);
    inspector?.suspend();
    owner = undefined;
  },
});
