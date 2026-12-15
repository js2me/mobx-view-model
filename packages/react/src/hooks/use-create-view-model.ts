import type {
  AnyViewModel,
  AnyViewModelSimple,
  ViewModelCreateConfig,
  ViewModelSimple,
  ViewModelStore,
  ViewModelsConfig,
} from 'mobx-view-model';
import {
  _internals,
  isViewModel,
  isViewModelSimple,
  viewModelsConfig,
} from 'mobx-view-model';
import { createAtom, runInAction } from 'mobx';
import {
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useReducer,
  useRef,
  useSyncExternalStore,
} from 'react';
import type { AnyObject, Class, IsPartial, Maybe } from 'yummies/types';
import { readySnapshot, subscribeNoop } from '../lib/ready-snapshot.js';
import { reactUse } from '../lib/react-use.js';
import {
  ActiveViewModelContext,
  ViewModelsContext,
} from '../contexts/index.js';
import {
  acquireVm,
  registerUnconfirmed,
  releaseVm,
  usePendingOwner,
} from './pending-vm-unmount.js';
import { commitStagedViewModel, stageViewModel } from './staged-view-model.js';

const EMPTY_ARR: any[] = [];
const { emptyObject } = _internals;
const isProd = process.env.NODE_ENV === 'production';

const incrementRevision = (revision: number) => revision + 1;
const getServerHydrated = () => false;
const useCommitEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect;

type VmInstance = AnyViewModel | AnyViewModelSimple;
/** Internal revision for non-observable ViewModelSimple values. */
export const viewModelPayloadVersions = new WeakMap<VmInstance, number>();
const payloadAtoms = new WeakMap<VmInstance, ReturnType<typeof createAtom>>();

/** Invalidate the view's existing MobX observer, including other views of this VM. */
export function observeSimplePayload(model: VmInstance) {
  if (!_internals.isClient) return;
  let atom = payloadAtoms.get(model);
  if (!atom) {
    atom = createAtom('ViewModelSimple.payload');
    payloadAtoms.set(model, atom);
  }
  atom.reportObserved();
}

type Cache = {
  vm: VmInstance;
  appliedPayload: any;
  appliedProps?: any;
  skipForcedCommit?: boolean;
  bindAfterCommit?: boolean;
  promise?: PromiseLike<void>;
  isSSR: boolean;
  mount: () => () => void;
  readiness?: {
    subscribe: (notify: () => void) => () => void;
    getSnapshot: () => boolean;
  };
};

const bindModel = (
  instance: VmInstance,
  payload: any,
  parentViewModel: VmInstance | null | undefined,
) => {
  if (isViewModelSimple(instance)) {
    instance.parentViewModel = parentViewModel;
    instance.setPayload?.(payload);
  }
};

const mountLifecycle = (instance: VmInstance) =>
  (isViewModel(instance) && instance.isMounted
    ? undefined
    : instance.mount?.()) as PromiseLike<void> | undefined;

export interface UseCreateViewModelConfig<TViewModel extends AnyViewModel>
  extends Pick<
    ViewModelCreateConfig<TViewModel>,
    'vmConfig' | 'ctx' | 'anchors' | 'props'
  > {
  /**
   * Unique identifier for the view
   *
   * [**Documentation**](https://js2me.github.io/mobx-view-model/react/api/with-view-model.html#id)
   */
  id?: Maybe<string>;

  /**
   * Function to create an instance of the VM class
   *
   * [**Documentation**](https://js2me.github.io/mobx-view-model/react/api/with-view-model.html#factory)
   */
  factory?: ViewModelsConfig<TViewModel>['factory'];
}

/**
 * Creates new instance of ViewModel
 *
 * [**Documentation**](https://js2me.github.io/mobx-view-model/react/api/use-create-view-model.html)
 */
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

/**
 * Creates new instance of ViewModelSimple
 *
 * [**Documentation**](https://js2me.github.io/mobx-view-model/react/api/use-create-view-model.html)
 */
export function useCreateViewModel<
  TPayload extends AnyObject,
  TViewModelSimple extends ViewModelSimple<TPayload>,
>(
  VM: Class<TViewModelSimple>,
  ...args: IsPartial<TPayload> extends true
    ? [payload?: TPayload, config?: ViewModelCreateConfig<TViewModelSimple>]
    : [payload: TPayload, config?: ViewModelCreateConfig<TViewModelSimple>]
): TViewModelSimple;

/**
 * Creates new instance of ViewModelSimple
 *
 * [**Documentation**](https://js2me.github.io/mobx-view-model/react/api/use-create-view-model.html)
 */
export function useCreateViewModel<TViewModelSimple>(
  VM: Class<TViewModelSimple>,
): TViewModelSimple;

/**
 * Creates new instance of ViewModel
 *
 * [**Documentation**](https://js2me.github.io/mobx-view-model/react/api/use-create-view-model.html)
 */
