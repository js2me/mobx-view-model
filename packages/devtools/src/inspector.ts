import { _getGlobalState, configure } from 'mobx';

// The standalone inspector can be injected into an app on a different
// major version of MobX. Isolate only our incompatible bundled runtime.
const hostGlobals = Reflect.get(globalThis, '__mobxGlobals');
if (hostGlobals && hostGlobals !== _getGlobalState())
  configure({ isolateGlobalState: true });

export {
  type DevtoolsSource,
  registerDevtoolsSource,
  StoreDiscovery,
} from './model/connection/store-discovery';
export type { ViewModelStoreSource } from './model/devtools-config';
export { DevtoolsInspector } from './model/devtools-inspector';
export { forceUpdateViewModel } from './model/editing/force-update-view-model';
export { InspectorPreferences } from './model/inspector-preferences';
export { PropertyListItem } from './model/list-item/property-list-item';
export { VMListItem } from './model/list-item/vm-list-item';
export { DevtoolsSession } from './model/session/devtools-session';
export type * from './model/session/protocol';
