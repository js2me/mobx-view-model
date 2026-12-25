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
} from 'react';
import type { AnyObject, Class, IsPartial, Maybe } from 'yummies/types';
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

// Multiple direct hooks can refresh the same component in one commit. If
// one needs a follow-up, the others must also ignore their inline objects
// on that render. This token never holds a component, payload or VM.
type RefreshBatch = { followUp?: RefreshBatch };
let queuedRefresh: RefreshBatch | undefined;

type Cache = {
  vm: VmInstance;
  appliedPayload: any;
  appliedProps?: any;
  pendingRefresh?: RefreshBatch;
  lastRefresh?: RefreshBatch;
  bindAfterCommit?: boolean;
  serverMount?: PromiseLike<void>;
  isSSR: boolean;
  mount: () => () => void;
  readiness?: {
    subscribe: (notify: () => void) => () => void;
    getSnapshot: () => boolean;
  };
};

// Inline callbacks and objects change identity even on our own refresh.
// Check data fields, including one level of nested options. Avoid invoking
// getters or walking an arbitrary (possibly cyclic) object graph.
function changedDuringRefresh(a: unknown, b: unknown, depth = 2): boolean {
  if (Object.is(a, b)) return false;
  if (a == null || b == null || typeof a !== typeof b) return true;
  if (typeof a !== 'object') return typeof a !== 'function';
  if (!depth) return false;
  const keys = Object.keys(b);
  if (keys.length !== Object.keys(a).length) return true;
  for (const key of keys) {
    const before = Object.getOwnPropertyDescriptor(a, key);
    if (!before) return true;
    const after = Object.getOwnPropertyDescriptor(b, key);
    if (!after || ('value' in before) !== ('value' in after)) return true;
    if (before.get !== after.get || before.set !== after.set) return true;
    if (changedDuringRefresh(before.value, after.value, depth - 1)) return true;
  }
  return false;
}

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

// Return true when a plain model may need a non-observer consumer to refresh.
function commitPayload(state: Cache, payload: any, parent: VmInstance | null | undefined) {
  const model = state.vm;
  if (state.bindAfterCommit) {
    state.bindAfterCommit = false;
    if (isViewModel(model)) {
      // Keep preloaded data when the consumer did not supply a payload.
      if (payload !== emptyObject && !Object.is(model.payload, payload)) model.setPayload(payload);
    } else {
      runInAction(() => bindModel(model, payload, parent));
    }
  } else {
    if (!model.setPayload || Object.is(state.appliedPayload, payload)) return false;
    model.setPayload(payload);
  }
  state.appliedPayload = payload;
  if (!isViewModelSimple(model)) return false;
  viewModelPayloadVersions.set(model, (viewModelPayloadVersions.get(model) ?? 0) + 1);
  payloadAtoms.get(model)?.reportChanged();
  return true;
}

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
  const [revision, refresh] = useReducer(incrementRevision, 0);
  const batch = queuedRefresh;
  const commit: typeof commitPayload = (state, next, parent) => {
    const updating = state.pendingRefresh;
    if (updating) {
      if (queuedRefresh === updating) queuedRefresh = undefined;
      state.pendingRefresh = undefined;
    }
    // Allow a batched layout update to win, then stop. A value derived
    // from the render itself must not schedule an endless chain.
    if (batch && state.lastRefresh?.followUp === batch) {
      state.lastRefresh = undefined;
      if (updating || !changedDuringRefresh(state.appliedPayload, next)) return false;
    }
    if (updating) {
      state.lastRefresh = updating;
      if (state.appliedProps === props && !changedDuringRefresh(state.appliedPayload, next)) return false;
    }
    if (!commitPayload(state, next, parent)) return false;
    state.appliedProps = props;
    state.pendingRefresh = queuedRefresh ??= {};
    if (updating) updating.followUp = state.pendingRefresh;
    refresh();
    return true;
  };
  return useViewModelState(store, VM, payload, rawCfg, props, commit, revision).vm;
}

// The HOC also needs the current store for its custom React hook.
export function useViewModelState(
  viewModels: ViewModelStore | null,
  VM: Class<any>,
  payload: any = emptyObject,
  rawCfg?: any,
  props?: any,
  commit: typeof commitPayload = commitPayload,
  revision?: number,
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
      bindAfterCommit,
      serverMount: isClient ? undefined : mountLifecycle(model),
      isSSR,
      // Publish registration and synchronous mount in one MobX transaction.
      mount: () => runInAction(() => {
        const firstOwner = acquireVm(model, viewModels, cache, config.id);
        try {
          if (viewModels) commitStagedViewModel(viewModels, config, model);
          if (firstOwner) mountLifecycle(model);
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
  useCommitEffect(() => {
    commit(state, payload, parentViewModel);
  }, [payload, revision]);

  // Bind a reused VM before mount() starts work from its committed payload.
  useCommitEffect(state.mount, EMPTY_ARR);

  // Client mount starts in a layout effect, after hydration commits. Only
  // server rendering can already have a mount promise at this point.
  if (state.isSSR && state.serverMount && typeof reactUse === 'function') {
    reactUse(state.serverMount);
  }

  return state;
}
