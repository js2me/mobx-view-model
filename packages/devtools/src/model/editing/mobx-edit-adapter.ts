import {
  $mobx,
  createAtom,
  getAtom,
  type IAtom,
  type IComputedValueOptions,
  isObservableArray,
  Reaction,
  runInAction,
  untracked,
} from 'mobx';
import { isMobxObservableMap } from '../inspection/collection-like';

// Read-only shape discovery shared with separately bundled MobX instances.
// This module is the compatibility boundary for MobX internals.
type MobxAtom = {
  reportObserved?: () => boolean;
  reportChanged?: () => void;
  observers_?: Set<MobxAtom> | null;
  derivation?: unknown;
  observe_?: (listener: () => void) => () => void;
  isMobXObservableValue?: boolean;
  isMobXComputedValue?: boolean;
  changeListeners_?: Array<() => void>;
};

type HostAtomConstructor = new (name: string) => OverrideSignal;

type MobxObjectAdministration = {
  isMobXObservableObjectAdministration: true;
  target_?: object;
  proxy_?: object;
  values_: ReadonlyMap<string, MobxAtom>;
  keysAtom_?: { isMobXAtom: boolean; constructor: HostAtomConstructor };
  materializeLazyComputed_?(key: string): MobxAtom | undefined;
  materializeLazyObservable_?(key: string): MobxAtom | undefined;
  setObservablePropValue_(key: string, value: unknown): boolean | null;
};

const administrationByObject = new WeakMap<object, MobxObjectAdministration>();
const hostMobxSymbols = new Set<symbol>([$mobx]);

function isMobxAdministration(
  value: unknown,
): value is MobxObjectAdministration {
  const adm = value as MobxObjectAdministration;
  return (
    !!value &&
    typeof value === 'object' &&
    adm.isMobXObservableObjectAdministration === true &&
    adm.values_ instanceof Map &&
    typeof adm.setObservablePropValue_ === 'function'
  );
}

function getHostAtomConstructor(admin?: MobxObjectAdministration) {
  const atom = admin?.keysAtom_;
  if (atom?.isMobXAtom && typeof atom.constructor === 'function')
    return atom.constructor;
}

function findMobxAdministration(
  object: object,
): MobxObjectAdministration | undefined {
  const cached = administrationByObject.get(object);

  if (cached) {
    return cached;
  }

  function lookup(symbol: symbol) {
    const adm = Object.getOwnPropertyDescriptor(object, symbol)?.value;
    if (!isMobxAdministration(adm)) return;
    administrationByObject.set(object, adm);
    if (adm.target_) administrationByObject.set(adm.target_, adm);
    if (adm.proxy_) administrationByObject.set(adm.proxy_, adm);
    return adm;
  }

  // Reuse known symbols without enumerating a whole observable proxy.
  for (const symbol of hostMobxSymbols) {
    const adm = lookup(symbol);
    if (adm) return adm;
  }
  for (const symbol of Object.getOwnPropertySymbols(object)) {
    if (hostMobxSymbols.has(symbol)) continue;
    const adm = lookup(symbol);
    if (!adm) continue;
    hostMobxSymbols.add(symbol);
    return adm;
  }
}

/** Metadata checks must not execute user accessors. The inspector reads a
 * property before editing it, which also initializes lazy MobX annotations. */
function getMobxPropertyAtom(
  object: object,
  key: string,
): MobxAtom | undefined {
  return findMobxAdministration(object)?.values_.get(key);
}

export function getMobxPropertyKeys(object: object): string[] {
  return [...(findMobxAdministration(object)?.values_.keys() ?? [])];
}

const nativeTracking = new WeakMap<HostAtomConstructor, boolean>();
const foreignSignals = new WeakMap<MobxAtom, IAtom>();

/** Even with shared globals, MobX 6.12 and later builds can disagree on
 * dependency bookkeeping. Check for an actual subscription once per bundle. */
function canTrackNatively(HostAtom: HostAtomConstructor) {
  const cached = nativeTracking.get(HostAtom);
  if (cached !== undefined) return cached;
  const probe = new HostAtom('DevTools tracking probe');
  const reaction = new Reaction('DevTools tracking probe', () => {});
  try {
    reaction.track(() => probe.reportObserved());
    // Newer MobX 7 builds allocate the set only on the first subscription.
    const tracked = !!probe.observers_?.size;
    nativeTracking.set(HostAtom, tracked);
    return tracked;
  } finally {
    reaction.dispose();
  }
}

