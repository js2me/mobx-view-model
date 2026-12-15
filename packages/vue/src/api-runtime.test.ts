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

it.each([undefined, 'other'])(
  'indexes and cleans a factory-created simple model with initial ID %s by its canonical ID',
  (initialId) => {
    const unmountHook = vi.fn();
    const initHook = vi.fn();
    class Simple {
      id = initialId;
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
      expect(store.get(Simple)).toBe(model);
      expect(store.get('other')).toBeNull();
      expect(store.getIds(Simple)).toEqual(['custom-model']);
    } finally {
      result.unmount();
    }
    expect(unmountStore).toHaveBeenCalledExactlyOnceWith(model);
    expect(unmountHook).toHaveBeenCalledOnce();
    expect(store.getIds(Simple)).toEqual([]);
    expect(store.get('custom-model')).toBeNull();
  },
);

it.each([false, true])(
  'applies the new payload before rendering a reused full model (mounted: %s)',
  (mounted) => {
    class VM extends ViewModelBase<{ count: number }> {}
    const store = new ViewModelStoreBase();
    const model = store.define({ VM, id: 'shared', payload: { count: 1 } });
    if (mounted) model.mount();
    const setPayload = vi.spyOn(model, 'setPayload');
    const mountModel = vi.spyOn(model, 'mount');
    const Page = withViewModel(
      VM,
      ({ model }) => h('span', String(model.payload.count)),
      {
        id: 'shared',
      },
    );
    const result = mount(
      defineComponent({
        setup: () => () =>
          h(ViewModelsProvider, { value: store }, () =>
            h(Page, { payload: { count: 2 } }),
          ),
      }),
    );
    try {
      expect(store.get(Page)).toBe(model);
      expect(result.el.textContent).toBe('2');
      expect(setPayload).toHaveBeenCalledExactlyOnceWith({ count: 2 });
      if (mounted) expect(mountModel).not.toHaveBeenCalled();
      else expect(setPayload).toHaveBeenCalledBefore(mountModel);
    } finally {
      result.unmount();
    }
  },
);

it('forwards a field named payload only in direct-props mode', async () => {
  class VM extends ViewModelBase<{ payload: string; label: string }> {}
  const input = ref({ payload: 'first', label: 'label' });
  const Direct = withPropsViewModel(VM, ({ model, payload, label }) =>
    h('span', `${label}/${payload}/${model.payload.payload}`),
  );
  const Wrapped = withViewModel(VM, (props) =>
    h('span', Object.hasOwn(props, 'payload') ? 'leaked' : 'hidden'),
  );
  const result = mount(
    defineComponent({
      setup: () => () => [
        h(Direct, input.value),
        h(Wrapped, { payload: input.value }),
      ],
    }),
  );
  try {
    expect(result.el.textContent).toBe('label/first/firsthidden');
    input.value = { payload: 'second', label: 'next' };
    await nextTick();
    expect(result.el.textContent).toBe('next/second/secondhidden');
  } finally {
    result.unmount();
  }
});

it('rejects an inconsistent full-model factory ID before changing the store', () => {
  class VM extends ViewModelBase {}
  const store = new ViewModelStoreBase();
  const Child = defineComponent({
    setup() {
      expect(() =>
        useCreateViewModel(
          VM,
          {},
          {
            id: 'requested',
            factory: () => new VM({ id: 'other', payload: {} }),
          },
        ),
      ).toThrow(/"requested".*"other"/);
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
    expect(store.getIds(VM)).toEqual([]);
    expect(store.get('requested')).toBeNull();
    expect(store.get('other')).toBeNull();
  } finally {
    result.unmount();
  }
});

it('refreshes existing simple views when a second owner supplies its payload', async () => {
  class Simple {
    count = 0;
    setPayload(payload: { count: number }) {
      this.count = payload.count;
    }
  }
  const store = new ViewModelStoreBase();
  vi.spyOn(store, 'generateId').mockReturnValue('shared');
  const second = ref(false);
  const Page = withViewModel(Simple, ({ model }) =>
    h('span', String(model.count)),
  );
  const result = mount(
    defineComponent({
      setup: () => () =>
        h(ViewModelsProvider, { value: store }, () => [
          h(Page, { key: 'one', payload: { count: 1 } }),
          second.value ? h(Page, { key: 'two', payload: { count: 2 } }) : null,
        ]),
    }),
  );
  try {
    expect(result.el.textContent).toBe('1');
    second.value = true;
    await nextTick();
    expect(result.el.textContent).toBe('22');
    expect(store.getIds(Simple)).toEqual(['shared']);
  } finally {
    result.unmount();
  }
  expect(store.get(Simple)).toBeNull();
});
