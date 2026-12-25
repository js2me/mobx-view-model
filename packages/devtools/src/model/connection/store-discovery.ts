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

// Older cores expose just the last announcement. A second panel needs the
// stores the first one saw, even if it connects after the app has mounted.
type StoreHook = StoreHooks['storeCreate'];
const legacyStores = new WeakMap<StoreHook, LegacyStores>();

class LegacyStores {
  readonly refs = new Set<WeakRef<ViewModelStoreSource>>();
  private readonly seen = new WeakSet<ViewModelStoreSource>();
  private readers = 0;
  private unsubscribe?: VoidFunction;

  private remember = (store: ViewModelStoreSource) => {
    if (!store || typeof store !== 'object' || this.seen.has(store)) return;
    this.seen.add(store);
    this.refs.add(new WeakRef(store));
  };

  connect(hook: StoreHook) {
    if (this.readers++ > 0) return;
    this.unsubscribe = hook.sub(this.remember);
    if (hook.lastPub) this.remember(hook.lastPub[0]);
  }

  disconnect() {
    if (--this.readers > 0) return;
    this.unsubscribe?.();
    this.unsubscribe = undefined;
  }
}

export class StoreDiscovery {
  private nextId = 0;
  private readonly ids = new WeakMap<object, number>();
  private readonly legacy = new Map<StoreHook, LegacyStores>();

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
      let connection = this.legacy.get(storeCreate);
      if (!connection) {
        connection = legacyStores.get(storeCreate) ?? new LegacyStores();
        legacyStores.set(storeCreate, connection);
        connection.connect(storeCreate);
        this.legacy.set(storeCreate, connection);
      }
      for (const ref of connection.refs) {
        const store = ref.deref();
        if (store) add({ store });
        else connection.refs.delete(ref);
      }
    }
    for (const [hook, connection] of this.legacy) {
      if (
        !hooks.some(
          ({ storeCreate, getStores }) => storeCreate === hook && !getStores,
        )
      ) {
        connection.disconnect();
        this.legacy.delete(hook);
      }
    }
    return [...sources.values()].sort((a, b) => a.id - b.id);
  }

  destroy() {
    for (const connection of this.legacy.values()) connection.disconnect();
    this.legacy.clear();
  }
}