function observeForeignAtom(
  atom: MobxAtom,
  changed: () => void,
  runtime?: GetterRuntime,
) {
  if (atom.observe_) return atom.observe_(changed);

  // MobX 7 moved observe() out of the atom. Observable values still publish
  // to the same list of listeners, independent of the global reaction state.
  if (atom.isMobXObservableValue) {
    atom.changeListeners_ ??= [];
    const listeners = atom.changeListeners_;
    listeners.push(changed);
    return () => {
      const index = listeners.indexOf(changed);
      if (index >= 0) listeners.splice(index, 1);
    };
  }
  if (!atom.isMobXComputedValue) {
    // Array contents and collection keys expose a bare Atom. Re-observe
    // only that atom in the host, without evaluating the VM getter again.
    if (!runtime || !atom.reportObserved) return;
    const read = atom.reportObserved.bind(atom);
    if ('Computed' in runtime)
      return observeWithComputed(runtime.Computed, read, changed);
    const tracker = new runtime.Tracker('DevTools atom tracker', () => {
      tracker.track(read);
      changed();
    });
    tracker.track(read);
    return () => tracker.dispose();
  }

  // Track in the host runtime so an unobserved computed stays live while its
  // row is visible. Its setter runs disposal inside a host MobX action.
  const computed = atom as ComputedAtom;
  return observeWithComputed(
    atom.constructor as ComputedTracker,
    () => computed.get(),
    changed,
  );
}

function observeWithComputed(
  HostComputed: ComputedTracker,
  read: () => void,
  changed: () => void,
) {
  let recomputed = false;
  const tracker = new HostComputed({
    name: 'DevTools property tracker',
    keepAlive: true,
    get() {
      recomputed = true;
      try {
        read();
      } catch {
        // The row handles the original getter error on read.
      }
    },
    set() {
      tracker.keepAlive_ = false;
      tracker.suspend_();
    },
  });
  // Invalidation starts before MobX has finished updating the dependency.
  tracker.onBecomeStale_ = () =>
    queueMicrotask(() => {
      if (!tracker.keepAlive_) return;
      // MobX skips the tracking getter when the host comparer reports equality.
      recomputed = false;
      tracker.get();
      if (recomputed) changed();
    });
  tracker.get();
  return () => tracker.set();
}

function getForeignSignal(host: object, key: string) {
  if (Array.isArray(host) || Object.hasOwn(host, $mobx)) return;
  const descriptor = Object.getOwnPropertyDescriptor(host, key);
  if (descriptor && 'value' in descriptor) return;
  const admin = findMobxAdministration(host);
  const HostAtom = getHostAtomConstructor(admin);
  if (!admin || !HostAtom) return;

  // Subscribe before the first read: an unobserved computed can return a
  // different object on every call. The editor must target its live value.
  const atom =
    admin.values_.get(key) ??
    admin.materializeLazyComputed_?.(key) ??
    admin.materializeLazyObservable_?.(key);
  if (!atom?.isMobXComputedValue && !atom?.isMobXObservableValue) return;
  // MobX suspends computeds with an instanceof check. Let their own runtime
  // dispose the subscription even when both bundles share global state.
  if (!atom.isMobXComputedValue && canTrackNatively(HostAtom)) return;

  return foreignAtomSignal(atom);
}

function foreignAtomSignal(atom: MobxAtom, runtime?: GetterRuntime) {
  const cached = foreignSignals.get(atom);
  if (cached) return cached;
  let stop: (() => void) | undefined;
  const signal = createAtom(
    'foreign MobX property',
    () => {
      stop = observeForeignAtom(atom, () => signal.reportChanged(), runtime);
    },
    () => {
      stop?.();
      stop = undefined;
    },
  );
  foreignSignals.set(atom, signal);
  return signal;
}

// Isolated host atoms cannot invalidate the inspector's cached plain rows.
// Refresh these rows once when installing each override. Subsequent reads
// subscribe to the individual override through its local signal.
const getterRows = new WeakMap<object, IAtom>();

