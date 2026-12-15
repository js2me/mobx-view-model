import type {
  AnyViewModel,
  AnyViewModelSimple,
  ViewModelStore,
} from 'mobx-view-model';
import { _internals, isViewModel, viewModelsConfig } from 'mobx-view-model';
import { onBeforeUnmount, onMounted, onServerPrefetch } from 'vue';
import type { AnyObject } from 'yummies/types';

type Model = AnyViewModel | AnyViewModelSimple;
export type ModelBinding = {
  previousProps?: AnyObject;
  linkAnchors?: () => void;
  reused: boolean;
};
type Ownership = {
  users: number;
  bindings: { previous: AnyObject }[];
  mounted?: void | PromiseLike<void>;
};
const stores = new WeakMap<ViewModelStore, WeakMap<Model, Ownership>>();

function startMount(model: Model, binding: ModelBinding) {
  const full = isViewModel(model);
  const mounted = full && model.isMounted;
  const pending = full && model.vm.state === 'mounting';
  const startsHere = !mounted && !pending && !!model.mount;
  let result: Ownership['mounted'];
  try {
    if (!mounted) result = model.mount?.();
    binding.linkAnchors?.();
    return result;
  } catch (error) {
    // No Vue hook will receive this promise if the store rejects a link.
    if (startsHere && result)
      void Promise.resolve(result).catch(_internals.noop);
    // New registrations are released by initializeModel. A borrowed instance
    // stays registered, but must not retain a mount started by this attempt.
    if (binding.reused && startsHere) void model.unmount?.();
    throw error;
  }
}

export const releaseModel = (model: Model, store: ViewModelStore | null) => {
  // Never unregister a replacement stored under the same ID.
  if (store && (!model.id || store.get(model.id) === model))
    void store.unmount(model);
  else void model.unmount?.();
};

const acquireModel = (
  store: ViewModelStore,
  model: Model,
  options: ModelBinding,
) => {
  let models = stores.get(store);
  if (!models) {
    models = new WeakMap();
    stores.set(store, models);
  }
  let ownership = models.get(model);
  if (ownership) {
    options.linkAnchors?.();
  } else {
    ownership = { users: 0, bindings: [], mounted: startMount(model, options) };
    models.set(model, ownership);
  }
  ownership.users++;
  const { previousProps } = options;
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
  binding: ModelBinding,
) => {
  const owner = store
    ? acquireModel(store, model, binding)
    : {
        mounted: startMount(model, binding),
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
