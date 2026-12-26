import { ViewModelStoreBase, type ViewModelSimple } from 'mobx-view-model';
import { expect, test, vi } from 'vitest';
import { acquireVm, releaseVm } from './pending-vm-unmount.js';

class SimpleVM implements ViewModelSimple {
  id = 'shared';
  unmount = vi.fn();
}

test('without FinalizationRegistry only abandoned owners expire', async () => {
  vi.stubGlobal('FinalizationRegistry', undefined);
  vi.useFakeTimers();
  vi.resetModules();
  try {
    const pending = await import('./pending-vm-unmount.js');
    const orphan = new SimpleVM();
    const shared = new SimpleVM();
    const committed = {};
    pending.registerUnconfirmed(orphan, {});
    pending.registerUnconfirmed(shared, {});
    pending.registerUnconfirmed(shared, committed);
    pending.acquireVm(shared, null, committed);

    // A concurrent render can yield between tasks before its first commit.
    vi.advanceTimersByTime(0);
    expect(orphan.unmount).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(orphan.unmount).toHaveBeenCalledTimes(1);
    expect(shared.unmount).not.toHaveBeenCalled();
    pending.releaseVm(shared);
    expect(shared.unmount).toHaveBeenCalledTimes(1);

    const owner = {};
    pending.registerUnconfirmed(shared, owner);
    pending.acquireVm(shared, null, owner);
    expect(vi.getTimerCount()).toBe(0);
    pending.releaseVm(shared);
    expect(shared.unmount).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  }
});

test('abandoned and committed renders each release only their own reference', async () => {
  // Deliver collection notifications deterministically instead of waiting for GC.
  let finalize!: (vm: SimpleVM) => void;
  const unregister = vi.fn(() => true);
  const register = vi.fn();
  vi.stubGlobal('FinalizationRegistry', class {
    constructor(callback: typeof finalize) { finalize = callback; }
    register = register;
    unregister = unregister;
  });
  vi.resetModules();
  try {
    const pending = await import('./pending-vm-unmount.js');
    const vm = new SimpleVM();
    const hidden = {};
    pending.registerUnconfirmed(vm, {});
    pending.registerUnconfirmed(vm, hidden);
    expect(register).toHaveBeenCalledWith(hidden, vm, hidden);
    finalize(vm);
    expect(vm.unmount).not.toHaveBeenCalled();
    pending.acquireVm(vm, null, hidden);
    expect(unregister).toHaveBeenCalledWith(hidden);
    pending.releaseVm(vm);
    expect(vm.unmount).toHaveBeenCalledTimes(1);

    // The committed store owner leaves while a second render is still pending.
    const store = new ViewModelStoreBase();
    const shared = store.define({ id: 'shared', VM: SimpleVM, payload: {} });
    pending.acquireVm(shared, store);
    pending.registerUnconfirmed(shared, {});
    pending.releaseVm(shared);
    expect(shared.unmount).not.toHaveBeenCalled();
    finalize(shared);
    expect(shared.unmount).toHaveBeenCalledTimes(1);
    expect(store.get('shared')).toBeNull();

    const orphan = new SimpleVM();
    pending.registerUnconfirmed(orphan, {});
    finalize(orphan);
    expect(orphan.unmount).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
    vi.resetModules();
  }
});

test('only the last committed owner unmounts a VM and preserves its replacement', () => {
  const store = new ViewModelStoreBase();
  const vm = store.define({ id: 'shared', VM: SimpleVM, payload: {} });
  acquireVm(vm, store);
  acquireVm(vm, store);
  releaseVm(vm);
  expect(vm.unmount).not.toHaveBeenCalled();
  const replacement = new SimpleVM();
  store.connect(replacement, { id: 'shared', VM: SimpleVM, payload: {} });
  releaseVm(vm);
  releaseVm(vm);
  expect(vm.unmount).toHaveBeenCalledTimes(1);
  expect(store.get('shared')).toBe(replacement);
});

test('releases remaining keys if the last acquired store key was replaced', () => {
  const store = new ViewModelStoreBase();
  const vm = new SimpleVM();
  for (const id of ['first', 'second']) {
    store.connect(vm, { id, VM: SimpleVM, payload: {} });
    acquireVm(vm, store, undefined, id);
  }
  class Replacement { id = 'second'; }
  const replacement = new Replacement();
  store.connect(replacement, { id: 'second', VM: Replacement, payload: {} });
  releaseVm(vm);
  expect(store.get('first')).toBe(vm);
  releaseVm(vm);
  expect(vm.unmount).toHaveBeenCalledTimes(1);
  expect(store.get('first')).toBeNull();
  expect(store.get(SimpleVM)).toBeNull();
  expect(store.get(Replacement)).toBe(replacement);
});