export function readPropertyValue(
  host: object,
  key: string,
  observed: boolean,
  vm = false,
) {
  let signal: IAtom | undefined;
  let runtime: GetterRuntime | undefined;
  if (observed) {
    try {
      signal = untracked(() => getForeignSignal(host, key));
      if (
        vm &&
        !signal &&
        !Object.hasOwn(
          Object.getOwnPropertyDescriptor(host, key) ?? {},
          'value',
        ) &&
        !getMobxPropertyAtom(host, key)
      ) {
        let rows = getterRows.get(host);
        if (!rows) {
          rows = createAtom('DevTools plain getter rows');
          getterRows.set(host, rows);
        }
        rows.reportObserved();
        if (isPlainGetter(host, key))
          runtime = untracked(() => getterRuntime(host));
      }
    } catch {
      // A proxy may allow property reads but restrict metadata access.
    }
  }
  // Track the row's normal read in the isolated runtime. This also works
  // when the source row is collapsed. Reuse the existing listener per atom.
  if (runtime?.Atom) return readTrackedGetter(runtime, host, key, true).value;
  if (!signal) return Reflect.get(host, key);
  signal.reportObserved();
  return untracked(() => Reflect.get(host, key));
}

export function isMobxComputedProperty(object: object, key: string) {
  const atom = getMobxPropertyAtom(object, key);
  return !!atom && typeof atom.derivation === 'function';
}

export function hasMobxObject(value: object) {
  return findMobxAdministration(value) != null;
}

// MobX has no public API for overriding a read-only computed. Keep that
// version-sensitive operation here; ordinary writes never use it.
type ComputedAtom = MobxAtom & {
  derivation: () => unknown;
  computeValue_: (track: boolean) => unknown;
  dependenciesState_: number;
  onBecomeStale_: () => void;
  get: () => unknown;
  equals_: (left: unknown, right: unknown) => boolean;
};

type OverrideSignal = {
  observers_: Set<MobxAtom> | null;
  reportObserved(): boolean;
  reportChanged(): void;
};

// MobX puts the type marker on the base prototype. An observer may be a
// subclass with an application-specific constructor or an own accessor.
function mobxConstructor<T>(instance: object, marker: string): T | undefined {
  for (
    let proto = Object.getPrototypeOf(instance);
    proto;
    proto = Object.getPrototypeOf(proto)
  ) {
    if (Object.getOwnPropertyDescriptor(proto, marker)?.value !== true)
      continue;
    const ctor = Object.getOwnPropertyDescriptor(proto, 'constructor')?.value;
    if (
      typeof ctor === 'function' &&
      Object.getOwnPropertyDescriptor(ctor, 'prototype')?.value === proto
    )
      return ctor as T;
  }
}

class UnsupportedRuntimeError extends Error {}

function unsupportedRuntime(): never {
  throw new UnsupportedRuntimeError(
    'Read-only getter (unsupported MobX runtime)',
  );
}

function isPlainGetter(host: object, key: string) {
  for (
    let owner: object | null = host;
    owner && owner !== Object.prototype;
    owner = Object.getPrototypeOf(owner)
  ) {
    const descriptor = Object.getOwnPropertyDescriptor(owner, key);
    if (descriptor)
      return (
        !!descriptor.get &&
        !descriptor.set &&
        !getterOverrides.has(descriptor.get)
      );
  }
  return false;
}

function getterRuntimeSource(
  value: object,
): { anchor: object; atoms: Iterable<MobxAtom> } | undefined {
  if (Array.isArray(value)) {
    // A standalone array has one atom for both reads and observers.
    const atom = foreignArrayAtom(value);
    if (atom) return { anchor: atom, atoms: [atom] };
    return;
  }
  const admin = findMobxAdministration(value);
  if (admin) {
    if (admin.keysAtom_)
      return { anchor: admin.keysAtom_, atoms: admin.values_.values() };
    return;
  }
  // Some pre-minified distributions rename all private tracking fields.
  // Do not mix their dependency layout with the inspector's Reaction.
  for (const symbol of Object.getOwnPropertySymbols(value)) {
    if (symbol.description !== 'mobx administration') continue;
    const candidate = Object.getOwnPropertyDescriptor(value, symbol)?.value;
    if (candidate?.isMobXObservableObjectAdministration) unsupportedRuntime();
  }
}

