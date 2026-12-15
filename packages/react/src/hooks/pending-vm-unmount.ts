import type {
  AnyViewModel,
  AnyViewModelSimple,
  ViewModelStore,
} from 'mobx-view-model';
import { runInAction } from 'mobx';
import { useInsertionEffect } from 'react';

type VmInstance = AnyViewModel | AnyViewModelSimple;

type Ownership = { count: number; store: ViewModelStore | null };
const owners = new WeakMap<VmInstance, Ownership>();

export function releaseVm(vm: VmInstance): void {
  const ownership = owners.get(vm);
  if (!ownership || --ownership.count > 0) return;
  owners.delete(vm);
  const { store } = ownership;
  // The store may already have replaced this ID with a different instance.
  runInAction(() => {
    if (store && (vm.id == null || store.get(vm.id) === vm)) store.unmount(vm);
    else vm.unmount?.();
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
} : new FinalizationRegistry<VmInstance>(releaseVm);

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

export function acquireVm(vm: VmInstance, store: ViewModelStore | null, pendingOwner?: object): void {
  // Transfer this render's existing ownership to its commit effect.
  if (pendingOwner && pendingOwners.unregister(pendingOwner)) return;
  const ownership = owners.get(vm);
  if (ownership) {
    ownership.count++;
    if (store) ownership.store = store;
  } else {
    owners.set(vm, { count: 1, store });
  }
}

export function registerUnconfirmed(vm: VmInstance, owner: object): void {
  acquireVm(vm, null);
  pendingOwners.register(owner, vm, owner);
}
