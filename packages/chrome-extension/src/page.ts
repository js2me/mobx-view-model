import { _getGlobalState, configure } from 'mobx';
import { DevtoolsSession } from 'mobx-view-model-devtools/inspector';
import { bridgeKey, type Client, type PageSession } from './bridge';

// Only the injected script owns a separate MobX bundle. An app importing
// the inspector directly keeps its own runtime and configuration.
const hostGlobals = Reflect.get(globalThis, '__mobxGlobals');
if (hostGlobals && hostGlobals !== _getGlobalState())
  configure({ isolateGlobalState: true });

function createSession(): PageSession {
  let inspector: DevtoolsSession | undefined;
  let owner: string | undefined;
  let timer: number | undefined;

  function destroy() {
    clearTimeout(timer);
    inspector?.destroy();
    inspector = undefined;
    owner = undefined;
  }

  window.addEventListener('pagehide', destroy);
  return (token, request) => {
    if (!request) {
      if (token === owner) {
        clearTimeout(timer);
        inspector?.suspend();
        owner = undefined;
      }
      return null;
    }

    if (owner !== token) {
      if (request.command) return 'expired';
      if (owner) destroy();
      owner = token;
    }
    inspector ??= new DevtoolsSession();
    // Chrome may tear down a panel without delivering its last close request.
    clearTimeout(timer);
    timer = window.setTimeout(destroy, 10000);
    return inspector.read(request);
  };
}

Reflect.set(globalThis, Symbol.for(bridgeKey), {
  devtools: createSession(),
  side: createSession(),
} satisfies Record<Client, PageSession>);