// A plain getter has no atom of its own. Only use the VM and its immediate
// data fields to locate a compatible runtime. Never evaluate sibling getters.
function* getterRuntimeSources(host: object) {
  const own = getterRuntimeSource(host);
  if (own) yield own;
  for (const key of Reflect.ownKeys(host)) {
    try {
      const value = Object.getOwnPropertyDescriptor(host, key)?.value;
      if (!value || typeof value !== 'object') continue;
      const source = getterRuntimeSource(value);
      if (source) yield source;
    } catch (error) {
      if (error instanceof UnsupportedRuntimeError) throw error;
      // An opaque sibling can forbid metadata access (e.g. ownKeys).
    }
  }
}

type Dependencies = { observing_: MobxAtom[] };
type ComputedTracker = new (
  options: IComputedValueOptions<void>,
) => Dependencies & {
  onBecomeStale_(): void;
  get(): void;
  keepAlive_: boolean;
  suspend_(): void;
  set(): void;
};
type GetterRuntime = { Atom?: HostAtomConstructor } & (
  | { Tracker: typeof Reaction }
  | { Computed: ComputedTracker }
);

// The first edit can detach the last host reaction from the original state.
// Retain only constructors, never the probe or application subscriptions.
const getterRuntimes = new WeakMap<object, GetterRuntime>();

function getterRuntime(host: object): GetterRuntime {
  const cached = getterRuntimes.get(host);
  if (cached) return cached;
  for (const { anchor, atoms } of getterRuntimeSources(host)) {
    const Atom = mobxConstructor<HostAtomConstructor>(anchor, 'isMobXAtom');
    if (!Atom) continue;
    if (canTrackNatively(Atom)) {
      const runtime = { Tracker: Reaction };
      getterRuntimes.set(host, runtime);
      return runtime;
    }
    // Isolated bundles do not share dependency tracking. Borrow a constructor,
    // never run an application's reaction or modify its tracking function.
    // Prefer a Reaction for synchronous array updates. A computed-only
    // host needs to defer re-tracking until invalidation has finished.
    let Computed: ComputedTracker | undefined;
    for (const atom of atoms) {
      if (atom.isMobXComputedValue)
        Computed ??= mobxConstructor<ComputedTracker>(
          atom,
          'isMobXComputedValue',
        );
      for (const observer of atom.observers_ ?? []) {
        const Tracker = mobxConstructor<typeof Reaction>(
          observer,
          'isMobXReaction',
        );
        if (Tracker) return { Atom, Tracker };
        Computed ??= mobxConstructor<ComputedTracker>(
          observer,
          'isMobXComputedValue',
        );
      }
    }
    if (Computed) return { Atom, Computed };
  }
  return { Tracker: Reaction };
}

function trackGetter(runtime: GetterRuntime, read: () => void) {
  if ('Computed' in runtime) {
    const tracker = new runtime.Computed({
      get: read,
      keepAlive: true,
      set() {
        tracker.keepAlive_ = false;
        tracker.suspend_();
      },
    });
    try {
      if (!Array.isArray(tracker.observing_)) unsupportedRuntime();
      tracker.get();
      return tracker.observing_.slice();
    } finally {
      // Dispose in a host action so pending unobservations are flushed.
      tracker.set();
    }
  }
  const tracker = new runtime.Tracker('DevTools getter probe', () => {});
  try {
    const probe = tracker as unknown as Dependencies;
    if (!Array.isArray(probe.observing_)) unsupportedRuntime();
    tracker.track(read);
    return probe.observing_.slice();
  } finally {
    tracker.dispose();
  }
}

function readTrackedGetter(
  runtime: GetterRuntime,
  host: object,
  key: PropertyKey,
  observe = false,
) {
  let value: unknown;
  let failure: { error: unknown } | undefined;
  const dependencies = trackGetter(runtime, () => {
    try {
      value = Reflect.get(host, key);
    } catch (error) {
      failure = { error };
    }
  });
  // Keep failed rows reactive so the next dependency change can restore them.
  if (observe) {
    for (const dep of dependencies) {
      if (
        dep.isMobXObservableValue ||
        dep.isMobXComputedValue ||
        dep.reportObserved
      )
        foreignAtomSignal(dep, runtime).reportObserved();
    }
  }
  if (failure) throw failure.error;
  if (dependencies.length && runtime.Atom) getterRuntimes.set(host, runtime);
  return { value, dependencies };
}

function invertBoolean(value: unknown) {
  if (typeof value !== 'boolean')
    throw new Error('Getter is no longer boolean');
  return !value;
}

