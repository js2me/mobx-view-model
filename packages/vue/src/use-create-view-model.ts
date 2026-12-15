import {
  _internals,
  type AnyViewModel,
  type AnyViewModelSimple,
  isViewModelSimple,
  type ViewModelCreateConfig,
  type ViewModelSimple,
  viewModelsConfig,
} from 'mobx-view-model';
import { computed, inject, isReactive, useId, watch } from 'vue';
import type { AnyObject, Class, IsPartial } from 'yummies/types';
import { ActiveViewModelContext, ViewModelsContext } from './injection-keys.js';
import {
  type ModelBinding,
  releaseModel,
  useModelLifecycle,
} from './model-lifecycle.js';
import { registerModelRevision } from './model-revision.js';
import type { UseCreateViewModelConfig } from './types.js';

const EMPTY_OBJECT = Object.freeze({});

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
    const bumpRevision = simple ? registerModelRevision(model) : null;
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
    if (reused) bumpRevision?.();
    useModelLifecycle(model, store, binding);
    return bumpRevision;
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
        payload?: TViewModel['payload'],
        config?: UseCreateViewModelConfig<TViewModel>,
        _props?: any,
      ]
    : [
        payload: TViewModel['payload'],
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
    ? [payload?: TPayload, config?: ViewModelCreateConfig<TViewModelSimple>]
    : [payload: TPayload, config?: ViewModelCreateConfig<TViewModelSimple>]
): TViewModelSimple;

export function useCreateViewModel<TViewModelSimple>(
  VM: SimpleClass<TViewModelSimple>,
): TViewModelSimple;

/** Creates a model owned by the current Vue component. */
export function useCreateViewModel(
  VM: Class<any>,
  payload: AnyObject = EMPTY_OBJECT,
  rawConfig?: UseCreateViewModelConfig<any>,
  props?: any,
) {
  // Vue setup runs once. Snapshot reactive props so setPayload sees each
  // change, while ordinary payload objects keep their original identity.
  return useModelWithPayload(
    VM,
    isReactive(payload) && Object.getPrototypeOf(payload) === Object.prototype
      ? () => ({ ...payload })
      : () => payload,
    rawConfig,
    props,
  );
}

/** The two component wrappers own the reactive source of their payload. */
export function useModelWithPayload(
  VM: Class<any>,
  readPayload: () => any,
  rawConfig?: UseCreateViewModelConfig<any>,
  props?: any,
) {
  const store = inject(ViewModelsContext, null);
  const parentViewModel = inject(ActiveViewModelContext, null);
  const id = useId();
  const resolvedPayload = computed(readPayload);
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
  const bumpRevision = initializeModel(model, config, !!existing);
  watch(resolvedPayload, (next) => {
    model.setPayload?.(next);
    bumpRevision?.();
  });
  return model;
}
