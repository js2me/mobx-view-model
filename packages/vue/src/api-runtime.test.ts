import { computed } from 'mobx';
import { _internals, ViewModelBase, ViewModelStoreBase } from 'mobx-view-model';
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
          children: ActiveViewModelProvider({
            value: parent,
            children: [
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

it('reserves payload in the rendered view and keeps it in the direct model', async () => {
  class VM extends ViewModelBase<{ payload: string; label: string }> {}
  const input = ref({ payload: 'first', label: 'label' });
  const Direct = withPropsViewModel(VM, (props) => {
    expect(Object.hasOwn(props, 'payload')).toBe(false);
    return h('span', `${props.label}/${props.model.payload.payload}`);
  });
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
    expect(result.el.textContent).toBe('label/firsthidden');
    input.value = { payload: 'second', label: 'next' };
    await nextTick();
    expect(result.el.textContent).toBe('next/secondhidden');
  } finally {
    result.unmount();
  }
});

it('retains the full-model factory ID without a store', () => {
  class VM extends ViewModelBase {}
  const Page = withViewModel(VM, ({ model }) => h('span', model.id), {
    id: 'requested',
    factory: () => new VM({ id: 'factory', payload: {} }),
  });
  const result = mount(Page);
  try {
    expect(result.el.textContent).toBe('factory');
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

it('binds live component props before applying the first payload to a pre-created model', async () => {
  const store = new ViewModelStoreBase();
  const seen = vi.fn();
  class VM extends ViewModelBase<{ count: number }> {
    get label() {
      return this.props.label;
    }
    setPayload(payload: { count: number }) {
      seen(this.label);
      return super.setPayload(payload);
    }
  }
  const model = store.define({
    VM,
    id: 'preloaded',
    payload: { count: 0 },
    props: { label: 'initial' },
  });
  const label = ref('current');
  const Page = withViewModel(VM, ({ model }) => h('span', model.label), {
    id: 'preloaded',
  });
  const result = mount(
    defineComponent({
      setup: () => () =>
        h(ViewModelsProvider, { value: store }, () =>
          h(Page, { label: label.value, payload: { count: 1 } }),
        ),
    }),
  );
  try {
    expect(store.get(Page)).toBe(model);
    expect(seen).toHaveBeenCalledExactlyOnceWith('current');
    expect(result.el.textContent).toBe('current');
    label.value = 'changed';
    await nextTick();
    expect(model.label).toBe('changed');
    expect(result.el.textContent).toBe('changed');
  } finally {
    result.unmount();
  }
});

it('invalidates MobX computed values when Vue changes or removes a prop', async () => {
  class VM extends ViewModelBase {
    readonly label = computed(() => this.props.label ?? 'empty');
  }
  const input = ref<{ label?: string }>({ label: 'first' });
  const Page = withViewModel(VM, ({ model }) => h('span', model.label.get()));
  const result = mount(
    defineComponent({ setup: () => () => h(Page, input.value) }),
  );
  try {
    expect(result.el.textContent).toBe('first');
    input.value = { label: 'second' };
    await nextTick();
    expect(result.el.textContent).toBe('second');
    input.value = {};
    await nextTick();
    expect(result.el.textContent).toBe('empty');
    input.value = { label: 'again' };
    await nextTick();
    expect(result.el.textContent).toBe('again');
  } finally {
    result.unmount();
  }
});

it('keeps the existing instance and its props when a new owner fails', () => {
  class VM extends ViewModelBase {
    get label() {
      return this.props.label;
    }
    setPayload(): never {
      throw new Error('rejected');
    }
  }
  const store = new ViewModelStoreBase();
  const existingAnchor = {};
  const freshAnchor = {};
  const model = store.define({
    VM,
    id: 'existing',
    payload: {},
    props: { label: 'original' },
    anchors: [existingAnchor],
  });
  model.mount();
  const Child = defineComponent({
    setup() {
      expect(() =>
        useCreateViewModel(
          VM,
          {},
          {
            id: 'existing',
            props: { label: 'new' },
            anchors: [existingAnchor, freshAnchor],
          },
        ),
      ).toThrow('rejected');
      return () => null;
    },
  });
  const result = mount(
    defineComponent({
      setup: () => () =>
        h(ViewModelsProvider, { value: store }, () => h(Child)),
    }),
  );
  result.unmount();
  try {
    expect(store.get(VM)).toBe(model);
    expect(model.label).toBe('original');
    expect(model.isMounted).toBe(true);
    expect(store.get(existingAnchor)).toBe(model);
    expect(store.get(freshAnchor)).toBeNull();
  } finally {
    store.unmount(model);
  }
});

it('returns a shared model to the previous live props when a view leaves', async () => {
  class VM extends ViewModelBase {
    get label() {
      return this.props.label;
    }
  }
  const store = new ViewModelStoreBase();
  const second = ref(false);
  const label = ref('first');
  const Page = withViewModel(VM, ({ model }) => h('span', model.label), {
    id: 'shared',
  });
  const Reader = defineComponent({
    setup() {
      useCreateViewModel(VM, {}, { id: 'shared' });
      return () => null;
    },
  });
  const result = mount(
    defineComponent({
      setup: () => () =>
        h(ViewModelsProvider, { value: store }, () => [
          h(Page, { key: 'first', label: label.value }),
          second.value ? h(Page, { key: 'second', label: 'second' }) : null,
          second.value ? h(Reader) : null,
        ]),
    }),
  );
  try {
    const model = store.get(VM);
    expect(result.el.textContent).toBe('first');
    second.value = true;
    await nextTick();
    expect(model?.label).toBe('second');
    expect(result.el.textContent).toBe('secondsecond');
    second.value = false;
    await nextTick();
    expect(model?.label).toBe('first');
    expect(result.el.textContent).toBe('first');
    label.value = 'updated';
    await nextTick();
    expect(model?.label).toBe('updated');
    expect(result.el.textContent).toBe('updated');
  } finally {
    result.unmount();
  }
  expect(store.get(VM)).toBeNull();
});

it('skips departed props owners when restoring the original store props', async () => {
  class VM extends ViewModelBase {
    get label() {
      return this.props.label;
    }
  }
  const store = new ViewModelStoreBase();
  const model = store.define({
    VM,
    id: 'shared',
    payload: {},
    props: { label: 'initial' },
  });
  const views = ref(['a', 'b']);
  const Page = withViewModel(VM, () => null, { id: 'shared' });
  const result = mount(
    defineComponent({
      setup: () => () =>
        h(ViewModelsProvider, { value: store }, () => [
          OnlyViewModel({
            model: VM,
            config: { id: 'shared' },
            children: (model) => h('span', model.label),
          }),
          ...views.value.map((label) => h(Page, { key: label, label })),
        ]),
    }),
  );
  try {
    await nextTick();
    expect(result.el.textContent).toBe('b');
    views.value = ['b'];
    await nextTick();
    expect(model.label).toBe('b');
    views.value = [];
    await nextTick();
    expect(result.el.textContent).toBe('initial');
    expect(store.get(VM)).toBe(model);
  } finally {
    result.unmount();
  }
  expect(store.get(VM)).toBeNull();
});

it('keeps anchors visible during init and mount, before the first render', () => {
  const store = new ViewModelStoreBase();
  const anchor = defineComponent({ render: () => null });
  const seen = vi.fn();
  class VM extends ViewModelBase {
    init(config: { anchors?: unknown[] }) {
      seen(
        'init',
        config.anchors?.includes(anchor),
        store.get(anchor) === this,
      );
    }
    protected willMount() {
      seen('mount', store.get(Page) === this);
    }
  }
  const Page = withViewModel(VM, () => null).connect(anchor);
  const result = mount(
    defineComponent({
      setup: () => () => h(ViewModelsProvider, { value: store }, () => h(Page)),
    }),
  );
  try {
    expect(seen.mock.calls).toEqual([
      ['init', true, true],
      ['mount', true],
    ]);
    expect(store.get(Page)).toBe(store.get(anchor));
  } finally {
    result.unmount();
  }
});

it('publishes anchors only after successful setup in stores without rollback support', () => {
  const store = new ViewModelStoreBase();
  Object.defineProperty(store, _internals.prepareAnchorRollback, {
    value: undefined,
  });
  const anchor = {};
  const rejected = {};
  const link = store.link.bind(store);
  vi.spyOn(store, 'link').mockImplementation((VM, ...anchors) => {
    if (anchors.includes(rejected)) throw new Error('rejected anchor');
    link(VM, ...anchors);
  });
  class Failed extends ViewModelBase {
    protected willMount(): never {
      throw new Error('failed mount');
    }
  }
  class Rejected extends ViewModelBase {}
  class Next extends ViewModelBase {}
  const Child = defineComponent({
    setup() {
      expect(() =>
        useCreateViewModel(Failed, {}, { anchors: [anchor] }),
      ).toThrow('failed mount');
      expect(() =>
        useCreateViewModel(Rejected, {}, { anchors: [rejected] }),
      ).toThrow('rejected anchor');
      expect(store.get(Rejected)).toBeNull();
      const next = useCreateViewModel(Next, {}, { anchors: [anchor] });
      expect(store.get(anchor)).toBe(next);
      return () => null;
    },
  });
  const result = mount(
    defineComponent({
      setup: () => () =>
        h(ViewModelsProvider, { value: store }, () => h(Child)),
    }),
  );
  result.unmount();
  expect(store.get(Failed)).toBeNull();
  expect(store.get(Next)).toBeNull();
});

it.each(['init', 'setPayload', 'mount'] as const)(
  'releases a new store registration when %s throws during setup',
  (phase) => {
    const store = new ViewModelStoreBase();
    const reserved = {};
    const fresh = {};
    class Reserved extends ViewModelBase {}
    class Next extends ViewModelBase {}
    // A linked class can exist before it has any live model instances.
    store.link(Reserved, reserved);
    const error = new Error(phase);
    const dispose = vi.fn();
    class Simple {
      init() {
        if (phase === 'init') throw error;
      }
      setPayload(_payload: { value: number }) {
        if (phase === 'setPayload') throw error;
      }
      mount() {
        if (phase === 'mount') throw error;
      }
      unmount() {
        dispose();
      }
    }
    const Child = defineComponent({
      setup() {
        expect(() =>
          useCreateViewModel(
            Simple,
            { value: 1 },
            {
              VM: Simple,
              id: 'failed',
              payload: { value: 1 },
              anchors: [reserved, fresh],
            },
          ),
        ).toThrow(error);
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
      expect(store.get('failed')).toBeNull();
      expect(store.getIds(Simple)).toEqual([]);
      const next = store.define({
        VM: Next,
        id: 'next',
        payload: {},
        anchors: [reserved, fresh],
      });
      const original = store.define({
        VM: Reserved,
        id: 'original',
        payload: {},
      });
      expect(store.get(fresh)).toBe(next);
      expect(store.get(reserved)).toBe(original);
      store.unmount(next);
      store.unmount(original);
    } finally {
      result.unmount();
    }
    expect(dispose).toHaveBeenCalledOnce();
  },
);
