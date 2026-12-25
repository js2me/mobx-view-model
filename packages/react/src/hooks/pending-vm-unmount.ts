import type {
  AnyViewModel,
  AnyViewModelSimple,
  ViewModelStore,
} from 'mobx-view-model';
import { runInAction } from 'mobx';
import { useInsertionEffect } from 'react';

type VmInstance = AnyViewModel | AnyViewModelSimple;

type Ownership = { count: number; store?: ViewModelStore; id?: string; committed: boolean };
const owners = new WeakMap<VmInstance, Ownership>();

export function releaseVm(vm: VmInstance): void {
  const ownership = owners.get(vm);
  if (!ownership || --ownership.count > 0) return;
  owners.delete(vm);
  const { store, id } = ownership;
  // A replacement can claim one of several keys held by a shared factory VM.
  runInAction(() => {
    if (store && (id == null || store.get(id) === vm || store.getAll(vm.constructor).includes(vm))) {
      store.unmount(vm);
    } else {
      vm.unmount?.();
    }
  });
}

// An unrelated commit tells us nothing about the fate of a pending render.
// Without GC notifications give concurrent work a grace period, as in mobx-react-lite.
const timers = typeof FinalizationRegistry === 'function'
  ? null
  : new WeakMap<object, ReturnType<typeof setTimeout> | null>();

const pendingOwners: Pick<FinalizationRegistry<VmInstance>, 'register' | 'unregister'> = timers ? {
  register(owner: object, vm: VmInstance) {
    timers.set(owner, setTimeout(() => {
      timers.delete(owner);
      releaseVm(vm);
    }, 10_000));
  },
  unregister(owner: object) {
    const timer = timers.get(owner);
    if (timer != null) clearTimeout(timer);
    return timers.delete(owner);
  },
} : /* @__PURE__ */ new FinalizationRegistry<VmInstance>(releaseVm);

// Activity commits insertion effects even when it defers layout effects.
// Stop the fallback clock until the layout effect takes over or React deletes
// the hidden subtree. Never run user cleanup inside an insertion effect.
export const usePendingOwner = timers
  ? function useTimedOwner(owner: object, vm: VmInstance) {
      useInsertionEffect(() => {
        const timer = timers.get(owner);
        if (timer == null) return;
        clearTimeout(timer);
        timers.set(owner, null);
        return () => {
          if (timers.delete(owner)) setTimeout(releaseVm, 0, vm);
        };
      }, [owner, vm]);
    }
  : () => {};

function retainVm(vm: VmInstance) {
  let ownership = owners.get(vm);
  if (!ownership) {
    ownership = { count: 0, committed: false };
    owners.set(vm, ownership);
  }
  ownership.count++;
  return ownership;
}

/** Returns true only for the first commit, even with several pending renders. */
export function acquireVm(vm: VmInstance, store: ViewModelStore | null, pendingOwner?: object, id?: string): boolean {
  const ownership = !store && pendingOwner && pendingOwners.unregister(pendingOwner)
    ? owners.get(vm)!
    : retainVm(vm);
  if (store) {
    ownership.store = store;
    ownership.id = id ?? vm.id;
  }
  if (ownership.committed) return false;
  ownership.committed = true;
  return true;
}

/** A factory may return a shared instance. Only its first owner may initialize it. */
export function registerUnconfirmed(vm: VmInstance, owner: object): boolean {
  const ownership = retainVm(vm);
  pendingOwners.register(owner, vm, owner);
  return ownership.count === 1;
}
