import { ViewModelBase, ViewModelStoreBase } from 'mobx-view-model';
import { expect, it, vi } from 'vitest';
import { defineComponent, h, isVNode, nextTick, ref } from 'vue';
import {
  ActiveViewModelProvider,
  OnlyViewModel,
  useCreateViewModel,
  useViewModel,
  ViewModelsProvider,
  withPropsViewModel,
  withViewModel,
} from './index.js';
import { mount } from './test-utils.fixture.js';

it('supports direct calls to both connected views and providers across updates', async () => {
  const store = new ViewModelStoreBase();
  const parent = new ViewModelBase({ id: 'root', payload: {} });
  const count = ref(1);
  const destroy = vi.fn();
  class VM extends ViewModelBase<{ count: number }, typeof parent> {
    protected willUnmount() {
      destroy();
    }
  }
  class DirectVM extends VM {}
  const Page = withViewModel(VM, ({ model }) =>
    h('span', String(model.payload.count)),
  );
  const Direct = withPropsViewModel(DirectVM, ({ model }) =>
    h('span', String(model.payload.count)),
  );
  const result = mount(
    defineComponent({
      setup: () => () =>
        ViewModelsProvider({
          value: store,
          children: () =>
            ActiveViewModelProvider({
              value: parent,
              children: () => [
                Page({ payload: { count: count.value } }),
                Direct({ count: count.value + 1 }),
              ],
            }),
        }),
    }),
  );
  try {
    const first = store.get(Page);
    const second = store.get(Direct);
    expect(first?.parentViewModel).toBe(parent);
    expect(second?.parentViewModel).toBe(parent);
    expect(result.el.textContent).toBe('12');
    count.value = 5;
    await nextTick();
    expect(result.el.textContent).toBe('56');
    expect(store.get(Page)).toBe(first);
    expect(store.get(Direct)).toBe(second);
    expect(isVNode(Page({ payload: { count: 10 } }))).toBe(true);
  } finally {
    result.unmount();
  }
  expect(destroy).toHaveBeenCalledTimes(2);
  expect(store.get(Page)).toBeNull();
  expect(store.get(Direct)).toBeNull();
});

it('links new anchors to a pre-created model without reinitializing or rereading it', () => {
  const read = vi.fn(() => 'new');
  const store = new ViewModelStoreBase({ resource: { read } });
  class VM extends ViewModelBase {}
  const existing = store.define({ VM, id: 'page', payload: {}, data: 'old' });
  const Anchor = defineComponent({ render: () => null });
  const Child = defineComponent({
    setup() {
      const model = useViewModel(VM);
      expect(useViewModel(Page)).toBe(model);
      expect(useViewModel(Anchor)).toBe(model);
      return () => h('span', model.vm.data);
    },
  });
  const Page = withViewModel(VM, () => h(Child), { id: 'page' }).connect(
    Anchor,
  );
  const result = mount(
    defineComponent({
      setup: () => () => h(ViewModelsProvider, { value: store }, () => h(Page)),
    }),
  );
  try {
    expect(store.get(Page)).toBe(existing);
    expect(result.el.textContent).toBe('old');
    expect(read).not.toHaveBeenCalled();
  } finally {
    result.unmount();
  }
  expect(store.get(Anchor)).toBeNull();
});

it('OnlyViewModel is callable and returns a live model-owning vnode', async () => {
  const unmountHook = vi.fn();
  const models: VM[] = [];
  class VM extends ViewModelBase<{ count: number }> {
    protected didMount() {
      models.push(this);
    }
    protected willUnmount() {
      unmountHook();
    }
  }
  const count = ref(1);
  const result = mount(
    defineComponent({
      setup: () => () =>
        OnlyViewModel({
          model: VM,
          payload: { count: count.value },
          children: (model) => h('span', String(model.payload.count)),
        }),
    }),
  );
  try {
    expect(typeof OnlyViewModel).toBe('function');
    expect(result.el.textContent).toBe('1');
    count.value = 2;
    await nextTick();
    expect(result.el.textContent).toBe('2');
    expect(models).toHaveLength(1);
    expect(models[0].payload).toEqual({ count: 2 });
  } finally {
    result.unmount();
  }
  expect(unmountHook).toHaveBeenCalledOnce();
});

it('assigns the canonical ID to custom-factory simple models before store indexing and cleans all registrations', () => {
  const unmountHook = vi.fn();
  const initHook = vi.fn();
  class Simple {
    declare id?: string;
    init() {
      initHook(this.id);
    }
    unmount() {
      unmountHook();
    }
  }
  const store = new ViewModelStoreBase();
  const unmountStore = vi.spyOn(store, 'unmount');
  let model!: Simple;
  const Child = defineComponent({
    setup() {
      model = useCreateViewModel(
        Simple,
        {},
        {
          VM: Simple,
          id: 'custom-model',
          payload: {},
          factory: () => new Simple(),
        },
      );
      return () => null;
    },
  });
  const result = mount(
    defineComponent({
      setup: () => () =>
        h(ViewModelsProvider, { value: store }, () => h(Child)),
    }),
  );
  try {
    expect(initHook).toHaveBeenCalledExactlyOnceWith('custom-model');
    expect(model.id).toBe('custom-model');
    expect(store.get('custom-model')).toBe(model);
    expect(store.getIds(Simple)).toEqual(['custom-model']);
  } finally {
    result.unmount();
  }
  expect(unmountStore).toHaveBeenCalledExactlyOnceWith(model);
  expect(unmountHook).toHaveBeenCalledOnce();
  expect(store.getIds(Simple)).toEqual([]);
  expect(store.get('custom-model')).toBeNull();
});