type GetterOverride = {
  host: object;
  key: PropertyKey;
  signal: OverrideSignal;
  local?: IAtom;
  value: unknown;
};
const getterOverrides = new WeakMap<Function, GetterOverride>();
const overrideBySignal = new WeakMap<MobxAtom, GetterOverride>();

// Isolated MobX bundles have their own symbol. Its description alone
// cannot distinguish it from a user-defined snapshot key.
function isAdministrationLink(key: PropertyKey, value: unknown) {
  if (typeof key !== 'symbol') return false;
  if (hostMobxSymbols.has(key)) return true;
  return (
    key.description === 'mobx administration' &&
    value !== null &&
    typeof value === 'object' &&
    !!mobxConstructor(value, 'isMobXObservableObjectAdministration')
  );
}

function* snapshotValues(current: object): Generator<unknown> {
  const prototype = Object.getPrototypeOf(current);
  if (prototype === Map.prototype || prototype === Set.prototype) {
    yield* prototype.values.call(current);
  } else if (prototype === Array.prototype) {
    if (isObservableArrayOwner(current)) return;
  } else if (prototype !== null && prototype !== Object.prototype) {
    return;
  }
  for (const key of Reflect.ownKeys(current)) {
    const descriptor = Object.getOwnPropertyDescriptor(current, key);
    if (!descriptor || !('value' in descriptor)) continue;
    if (!isAdministrationLink(key, descriptor.value)) yield descriptor.value;
  }
}

// An alias may point into a cyclic snapshot. Follow data descriptors only,
// so checking ownership never evaluates unrelated getters.
function ownsAlias(root: unknown, alias: unknown): boolean {
  const pending: object[] = [];
  const seen = new Set<object>();
  function visit(value: unknown) {
    if (value === alias) return true;
    if (value && typeof value === 'object' && !seen.has(value)) {
      seen.add(value);
      pending.push(value);
    }
    return false;
  }
  if (visit(root)) return true;
  while (pending.length) {
    const current = pending.pop()!;
    try {
      for (const value of snapshotValues(current))
        if (visit(value)) return true;
    } catch {
      // A sibling proxy may block inspection.
    }
  }
  return false;
}

export function overrideGetterValue(
  host: object,
  key: PropertyKey,
  descriptor: PropertyDescriptor,
  value: unknown,
  toggle: boolean,
) {
  const edit = prepareGetterEdit(host, key, descriptor);
  edit.set(toggle ? invertBoolean(edit.value) : value);
}

// A nested edit needs both the current snapshot and its dependencies.
// Use one tracked read so the two cannot come from different snapshots.
export function prepareGetterEdit(
  host: object,
  key: PropertyKey,
  descriptor: PropertyDescriptor,
) {
  const existing = getterOverrides.get(descriptor.get!);
  if (
    existing?.host === host &&
    existing.key === key &&
    Object.hasOwn(host, key)
  ) {
    return {
      value: existing.value,
      set(value: unknown) {
        if (Object.is(existing.value, value)) return;
        existing.value = value;
        existing.signal.reportChanged();
        existing.local?.reportChanged();
      },
    };
  }
  const runtime = getterRuntime(host);
  const { value, dependencies } = readTrackedGetter(runtime, host, key);
  return {
    value,
    // A stable alias can expose an observable.ref or another pinned getter.
    // Notify only dependencies holding the edited object.
    notifyOwner() {
      for (const dep of dependencies) {
        const owner = overrideBySignal.get(dep);
        if (owner && ownsAlias(owner.value, value)) {
          owner.signal.reportChanged();
          owner.local?.reportChanged();
        } else if (
          dep.isMobXObservableValue &&
          ownsAlias(
            Object.getOwnPropertyDescriptor(dep, 'value_')?.value,
            value,
          )
        )
          dep.reportChanged?.();
      }
    },
    set(next: unknown) {
      installGetterOverride(host, key, descriptor, next, runtime, dependencies);
    },
  };
}

/** Pin only this instance's getter result for its lifetime, including when
 * toggled back. Dependencies are notification hints, never assignment targets.
 * MobX cannot distinguish reads of the getter from direct source reads:
 * on first edit, even source-only autoruns can rerun once. Later edits
 * notify only consumers that subscribed to this specific override. */
