import { autorun, runInAction } from 'mobx';
import type { Mock } from 'vitest';
import { describe, expect, it, vi } from 'vitest';

import type { Maybe } from 'yummies/types';
import type { ViewModelsConfig } from '../config/types.js';
import { isViewModel } from '../utils/typeguards.js';
import { ViewModelBaseMock } from './view-model.base.test.js';
import { ViewModelStoreBase } from './view-model.store.base.js';
import type {
  ViewModelGenerateIdConfig,
  ViewModelLookup,
} from './view-model.store.types.js';
import type {
  AnyViewModel,
  AnyViewModelSimple,
} from './view-model.types.js';

export class ViewModelStoreBaseMock extends ViewModelStoreBase {
  spies: {
    generateId: Mock<
      (config: ViewModelGenerateIdConfig<AnyViewModel | AnyViewModelSimple>) => string
    >;
    get: Mock<
      (
        vmLookup: Maybe<ViewModelLookup<AnyViewModel | AnyViewModelSimple>>,
      ) => AnyViewModel | AnyViewModelSimple | null
    >;
  } = {
    generateId: vi.fn(),
    get: vi.fn(),
  };

  get _viewModels() {
    return this.viewModels;
  }
  get _linkedAnchorVMClasses() {
    return this.linkedAnchorVMClasses;
  }
  get _viewModelIdsByClasses() {
    return this.viewModelIdsByClasses;
  }

  generateId<VM extends AnyViewModel | AnyViewModelSimple>(
    config: ViewModelGenerateIdConfig<VM>,
  ): string {
    const result = super.generateId(config);
    this.spies.generateId.mockReturnValue(result)(config as any);
    return result;
  }

  get<T extends AnyViewModel | AnyViewModelSimple>(
    vmLookup: Maybe<ViewModelLookup<T>>,
  ): T | null {
    const result = super.get<T>(vmLookup);
    this.spies.get.mockReturnValue(result)(vmLookup);
    return result;
  }
}