export function useCreateViewModel(
  VM: Class<any>,
  payload: any = emptyObject,
  rawCfg?: any,
  props?: any,
) {
  const store = useContext(ViewModelsContext);
  // Direct consumers may render plain fields outside of an observer.
  const refresh = useReducer(incrementRevision, 0);
  return useViewModelState(store, VM, payload, rawCfg, props, refresh).vm;
}

// The HOC also needs the current store for its custom React hook.
export function useViewModelState(
  viewModels: ViewModelStore | null,
  VM: Class<any>,
  payload: any = emptyObject,
  rawCfg?: any,
  props?: any,
  refresh?: [number, () => void],
) {
  const parentViewModel = useContext(ActiveViewModelContext);
  const cache = useRef<Cache | null>(null);
  const reactId = useId();

  // Keep the model and store for the lifetime of this fiber. The action also
  // prevents an observer from subscribing to its own pending store entry.
  const state: Cache = cache.current ??= runInAction((): Cache => {
    const isClient = _internals.isClient;
    const isSSR = viewModelsConfig.mode === 'ssr';
    const config: ViewModelCreateConfig<any> = {
      ...rawCfg,
      id: rawCfg?.id ?? (isProd ? reactId : `${reactId}:${VM.name}`),
      payload,
      data: undefined,
      VM,
      viewModels,
      parentViewModel,
      ctx: rawCfg?.ctx ?? emptyObject,
      props: props ?? rawCfg?.props,
    };
    const resource = viewModels?.resource ?? viewModelsConfig.resource;
    let bindAfterCommit = false;
    let model: VmInstance;

    if (viewModels) {
      config.id = viewModels.generateId(config);
      const existing = viewModels.get(config.id);
      if (existing) {
        model = existing;
        bindAfterCommit = isClient;
        if (isViewModel(existing)) config.data = existing.vm.data;
      } else if (isClient) {
        const entry = stageViewModel(viewModels, config, cache, resource);
        model = entry.vm;
        // A second fiber with this ID may suspend and never commit its payload.
        bindAfterCommit = entry.config !== config;
      } else {
        // The server has no commit effects. define() would regenerate the ID.
        config.data = resource?.read(config.id);
        model = viewModels.create(config);
        viewModels.connect(model, config);
      }
    } else {
      config.data = resource?.read(config.id);
      model = config.factory?.(config) ?? viewModelsConfig.factory(config);
      bindAfterCommit = isClient && !registerUnconfirmed(model, cache);
      if (!bindAfterCommit) model.init?.({ ...config, viewModels: undefined });
    }
    if (!bindAfterCommit) bindModel(model, payload, parentViewModel);

    return {
      vm: model,
      appliedPayload: payload,
      appliedProps: props,
      bindAfterCommit,
      promise: isClient ? undefined : mountLifecycle(model),
      isSSR,
      // Publish registration and synchronous mount in one MobX transaction.
      mount: () => runInAction(() => {
        const firstOwner = acquireVm(model, viewModels, viewModels ? undefined : cache);
        try {
          if (viewModels) commitStagedViewModel(viewModels, config, model);
          if (firstOwner) state.promise = mountLifecycle(model);
          if (isSSR && isViewModel(model) && model.vm.state === 'mounted') {
            model.vm.state = 'hydrated';
          }
        } catch (error) {
          // React never installs the cleanup of an effect that throws.
          releaseVm(model);
          throw error;
        }
        return () => releaseVm(model);
      }),
    };
  });

  const model = state.vm;
  usePendingOwner(cache, model);

  // Defer mutations of an existing VM until React commits this render.
  // The initial render already binds the payload when the VM is created.
  useCommitEffect(() => {
    // Include revision in dependencies so even a stable payload clears the
    // forced-render guard before the next external update.
    if (state.skipForcedCommit) {
      state.skipForcedCommit = false;
      if (state.appliedProps === props) return;
    }
    if (state.bindAfterCommit) {
      state.bindAfterCommit = false;
      if (isViewModel(model)) {
        // Keep preloaded data when the consumer did not supply a payload.
        if (payload !== emptyObject && !Object.is(model.payload, payload)) model.setPayload(payload);
      } else {
        runInAction(() => bindModel(model, payload, parentViewModel));
      }
    } else {
      if (!model.setPayload || Object.is(state.appliedPayload, payload)) return;
      model.setPayload(payload);
    }
    state.appliedPayload = payload;
    state.appliedProps = props;
    if (isViewModelSimple(model)) {
      viewModelPayloadVersions.set(
        model,
        (viewModelPayloadVersions.get(model) ?? 0) + 1,
      );
      payloadAtoms.get(model)?.reportChanged();
      if (refresh) {
        state.skipForcedCommit = true;
        refresh[1]();
      }
    }
  }, [payload, refresh?.[0]]);

  // Bind a reused VM before mount() starts work from its committed payload.
  useCommitEffect(state.mount, EMPTY_ARR);

  if (state.isSSR && typeof reactUse === 'function') {
    const pending = state.promise;
    const isHydrated = useSyncExternalStore(
      subscribeNoop,
      readySnapshot,
      getServerHydrated,
    );
    if (pending && (!_internals.isClient || !isHydrated)) {
      reactUse(pending);
    }
  }

  return state;
}
