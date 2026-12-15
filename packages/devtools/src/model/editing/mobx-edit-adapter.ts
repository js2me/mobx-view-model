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
  reportChanged?: () => void;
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

function observeForeignAtom(atom: MobxAtom, changed: () => void) {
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
  if (!atom.isMobXComputedValue) return;

  // Track in the host runtime so an unobserved computed stays live while its
  // row is visible. Its setter runs disposal inside a host MobX action.
  const computed = atom as ComputedAtom;
  const HostComputed = atom.constructor as new (
    options: IComputedValueOptions<void>,
  ) => ComputedAtom & { keepAlive_: boolean; suspend_(): void; set(): void };
  let recomputed = false;
  const tracker = new HostComputed({
    name: 'DevTools property tracker',
    keepAlive: true,
    get() {
      recomputed = true;
      try {
        computed.get();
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

  const cached = foreignSignals.get(atom);
  if (cached) return cached;
  let stop: (() => void) | undefined;
  const signal = createAtom(
    'foreign MobX property',
    () => {
      stop = observeForeignAtom(atom, () => signal.reportChanged());
    },
    () => {
      stop?.();
      stop = undefined;
    },
  );
  foreignSignals.set(atom, signal);
  return signal;
}

export function readPropertyValue(
  host: object,
  key: string,
  observed: boolean,
) {
  let signal: IAtom | undefined;
  if (observed) {
    try {
      signal = untracked(() => getForeignSignal(host, key));
    } catch {
      // A proxy may allow property reads but restrict metadata access.
    }
  }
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
  observers_: Set<ComputedAtom> | null;
  reportObserved(): boolean;
  reportChanged(): void;
};
const overrides = new WeakMap<
  ComputedAtom,
  { signal: OverrideSignal; value: unknown }
>();
const STALE = 2; // MobX 6 IDerivationState.STALE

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