describe('ViewModelStoreBase', () => {
  it('has clean method', () => {
    const vmStore = new ViewModelStoreBaseMock();
    expect(vmStore.clean).toBeDefined();
  });

  it('has define / create / unmount methods', () => {
    const vmStore = new ViewModelStoreBaseMock();
    expect(vmStore.define).toBeDefined();
    expect(vmStore.create).toBeDefined();
    expect(vmStore.unmount).toBeDefined();
  });

  it('create instance', () => {
    const vmStore = new ViewModelStoreBaseMock();
    expect(vmStore).toBeDefined();
  });

  it('define registers and returns the view model', () => {
    const vmStore = new ViewModelStoreBaseMock();
    const vm = vmStore.define({
      id: '1',
      VM: ViewModelBaseMock,
      payload: {},
    });

    expect(vmStore.get('1')).toBe(vm);
    expect(vm.id).toBe('1');
  });

  it('define calls init for ViewModelBase', () => {
    const vmStore = new ViewModelStoreBaseMock();
    const vm = vmStore.define({
      id: '1',
      VM: ViewModelBaseMock,
      payload: {},
    });

    expect(vm.spies.init).toBeCalledTimes(1);
    expect(vm.spies.init.mock.calls[0]![0]).toMatchObject({
      id: '1',
      viewModels: vmStore,
    });
  });

  it('define returns existing instance for the same id', () => {
    const vmStore = new ViewModelStoreBaseMock();
    const first = vmStore.define({
      id: 'shared',
      VM: ViewModelBaseMock,
      payload: {},
    });
    const second = vmStore.define({
      id: 'shared',
      VM: ViewModelBaseMock,
      payload: {},
    });

    expect(second).toBe(first);
    expect([...vmStore._viewModels.values()]).toHaveLength(1);
  });

  it('unmount unmounts and removes the view model', () => {
    const vmStore = new ViewModelStoreBaseMock();
    const vm = vmStore.define({
      id: '1',
      VM: ViewModelBaseMock,
      payload: {},
    });
    vm.mount();

    vmStore.unmount(vm);

    expect(vmStore.get('1')).toBe(null);
    expect(vm.isMounted).toBe(false);
  });

  it('removes class IDs in place and keeps observable snapshots in registration order', () => {
    const store = new ViewModelStoreBaseMock();
    const [first, middle, last] = ['a', 'b', 'c'].map(id =>
      store.define({ id, VM: ViewModelBaseMock, payload: {} }),
    );
    const index = store._viewModelIdsByClasses.get(ViewModelBaseMock);
    const snapshots: string[][] = [];
    const dispose = autorun(() => { snapshots.push(store.getIds(ViewModelBaseMock)); });
    try {
      runInAction(() => store.unmount(middle!));
      expect(store._viewModelIdsByClasses.get(ViewModelBaseMock)).toBe(index);
      expect(store.getAll(ViewModelBaseMock)).toEqual([first, last]);
      runInAction(() => store.unmount(last!));
      runInAction(() => store.unmount(first!));
      expect(snapshots).toEqual([['a', 'b', 'c'], ['a', 'c'], ['a'], []]);
    } finally {
      dispose();
    }
  });

  it('keeps single lookups reactive without copying or rescanning the class index', () => {
    class Row { id?: string; }
    const store = new ViewModelStoreBaseMock();
    const anchor = {};
    const config = { VM: Row, anchors: [anchor], payload: {} };
    const first = store.define({ ...config, id: 'a' });
    const index = store._viewModelIdsByClasses.get(Row)!;
    const scans: PropertyKey[] = [];
    store._viewModelIdsByClasses.set(Row, new Proxy(index, {
      get(target, key) {
        if (key === 'includes' || key === 'slice' || key === Symbol.iterator) scans.push(key);
        return Reflect.get(target, key);
      },
    }));
    const seen: (string | null)[] = [];
    const dispose = autorun(() => { seen.push(store.getId(anchor)); });
    try {
      const second = runInAction(() => store.define({ ...config, id: 'b' }));
      expect(store.get(Row)).toBe(second);
      expect(store.get('b')).toBe(second);
      expect(store.has(anchor)).toBe(true);
      expect(scans).toEqual([]);
      runInAction(() => store.connect(first, { ...config, id: 'a' }));
      const snapshot = store.getIds(anchor);
      expect(scans.length).toBeGreaterThan(0);
      expect(snapshot).toEqual(['a', 'b']);
      snapshot.pop();
      expect(store.get(anchor)).toBe(second);
      runInAction(() => store.unmount(second));
      runInAction(() => store.unmount(first));
      expect(seen).toEqual(['a', 'b', 'a', null]);
    } finally {
      dispose();
    }
  });

  it('honors custom getIds ordering for single lookups', () => {
    class FirstStore extends ViewModelStoreBase {
      override getIds<T extends AnyViewModel | AnyViewModelSimple>(
        lookup: Maybe<ViewModelLookup<T>>,
      ) {
        return super.getIds(lookup).reverse();
      }
    }
    const store = new FirstStore();
    const first = store.define({ id: 'a', VM: ViewModelBaseMock, payload: {} });
    store.define({ id: 'b', VM: ViewModelBaseMock, payload: {} });
    expect(store.get(ViewModelBaseMock)).toBe(first);
  });

  it('re-define after unmount creates a fresh instance', () => {
    const vmStore = new ViewModelStoreBaseMock();
    const first = vmStore.define({
      id: 'demo',
      VM: ViewModelBaseMock,
      payload: {},
    });
    first.mount();
    expect(first.spies.willMount).toHaveBeenCalledTimes(1);

    vmStore.unmount(first);
    expect(vmStore.get('demo')).toBe(null);

    const second = vmStore.define({
      id: 'demo',
      VM: ViewModelBaseMock,
      payload: {},
    });
    second.mount();

    expect(second).not.toBe(first);
    expect(second.spies.willMount).toHaveBeenCalledTimes(1);
    expect(vmStore.get('demo')).toBe(second);
  });

  it('can count mounted view models from the store entries', () => {
    const vmStore = new ViewModelStoreBaseMock();
    const a = vmStore.define({ id: '1', VM: ViewModelBaseMock, payload: {} });
    const b = vmStore.define({ id: '2', VM: ViewModelBaseMock, payload: {} });
    const c = vmStore.define({ id: '3', VM: ViewModelBaseMock, payload: {} });

    const countMountedViewModels = () =>
      [...vmStore._viewModels.values()].filter(
        (vm) => !isViewModel(vm) || vm.isMounted,
      ).length;

    expect(countMountedViewModels()).toBe(0);

    a.mount();
    b.mount();
    expect(countMountedViewModels()).toBe(2);

    c.mount();
    expect(countMountedViewModels()).toBe(3);
  });

  it('parentViewModel is available via constructor params', () => {
    class VMParent extends ViewModelBaseMock {}
    class VMChild extends ViewModelBaseMock<any, VMParent> {}

    const vmStore = new ViewModelStoreBaseMock();
    const parentVM = vmStore.define({
      id: 'parent',
      VM: VMParent,
      payload: {},
    }) as VMParent;

    const childVM = vmStore.define({
      id: 'child',
      VM: VMChild,
      payload: {},
      parentViewModel: parentVM,
      viewModels: vmStore,
    }) as VMChild;

    expect(childVM.parentViewModel).toBe(parentVM);
    expect(childVM.parentViewModel.id).toBe('parent');
  });

  it('able to get access to view model by id', () => {
    const vmStore = new ViewModelStoreBaseMock();
    const vm = vmStore.define({
      id: 'by-id',
      VM: ViewModelBaseMock,
      payload: {},
    });

    expect(vmStore.get(vm.id)).toBe(vm);
  });

  it('able to get access to view model by Class', () => {
    const vmStore = new ViewModelStoreBaseMock();

    class MyVM extends ViewModelBaseMock {}
    const vm = vmStore.define({ id: 'cls', VM: MyVM, payload: {} });

    expect(vmStore.get(MyVM)).toBe(vm);
  });

  it('able to get instance id by id (getId method)', () => {
    const vmStore = new ViewModelStoreBaseMock();
    const vm = vmStore.define({
      id: 'get-id',
      VM: ViewModelBaseMock,
      payload: {},
    });

    expect(vmStore.getId(vm.id)).toBe(vm.id);
  });

  it('able to get instance id by Class (getId method)', () => {
    const vmStore = new ViewModelStoreBaseMock();

    class MyVM extends ViewModelBaseMock {}
    const vm = vmStore.define({ id: 'get-cls', VM: MyVM, payload: {} });

    expect(vmStore.getId(MyVM)).toBe(vm.id);
  });

  it('bug with overriding observable after create second store', () => {
    new ViewModelStoreBase({
      vmConfig: {
        observable: {
          viewModelStores: { useDecorators: false },
          viewModels: { useDecorators: false },
        },
      },
    });
    const vmStore2 = new ViewModelStoreBaseMock();

    const vmConfig = (vmStore2 as any).vmConfig as ViewModelsConfig;

    expect(vmConfig.observable.viewModelStores.useDecorators).toBe(true);
    expect(vmConfig.observable.viewModels.useDecorators).toBe(true);
  });

});