function installGetterOverride(
  host: object,
  key: PropertyKey,
  descriptor: PropertyDescriptor,
  value: unknown,
  runtime: GetterRuntime,
  dependencies: MobxAtom[],
) {
  const getter = descriptor.get!;
  if (
    !dependencies.length ||
    dependencies.some(
      (dep) => dep.observers_ !== null && !(dep.observers_ instanceof Set),
    )
  )
    throw new Error('Read-only getter (no trackable MobX dependencies)');

  const createSignal = (name: string) =>
    runtime.Atom
      ? new runtime.Atom(name)
      : (createAtom(name) as unknown as OverrideSignal);
  const bootstrap = createSignal('DevTools getter refresh');
  bootstrap.observers_ = new Set();
  for (const dep of dependencies)
    for (const observer of dep.observers_ ?? [])
      bootstrap.observers_.add(observer);

  const override = {
    host,
    key,
    signal: createSignal('DevTools getter override'),
    local: runtime.Atom ? createAtom('DevTools getter row') : undefined,
    value,
  };
  let verified = false;
  function readOverride(this: object) {
    if (this !== host) return getter.call(this);
    verified = true;
    override.signal.reportObserved();
    override.local?.reportObserved();
    return override.value;
  }
  const original = Object.getOwnPropertyDescriptor(host, key);
  try {
    Object.defineProperty(host, key, {
      get: readOverride,
      enumerable: descriptor.enumerable,
      configurable: true,
    });
    // A proxy may install the descriptor on its target but read with a
    // different receiver. Confirm the override was actually used.
    if (
      Object.getOwnPropertyDescriptor(host, key)?.get !== readOverride ||
      !Object.is(Reflect.get(host, key), value) ||
      !verified
    )
      throw new Error('Read-only getter (override was rejected)');
  } catch (error) {
    // A proxy can apply the definition and then throw during verification.
    // Roll back only if we can still identify our own descriptor.
    try {
      const current = Object.getOwnPropertyDescriptor(host, key);
      if (
        current?.get === readOverride &&
        !current.set &&
        current.configurable &&
        current.enumerable === descriptor.enumerable
      ) {
        if (original) Object.defineProperty(host, key, original);
        else Reflect.deleteProperty(host, key);
      }
    } catch {
      // A proxy can also refuse inspection or rollback.
    }
    throw error;
  }
  getterOverrides.set(readOverride, override);
  overrideBySignal.set(override.signal, override);
  // Separate, short-lived atom: subscribers to sibling getters must not
  // remain subscribed to the override after the initial batched refresh.
  bootstrap.reportChanged();
  if (runtime.Atom) getterRows.get(host)?.reportChanged();
}

const overrides = new WeakMap<
  MobxAtom,
  { signal: OverrideSignal; value: unknown }
>();
const STALE = 2; // MobX 6 IDerivationState.STALE

export function hasPropertyOverride(host: object, key: string): boolean {
  const atom = getMobxPropertyAtom(host, key);
  if (atom && overrides.has(atom)) return true;
  const getter = Object.getOwnPropertyDescriptor(host, key)?.get;
  const override = getter && getterOverrides.get(getter);
  return !!override && override.host === host && override.key === key;
}

export function overrideComputedValue(
  host: object,
  key: string,
  value: unknown,
) {
  const admin = findMobxAdministration(host);
  const atom = admin?.values_.get(key) as ComputedAtom | undefined;
  const HostAtom = getHostAtomConstructor(admin);
  if (
    !atom ||
    !HostAtom ||
    typeof atom.derivation !== 'function' ||
    typeof atom.computeValue_ !== 'function' ||
    typeof atom.onBecomeStale_ !== 'function' ||
    typeof atom.dependenciesState_ !== 'number'
  ) {
    throw new Error(
      `Cannot override computed property "${key}": unsupported MobX administration`,
    );
  }

  runInAction(() => {
    const existing = overrides.get(atom);
    if (existing) {
      existing.value = value;
      existing.signal.reportChanged();
      return;
    }
    // The host must batch invalidation of *all* consumers, even when its
    // MobX state is isolated from the inspector's runInAction.
    const signal = new HostAtom('DevTools computed override');
    const override = { signal, value };
    const readOverride = () => {
      signal.reportObserved();
      return override.value;
    };
    // Stage 3 @computed uses the original derivation's identity to distinguish
    // the decorated getter from super getters. Only substitute the source
    // while MobX evaluates it, keeping native tracking and equality checks.
    const compute = atom.computeValue_;
    atom.computeValue_ = (track) => {
      const original = atom.derivation;
      atom.derivation = readOverride;
      try {
        return compute.call(atom, track);
      } finally {
        atom.derivation = original;
      }
    };
    overrides.set(atom, override);
    // Bootstrap the first notification on the new signal. Subsequent reads
    // let MobX maintain this dependency through suspension and re-observation.
    signal.observers_ ??= new Set();
    signal.observers_.add(atom);
    signal.reportChanged();
  });
}

