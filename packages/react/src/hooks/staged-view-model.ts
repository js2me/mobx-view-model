import type {
  AnyViewModel,
  AnyViewModelSimple,
  ViewModelCreateConfig,
  ViewModelResource,
  ViewModelStore,
} from 'mobx-view-model';

type VmInstance = AnyViewModel | AnyViewModelSimple;

type StagedVm = {
  vm: VmInstance;
  config: ViewModelCreateConfig<any>;
  epoch: number;
};

type StagedStore = {
  renderStore?: ViewModelStore;
  entries: Map<string, StagedVm>;
  lastId?: string;
  epoch: number;
  sweepScheduled: boolean;
};

type StagedRegistryEntry = {
  entries: StagedStore['entries'];
  id: string;
  vm: VmInstance;
};

// Render-phase VMs belong to the React integration, not to ViewModelStore.
// They are intentionally absent from store lookups until their fiber commits.
const stagedStores = new WeakMap<ViewModelStore, StagedStore>();

/** Releases a VM whose React fiber was discarded before it could commit. */
const stagedVmRegistry: FinalizationRegistry<StagedRegistryEntry> | null =
  typeof FinalizationRegistry === 'function'
    ? /* @__PURE__ */ new FinalizationRegistry<StagedRegistryEntry>(({ entries, id, vm }) => {
        if (entries.get(id)?.vm === vm) entries.delete(id);
      })
    : null;

/** Lookup used by React hooks while a sibling VM is still in render phase. */
export const getRenderPhaseViewModel = <T extends VmInstance>(
  store: ViewModelStore,
  lookup: unknown,
  staged = stagedStores.get(store),
): T | null => {
  const entries = staged?.entries;
  let vm: VmInstance | undefined;
  if (typeof lookup === 'string') {
    vm = entries?.get(lookup)?.vm;
  } else if (entries?.size) {
    // A view often looks up the sibling that was just staged. Keep only its
    // key so a commit, sweep or finalizer cannot leave a stale VM here.
    const last = staged?.lastId == null ? undefined : entries.get(staged.lastId);
    if (last && matchesLookup(last, lookup)) return last.vm as T;
    for (const entry of entries.values()) {
      if (matchesLookup(entry, lookup)) {
        vm = entry.vm;
      }
    }
  }
  return (vm ?? store.get(lookup as any)) as T | null;
};

const matchesLookup = ({ config }: StagedVm, lookup: unknown) =>
  config.VM === lookup || config.anchors?.includes(lookup);

const createRenderPhaseStore = (
  store: ViewModelStore,
  staged: StagedStore,
): ViewModelStore => {
  const { entries } = staged;
  const methods = {
    __proto__: null,
    get: <T extends VmInstance>(lookup: unknown): T | null =>
      getRenderPhaseViewModel<T>(store, lookup, staged),
    has: (lookup: unknown): boolean => methods.get(lookup) != null,
    getIds: (lookup: unknown): string[] => {
      const ids = store.getIds(lookup as any);
      if (typeof lookup === 'string' || !entries.size) return ids;
      // Map keys are unique, so only committed IDs can overlap.
      const committed = ids.length ? new Set(ids) : undefined;
      for (const [id, entry] of entries) {
        if (matchesLookup(entry, lookup) && !committed?.has(id)) ids.push(id);
      }
      return ids;
    },
    getId: (lookup: unknown): string | null => entries.size
      ? methods.getIds(lookup).at(-1) ?? null
      : store.getId(lookup as any),
    getAll: <T extends VmInstance>(lookup: unknown): T[] => {
      const instances: T[] = [];
      for (const id of methods.getIds(lookup)) {
        const vm = methods.get<T>(id);
        if (vm != null) instances.push(vm);
      }
      return instances;
    },
  };
  return new Proxy(store, {
    get(target, property, receiver) {
      return methods[property as keyof typeof methods] ?? Reflect.get(target, property, receiver);
    },
  });
};

/** Stage a new client VM after resolving its store ID and checking committed entries. */
export const stageViewModel = (
  store: ViewModelStore,
  config: ViewModelCreateConfig<any>,
  owner: object,
  resource?: ViewModelResource,
): StagedVm => {
  let stagedStore = stagedStores.get(store);
  if (!stagedStore) {
    stagedStore = {
      entries: new Map(),
      epoch: 0,
      sweepScheduled: false,
    };
    stagedStores.set(store, stagedStore);
  }
  const staged = stagedStore.entries.get(config.id);
  if (staged) {
    config.data = staged.config.data;
    return staged;
  }

  if (resource) config.data = resource.read(config.id);
  const vm = store.create({
    ...config,
    viewModels: stagedStore.renderStore ??= createRenderPhaseStore(store, stagedStore),
  }) as VmInstance;
  const entry = { vm, config, epoch: stagedStore.epoch };
  stagedStore.entries.set(config.id, entry);
  stagedStore.lastId = config.id;
  stagedVmRegistry?.register(owner, { entries: stagedStore.entries, id: config.id, vm }, vm);
  return entry;
};

/** Called inside the mount action, including when React replays an effect. */
export const commitStagedViewModel = (
  store: ViewModelStore,
  config: ViewModelCreateConfig<any>,
  vm: VmInstance,
): void => {
  const stagedStore = stagedStores.get(store);
  if (stagedStore?.entries.get(config.id)?.vm === vm) {
    stagedStore.entries.delete(config.id);
    stagedVmRegistry?.unregister(vm);
  }

  // Reconnect the original ID after cleanup, without repeating init() for
  // shared owners or overwriting a replacement that committed in the meantime.
  if (!store.get(config.id)) store.connect(vm, config);
  if (stagedStore?.entries.size && !stagedStore.sweepScheduled) {
    stagedStore.sweepScheduled = true;
    // Entries staged after this commit belong to the next sweep.
    const epochAtCommit = stagedStore.epoch++;
    setTimeout(() => {
      stagedStore.sweepScheduled = false;
      for (const [id, entry] of stagedStore.entries) {
        if (entry.epoch <= epochAtCommit) {
          stagedStore.entries.delete(id);
          stagedVmRegistry?.unregister(entry.vm);
        }
      }
    });
  }
};
