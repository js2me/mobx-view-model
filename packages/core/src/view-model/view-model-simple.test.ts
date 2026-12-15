import { describe, expect, it, vi } from 'vitest';
import type { ViewModelInitConfig } from './index.js';
import { ViewModelStoreBaseMock } from './view-model.store.base.test.js';
import type { ViewModelSimple } from './view-model-simple.js';

class ViewModelSimpleImpl implements ViewModelSimple<{ test: number }> {
  spies = {
    mount: vi.fn(),
    init: vi.fn(),
    setPayload: vi.fn(),
    unmount: vi.fn(),
  };

  id: string;

  constructor(id: string = '1') {
    this.id = id;
  }

  init(config: ViewModelInitConfig<this>): void {
    this.spies.init(config);
  }

  mount(): void {
    this.spies.mount();
  }

  setPayload(payload: { test: number }): void {
    this.spies.setPayload(payload);
  }

  unmount(): void {
    this.spies.unmount();
  }
}

describe('ViewModelSimple', () => {
  it('create instance', () => {
    const vm = new ViewModelSimpleImpl();
    expect(vm).toBeDefined();
  });

  it('has id (user defined)', () => {
    const vm = new ViewModelSimpleImpl();
    expect(vm.id).toBe('1');
  });

  describe('work with vm store', () => {
    it('clears the class index and all keys when cleanup throws', () => {
      const store = new ViewModelStoreBaseMock();
      const vm = new ViewModelSimpleImpl('own');
      for (const id of ['own', 'alias']) {
        store.connect(vm, { id, VM: ViewModelSimpleImpl, payload: { test: 1 } });
      }
      vm.spies.unmount.mockImplementation(() => { throw new Error('cleanup failed'); });
      expect(() => store.unmount(vm)).toThrow('cleanup failed');
      expect(store.getIds(ViewModelSimpleImpl)).toEqual([]);
      expect(store._viewModels.size).toBe(0);
    });

    it('releases all store keys even when the instance ID is registered last', () => {
      const store = new ViewModelStoreBaseMock();
      const vm = new ViewModelSimpleImpl('own');
      const connect = (id: string) => store.connect(vm, { id, VM: ViewModelSimpleImpl, payload: { test: 1 } });
      connect('first');
      connect('second');
      connect('own');
      expect(store.getIds(ViewModelSimpleImpl)).toEqual(['first', 'second', 'own']);
      store.unmount(vm);
      expect(vm.spies.unmount).toHaveBeenCalledTimes(1);
      expect(store.getIds(ViewModelSimpleImpl)).toEqual([]);
      expect(store._viewModels.size).toBe(0);
    });

    it('moves the class index on replacement and preserves the other keys', () => {
      const store = new ViewModelStoreBaseMock();
      class Other { id = 'other'; }
      const vm = new ViewModelSimpleImpl('own');
      const config = { VM: ViewModelSimpleImpl, payload: { test: 1 } };
      store.connect(vm, { ...config, id: 'first' });
      store.connect(vm, { ...config, id: 'second' });
      const next = store.create({ id: 'second', VM: Other, payload: {} });
      store.connect(next, { id: 'second', VM: Other, payload: {} });
      expect(store.getIds(ViewModelSimpleImpl)).toEqual(['first']);
      expect(store.get(ViewModelSimpleImpl)).toBe(vm);
      store.unmount(vm);
      expect(store.getIds(ViewModelSimpleImpl)).toEqual([]);
      expect(store.get(Other)).toBe(next);
      expect(store.get('second')).toBe(next);
      store.unmount(next);
      expect(store._viewModels.size).toBe(0);
    });

    it('indexes a custom factory instance by registration key without changing its ID', () => {
      const vmStore = new ViewModelStoreBaseMock();
      const vm = vmStore.define({
        id: 'store-key',
        VM: ViewModelSimpleImpl,
        payload: { test: 1 },
        factory: () => new ViewModelSimpleImpl('custom-id'),
      });

      expect(vm.id).toBe('custom-id');
      expect(vmStore.get(ViewModelSimpleImpl)).toBe(vm);
      expect(vmStore.getIds(ViewModelSimpleImpl)).toEqual(['store-key']);
      vmStore.unmount(vm);
      expect(vmStore.get('store-key')).toBeNull();
      expect(vmStore.getIds(ViewModelSimpleImpl)).toEqual([]);
    });

    it('keeps a replacement connected during the previous instance’s cleanup', () => {
      const vmStore = new ViewModelStoreBaseMock();
      const config = { id: 'page', VM: ViewModelSimpleImpl, payload: { test: 1 } };
      const first = vmStore.define(config);
      const replacement = new ViewModelSimpleImpl('next');
      first.spies.unmount.mockImplementation(() => vmStore.connect(replacement, config));
      vmStore.unmount(first);
      expect(vmStore.get('page')).toBe(replacement);
      expect(vmStore.get(ViewModelSimpleImpl)).toBe(replacement);
      vmStore.unmount(replacement);
      expect(vmStore.getIds(ViewModelSimpleImpl)).toEqual([]);
    });

    it('assigns the generated id to a simple VM without an id', () => {
      class IdlessSimpleVM implements ViewModelSimple {
        id?: string;
      }

      const vmStore = new ViewModelStoreBaseMock();
      const vm = vmStore.define({ id: 'generated', VM: IdlessSimpleVM, payload: {} });

      expect(vm.id).toBe('generated');
      expect(vmStore.get(IdlessSimpleVM)).toBe(vm);

      vmStore.unmount(vm);
      expect(vmStore.get('generated')).toBeNull();
      expect(vmStore.get(IdlessSimpleVM)).toBeNull();
    });

    it('should call init on connect/define', () => {
      const vmStore = new ViewModelStoreBaseMock();
      const vm = vmStore.define({
        id: '1',
        VM: ViewModelSimpleImpl,
        payload: { test: 1 },
        factory: () => new ViewModelSimpleImpl('1'),
      });

      expect(vm.spies.init).toBeCalledTimes(1);
      expect(vm.spies.init.mock.calls[0]![0].viewModels).toBe(vmStore);
    });

    it('should register simple vm via define', () => {
      const vmStore = new ViewModelStoreBaseMock();
      const vm1 = vmStore.define({
        id: '1',
        VM: ViewModelSimpleImpl,
        payload: { test: 1 },
        factory: () => new ViewModelSimpleImpl('1'),
      });
      const vm2 = vmStore.define({
        id: '2',
        VM: ViewModelSimpleImpl,
        payload: { test: 2 },
        factory: () => new ViewModelSimpleImpl('2'),
      });

      expect([...vmStore._viewModels.values()]).toHaveLength(2);
      expect([...vmStore._linkedAnchorVMClasses.values()]).toHaveLength(0);
      expect([...vmStore._viewModelIdsByClasses.values()]).toHaveLength(1);
      expect(vmStore.get('1')).toBe(vm1);
      expect(vmStore.get('2')).toBe(vm2);
    });

    it('should remove simple vm via unmount', () => {
      const vmStore = new ViewModelStoreBaseMock();
      const vm1 = vmStore.define({
        id: '1',
        VM: ViewModelSimpleImpl,
        payload: { test: 1 },
        factory: () => new ViewModelSimpleImpl('1'),
      });
      const vm2 = vmStore.define({
        id: '2',
        VM: ViewModelSimpleImpl,
        payload: { test: 2 },
        factory: () => new ViewModelSimpleImpl('2'),
      });

      vmStore.unmount(vm1);
      vmStore.unmount(vm2);

      expect(vm1.spies.unmount).toBeCalledTimes(1);
      expect(vm2.spies.unmount).toBeCalledTimes(1);
      expect([...vmStore._viewModels.values()]).toHaveLength(0);
      expect([...vmStore._linkedAnchorVMClasses.values()]).toHaveLength(0);
      expect([...vmStore._viewModelIdsByClasses.values()]).toHaveLength(0);
    });

    it('should be found by .get() and id', () => {
      const vmStore = new ViewModelStoreBaseMock();
      const vm = vmStore.define({
        id: '1000',
        VM: ViewModelSimpleImpl,
        payload: { test: 1 },
        factory: () => new ViewModelSimpleImpl('1000'),
      });

      expect(vmStore.get('1000')).toBe(vm);
    });

    it('should be found by .get() and class ref', () => {
      const vmStore = new ViewModelStoreBaseMock();
      const vm = vmStore.define({
        id: '1000',
        VM: ViewModelSimpleImpl,
        payload: { test: 1 },
        factory: () => new ViewModelSimpleImpl('1000'),
      });

      expect(vmStore.get(ViewModelSimpleImpl)).toBe(vm);
    });
  });
});