function invalidateComputed(atom: ComputedAtom) {
  atom.dependenciesState_ = STALE;
  // Let MobX schedule downstream work, respect equality comparers and update
  // dependencies during the next normal read. Never execute reactions here.
  atom.onBecomeStale_();
}

/** Explicit in-place refresh must pass the identity comparison on the owner.
 * Recompute only this computed through MobX's normal get(), never run reactions. */
function refreshComputedOwner(atom: ComputedAtom) {
  const equals = atom.equals_;
  atom.equals_ = () => false;
  try {
    invalidateComputed(atom);
    try {
      atom.get();
    } catch {
      /* The computed retains its normal cached getter error. */
    }
  } finally {
    atom.equals_ = equals;
  }
}

const foreignArrayAtoms = new WeakMap<object, { reportChanged(): void }>();

function foreignArrayAtom(value: object) {
  if (!Array.isArray(value)) return undefined;
  const cached = foreignArrayAtoms.get(value);
  if (cached) return cached;
  // Each MobX bundle owns a different administration symbol. The public
  // isObservableArray/getAtom helpers only recognize their own symbol.
  for (const symbol of Object.getOwnPropertySymbols(value)) {
    const admin = Object.getOwnPropertyDescriptor(value, symbol)?.value as
      | {
          isMobXObservableArrayAdministration?: boolean;
          atom_?: { reportChanged?: () => void };
        }
      | undefined;
    if (
      admin?.isMobXObservableArrayAdministration &&
      typeof admin.atom_?.reportChanged === 'function'
    ) {
      const atom = admin.atom_ as { reportChanged(): void };
      foreignArrayAtoms.set(value, atom);
      return atom;
    }
  }
  return undefined;
}

export function isObservableArrayOwner(value: object) {
  return isObservableArray(value) || foreignArrayAtom(value) != null;
}

export function propertyWriteNotifies(host: object, key: PropertyKey) {
  return (
    isObservableArrayOwner(host) ||
    (typeof key === 'string' && getMobxPropertyAtom(host, key) != null)
  );
}

/** Notify the nearest observable owner after an in-place edit of plain data. */
export function notifyPropertyOwner(host: object, key?: string): boolean {
  const atom = key == null ? undefined : getMobxPropertyAtom(host, key);
  if (atom) {
    if (typeof atom.derivation === 'function')
      refreshComputedOwner(atom as ComputedAtom);
    else atom.reportChanged?.();
    return true;
  }
  const arrayAtom = foreignArrayAtom(host);
  if (arrayAtom) {
    arrayAtom.reportChanged();
    return true;
  }
  try {
    // Public getAtom supports arrays and sets; map values require their key.
    const collectionAtom = getAtom(host);
    if (
      'reportChanged' in collectionAtom &&
      typeof collectionAtom.reportChanged === 'function'
    ) {
      collectionAtom.reportChanged();
      return true;
    }
  } catch {
    // A plain object has no atom. Its ancestor may be an observable.ref field.
  }
  return false;
}

/** A shallow ObservableMap value can contain plain, directly edited data. */
export function notifyMapEntryOwner(map: object, key: unknown): boolean {
  if (isMobxObservableMap(map)) {
    // Public getAtom(map, undefined) selects the keys atom, not the undefined
    // entry. Read the existing value atom; this also supports foreign symbols.
    const data = Object.getOwnPropertyDescriptor(map, 'data_')?.value;
    const valueAtom =
      data instanceof Map ? (data.get(key) as MobxAtom | undefined) : undefined;
    if (typeof valueAtom?.reportChanged === 'function') {
      valueAtom.reportChanged();
      return true;
    }
  }
  try {
    const atom = getAtom(map, key as string);
    if ('reportChanged' in atom && typeof atom.reportChanged === 'function') {
      atom.reportChanged();
      return true;
    }
  } catch {
    // A native Map may instead be held by an observable.ref ancestor.
  }
  return false;
}
