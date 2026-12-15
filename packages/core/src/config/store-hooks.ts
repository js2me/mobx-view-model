import { createPubSub } from 'yummies/complex';
import type { ViewModelStore } from '../view-model/view-model.store.js';
import type { ViewModelsConfig } from './types.js';

export function createStoreHooks(): ViewModelsConfig['hooks'] {
  const storeCreate = createPubSub<[ViewModelStore]>();
  if (
    typeof window === 'undefined' ||
    typeof WeakRef === 'undefined' ||
    typeof FinalizationRegistry === 'undefined'
  ) return { storeCreate };

  // DevTools can open after several stores have been constructed. Never keep
  // earlier applications alive just to support a future inspector.
  const stores = new Set<WeakRef<ViewModelStore>>();
  const seen = new WeakSet<ViewModelStore>();
  const cleanup = new FinalizationRegistry<WeakRef<ViewModelStore>>((ref) => {
    stores.delete(ref);
  });
  storeCreate.sub((store) => {
    if (!store || typeof store !== 'object' || seen.has(store)) return;
    seen.add(store);
    const ref = new WeakRef(store);
    stores.add(ref);
    cleanup.register(store, ref);
  });
  return {
    storeCreate,
    getStores() {
      const result: ViewModelStore[] = [];
      for (const ref of stores) {
        const store = ref.deref();
        if (store) result.push(store);
      }
      return result;
    },
  };
}
