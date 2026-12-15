import type { viewModelsConfig } from 'mobx-view-model';
import type { AnyObject, Maybe } from 'yummies/types';
import type { ViewModelStoreSource } from '../devtools-config';
import { getStoreViewModels } from '../inspection/get-store-view-models';

type StoreHooks = typeof viewModelsConfig.hooks;
const configKeys = [
  Symbol.for('VIEW_MODELS_CONFIG'),
  Symbol.for('@view-model@'),
];
const sourcesKey = Symbol.for('mobx-view-model-devtools.sources');
export const internalStore = Symbol.for(
  'mobx-view-model-devtools.internal-store',
);

export function getStoreHooks(): StoreHooks[] {
  return configKeys.flatMap((key) => {
    const hooks = Reflect.get(globalThis, key)?.hooks;
    return typeof hooks?.storeCreate?.sub === 'function' ? [hooks] : [];
  });
}

export interface DevtoolsSource {
  name?: string;
  store?: Maybe<ViewModelStoreSource>;
  extras?: Maybe<AnyObject>;
}

function registeredSources(): Set<DevtoolsSource> | undefined {
  return Reflect.get(globalThis, sourcesKey);
}

/** Publish a live source across independently bundled inspectors, without mounting a popup. */
export function registerDevtoolsSource(source: DevtoolsSource): VoidFunction {
  if (source.store) getStoreViewModels(source.store);
  let sources = registeredSources();
  if (!sources) {
    sources = new Set();
    Reflect.set(globalThis, sourcesKey, sources);
  }
  sources.add(source);
  return () => {
    sources.delete(source);
    if (!sources.size && registeredSources() === sources)
      Reflect.deleteProperty(globalThis, sourcesKey);
  };
}

export interface DiscoveredSource extends DevtoolsSource {
  id: number;
  name: string;
}

export class StoreDiscovery {
  private nextId = 0;
  private readonly ids = new WeakMap<object, number>();
  private readonly legacy = new Map<
    StoreHooks['storeCreate'],
    {
      dispose: VoidFunction;
      stores: Set<WeakRef<ViewModelStoreSource>>;
    }
  >();

  private idFor(key: object) {
    const id = this.ids.get(key) ?? ++this.nextId;
    this.ids.set(key, id);
    return id;
  }

  list(): DiscoveredSource[] {
    const sources = new Map<object, DiscoveredSource>();
    // An older standalone build can already be running on the inspected page.
    // Reading the existing instance must never create or open a popup.
    const popup = Reflect.get(globalThis, 'ViewModelDevtools')?.instance;
    const add = ({ store, extras, name }: DevtoolsSource) => {
      const key = store ?? extras;
      if (!key || key === popup?.vmStore) return;
      const existing = sources.get(key);
      if (existing) {
        if (name) existing.name = name;
        existing.extras ??= extras;
        return;
      }
      if (store) {
        try {
          if (Reflect.get(store.constructor, internalStore)) return;
          getStoreViewModels(store);
        } catch {
          return;
        }
      }
      sources.set(key, {
        id: this.idFor(key),
        name:
          name ||
          store?.constructor.name ||
          (store ? 'ViewModelStore' : 'Extras'),
        store,
        extras,
      });
    };
    // Explicit connections may add a label or Extras to a discovered store.
    for (const source of registeredSources() ?? []) add(source);
    if (popup?.inspector) add(popup.inspector);
    const pluginStores = Reflect.get(globalThis, '__MOBX_VM_PLUGIN_STORES__');
    if (Array.isArray(pluginStores))
      for (const store of pluginStores) add({ store });
    const hooks = getStoreHooks();
    for (const { getStores, storeCreate } of hooks) {
      if (getStores) {
        for (const store of getStores()) add({ store });
        continue;
      }
      // Older core versions retain just the last announcement. Subscribe once
      // so multiple stores created between panel reads are also discoverable.
      let connection = this.legacy.get(storeCreate);
      if (!connection) {
        const stores = new Set<WeakRef<ViewModelStoreSource>>();
        const remember = (store: ViewModelStoreSource) => {
          if (store && typeof store === 'object')
            stores.add(new WeakRef(store));
        };
        connection = { stores, dispose: storeCreate.sub(remember) };
        this.legacy.set(storeCreate, connection);
        if (storeCreate.lastPub) remember(storeCreate.lastPub[0]);
      }
      for (const ref of connection.stores) {
        const store = ref.deref();
        if (store) add({ store });
        else connection.stores.delete(ref);
      }
    }
    for (const [hook, connection] of this.legacy) {
      if (!hooks.some(({ storeCreate }) => storeCreate === hook)) {
        connection.dispose();
        this.legacy.delete(hook);
      }
    }
    return [...sources.values()].sort((a, b) => a.id - b.id);
  }

  destroy() {
    for (const { dispose } of this.legacy.values()) dispose();
    this.legacy.clear();
  }
}
