import type {
  AnyViewModel,
  AnyViewModelSimple,
  ViewModelStore,
} from 'mobx-view-model';
import { _internals, isViewModel, viewModelsConfig } from 'mobx-view-model';
import { onBeforeUnmount, onMounted, onServerPrefetch } from 'vue';
import type { AnyObject } from 'yummies/types';

type Model = AnyViewModel | AnyViewModelSimple;
type Ownership = {
  users: number;
  bindings: { previous: AnyObject }[];
  mounted?: void | PromiseLike<void>;
};
const stores = new WeakMap<ViewModelStore, WeakMap<Model, Ownership>>();
const mountModel = (model: Model) =>
  isViewModel(model) && model.isMounted ? undefined : model.mount?.();

export const releaseModel = (model: Model, store: ViewModelStore | null) => {
  // Never unregister a replacement stored under the same ID.
  if (store && (!model.id || store.get(model.id) === model))
    void store.unmount(model);
  else void model.unmount?.();
};

const acquireModel = (
  store: ViewModelStore,
  model: Model,
  previousProps?: AnyObject,
  linkAnchors?: () => void,
) => {
  let models = stores.get(store);
  if (!models) {
    models = new WeakMap();
    stores.set(store, models);
  }
  const ownership: Ownership = models.get(model) ?? {
    users: 0,
    bindings: [],
    mounted: mountModel(model),
  };
  // A custom store can reject a link. Commit ownership only after it succeeds.
  linkAnchors?.();
  models.set(model, ownership);
  ownership.users++;
  const binding = previousProps && { previous: previousProps };
  const { bindings } = ownership;
  if (binding) bindings.push(binding);
  return {
    mounted: ownership.mounted,
    release: () => {
      if (--ownership.users === 0) {
        models.delete(model);
        releaseModel(model, store);
        return;
      }
      if (!binding || !isViewModel(model)) return;
      // Owners can leave out of order. Never restore a departed view's props.
      const index = bindings.indexOf(binding);
      bindings.splice(index, 1);
      const next = bindings[index];
      if (next) next.previous = binding.previous;
      else model[_internals.setComponentProps]?.(binding.previous);
    },
  };
};

/** Start mounting once and release the model when its final Vue owner leaves. */
export const useModelLifecycle = (
  model: Model,
  store: ViewModelStore | null,
  previousProps?: AnyObject,
  linkAnchors?: () => void,
) => {
  const owner = store
    ? acquireModel(store, model, previousProps, linkAnchors)
    : {
        mounted: mountModel(model),
        release: () => {
          void model.unmount?.();
        },
      };
  // Route async client errors through Vue and await SSR mounting before rendering.
  onMounted(() => owner.mounted);
  onServerPrefetch(async () => {
    if (viewModelsConfig.mode === 'ssr') await owner.mounted;
  });
  onBeforeUnmount(owner.release);
};
