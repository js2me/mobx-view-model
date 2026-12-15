import {
  _internals,
  type AnyViewModel,
  type AnyViewModelSimple,
  isViewModelSimple,
  type ViewModelCreateConfig,
  type ViewModelSimple,
  viewModelsConfig,
} from 'mobx-view-model';
import { computed, unref, useId, watch } from 'vue';
import type { AnyObject, Class, IsPartial } from 'yummies/types';
import {
  type ModelBinding,
  releaseModel,
  useModelLifecycle,
} from './model-lifecycle.js';
import { registerModelRevision } from './model-revision.js';
import type {
  UseCreateViewModelConfig,
  ViewModelPayloadSource,
} from './types.js';
import { useActiveViewModel } from './use-active-view-model.js';
import { useViewModelsStore } from './use-view-model-store.js';

const EMPTY_OBJECT = Object.freeze({});
const resolvePayload = (source: any) =>
  typeof source === 'function' ? source() : unref(source);

function createModel(
  config: ViewModelCreateConfig<any>,
): AnyViewModel | AnyViewModelSimple {
  const store = config.viewModels;
  config.data = (store?.resource ?? viewModelsConfig.resource)?.read(config.id);
  if (!store) {
    const model = (config.factory ?? viewModelsConfig.factory)(config);
    if (isViewModelSimple(model)) model.id ??= config.id;
    return model;
  }

  const model = store.create(config);
  // The store registers by config.id but indexes and releases by model.id.
  if (model.id !== config.id && isViewModelSimple(model)) {
    model.id = config.id;
  }
  if (model.id !== config.id) {
    throw new Error(
      `Expected the model factory to return ID "${config.id}", received "${model.id}".`,
    );
  }
  return model;
}

function prepareAnchors(
  config: ViewModelCreateConfig<any>,
  binding: ModelBinding,
) {
  const { viewModels: store, anchors, VM } = config;
  if (!store || !anchors?.length) return;
  const rollback = store[_internals.prepareAnchorRollback]?.(VM, anchors);
  // Custom stores without rollback support publish links after setup.
  if (!rollback) binding.linkAnchors = () => store.link(VM, ...anchors);
  return rollback;
}

function initializeModel(
  model: AnyViewModel | AnyViewModelSimple,
  config: ViewModelCreateConfig<any>,
  reused: boolean,
) {
  const store = config.viewModels ?? null;
  const binding: ModelBinding = { reused };
  let rollback: (() => void) | undefined;
  try {
    rollback = prepareAnchors(config, binding);
    const simple = isViewModelSimple(model);
    const revision = simple ? registerModelRevision(model) : null;
    if (!reused) {
      if (store) {
        store.connect(
          model,
          binding.linkAnchors ? { ...config, anchors: undefined } : config,
        );
      } else {
        model.init?.({ ...config, viewModels: undefined });
      }
      if (!simple && config.props)
        binding.previousProps = _internals.emptyObject;
    } else {
      if (!simple && config.props) {
        binding.previousProps = model[_internals.setComponentProps]?.(
          config.props,
        );
      }
      if (rollback && config.anchors) store?.link(config.VM, ...config.anchors);
    }

    if (simple) model.parentViewModel = config.parentViewModel;
    // Newly constructed full models already received their payload.
    if (simple || reused) model.setPayload?.(config.payload);
    if (reused && revision) revision.value++;
    useModelLifecycle(model, store, binding);
    return revision;
  } catch (error) {
    // Vue may never run unmount hooks for a failed setup.
    try {
      rollback?.();
    } finally {
      if (!reused) releaseModel(model, store);
      else if (binding.previousProps && !isViewModelSimple(model)) {
        model[_internals.setComponentProps]?.(binding.previousProps);
      }
    }
    throw error;
  }
}

// A full model also satisfies ViewModelSimple structurally. Do not let the
// simple overloads bypass its required payload or its creation config.
type SimpleClass<T> = Class<T> & (T extends AnyViewModel ? never : unknown);

export function useCreateViewModel<TViewModel extends AnyViewModel>(
  VM: Class<TViewModel>,
  ...args: IsPartial<TViewModel['payload']> extends true
    ? [
        payload?: ViewModelPayloadSource<TViewModel['payload']>,
        config?: UseCreateViewModelConfig<TViewModel>,
        _props?: any,
      ]
    : [
        payload: ViewModelPayloadSource<TViewModel['payload']>,
        config?: UseCreateViewModelConfig<TViewModel>,
        _props?: any,
      ]
): TViewModel;

export function useCreateViewModel<
  TPayload extends AnyObject,
  TViewModelSimple extends ViewModelSimple<TPayload>,
>(
  VM: SimpleClass<TViewModelSimple>,
  ...args: IsPartial<TPayload> extends true
    ? [
        payload?: ViewModelPayloadSource<TPayload>,
        config?: ViewModelCreateConfig<TViewModelSimple>,
      ]
    : [
        payload: ViewModelPayloadSource<TPayload>,
        config?: ViewModelCreateConfig<TViewModelSimple>,
      ]
): TViewModelSimple;

export function useCreateViewModel<TViewModelSimple>(
  VM: SimpleClass<TViewModelSimple>,
): TViewModelSimple;

/** Creates a model owned by the current Vue component. */
export function useCreateViewModel(
  VM: Class<any>,
  payload: ViewModelPayloadSource<any> = EMPTY_OBJECT,
  rawConfig?: UseCreateViewModelConfig<any>,
  props?: any,
) {
  const store = useViewModelsStore();
  const parentViewModel = useActiveViewModel();
  const id = useId();
  const resolvedPayload = computed(() => resolvePayload(payload));
  const initialPayload = resolvedPayload.value;
  const config: ViewModelCreateConfig<any> = {
    ...rawConfig,
    id:
      rawConfig?.id ??
      (process.env.NODE_ENV === 'production' ? id : `${id}:${VM.name}`),
    VM,
    payload: initialPayload,
    parentViewModel,
    viewModels: store ?? undefined,
    ctx: rawConfig?.ctx ?? {},
    anchors: rawConfig?.anchors,
    props: props ?? rawConfig?.props,
  };
  if (store) config.id = store.generateId(config);
  const existing = store?.get(config.id);
  const model = existing ?? createModel(config);
  const revision = initializeModel(model, config, !!existing);
  watch(resolvedPayload, (next) => {
    model.setPayload?.(next);
    if (revision) revision.value++;
  });
  return model;
}
