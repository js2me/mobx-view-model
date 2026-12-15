import { renderToString } from '@vue/server-renderer';
import {
  ViewModelBase,
  ViewModelStoreBase,
  viewModelsConfig,
} from 'mobx-view-model';
import { describe, expect, it } from 'vitest';
import { createSSRApp, defineComponent, h, nextTick, ref } from 'vue';
import { observer } from './observer.js';
import { OnlyViewModel } from './only-view-model.js';
import { ViewModelsProvider } from './providers.js';
import { mount } from './test-utils.fixture.js';
import {
  provideActiveViewModel,
  useActiveViewModel,
} from './use-active-view-model.js';
import { useViewModel } from './use-view-model.js';
import { useViewModelsStore } from './use-view-model-store.js';
import { withPropsViewModel } from './with-props-view-model.js';
import { withViewModel } from './with-view-model.js';

const flush = async () => {
  await nextTick();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
};

describe('review regressions', () => {
  it('resets omitted optional payloads to an object in OnlyViewModel', async () => {
    class VM extends ViewModelBase<{ label?: string }> {}
    const payload = ref<{ label?: string }>();
    const result = mount(
      defineComponent({
        setup: () => () =>
          OnlyViewModel({
            model: VM,
            payload: payload.value,
            children: (model) => h('span', model.payload.label ?? 'empty'),
          }),
      }),
    );
    try {
      expect(result.el.textContent).toBe('empty');
      payload.value = { label: 'present' };
      await nextTick();
      expect(result.el.textContent).toBe('present');
      payload.value = undefined;
      await nextTick();
      expect(result.el.textContent).toBe('empty');
    } finally {
      result.unmount();
    }
  });

  it('forwards own attributes with Object prototype names in direct payloads', async () => {
    class VM extends ViewModelBase<{ constructor: string; toString: string }> {}
    const name = ref('first');
    const Page = withPropsViewModel(VM, ({ model }) =>
      h('span', [model.payload.constructor, model.payload.toString].join('/')),
    );
    const result = mount(
      defineComponent({
        setup: () => () =>
          h(Page, { constructor: name.value, toString: 'value' }),
      }),
    );
    try {
      expect(result.el.textContent).toBe('first/value');
      name.value = 'second';
      await nextTick();
      expect(result.el.textContent).toBe('second/value');
    } finally {
      result.unmount();
    }
  });

  it('updates observed descendants across nested simple model boundaries', async () => {
    class Outer {
      label = '';
      setPayload(payload: { label: string }) {
        this.label = payload.label;
      }
    }
    class Inner {
      count = 0;
      setPayload(payload: { count: number }) {
        this.count = payload.count;
      }
    }
    const label = ref('first');
    const innerPayload = ref({ count: 1 });
    const store = new ViewModelStoreBase();
    const Leaf = observer(
      defineComponent({
        setup() {
          const outer = useViewModel(Outer);
          const inner = useViewModel(Inner);
          return () => h('span', outer.label + inner.count);
        },
      }),
    );
    const Nested = withViewModel(Inner, () => h(Leaf));
    const Page = withViewModel(Outer, () =>
      h(Nested, { payload: innerPayload.value }),
    );
    const result = mount(
      defineComponent({
        setup: () => () =>
          h(ViewModelsProvider, { value: store }, () =>
            h(Page, { payload: { label: label.value } }),
          ),
      }),
    );
    try {
      const outer = store.get(Outer);
      const inner = store.get(Inner);
      expect(result.el.textContent).toBe('first1');
      label.value = 'next';
      await nextTick();
      expect(result.el.textContent).toBe('next1');
      innerPayload.value = { count: 2 };
      await nextTick();
      expect(result.el.textContent).toBe('next2');
      expect(store.get(Outer)).toBe(outer);
      expect(store.get(Inner)).toBe(inner);
    } finally {
      result.unmount();
    }
  });

  it('OnlyViewModel reveals the slot after async mounting and follows payload changes', async () => {
    let ready!: () => void;
    class VM extends ViewModelBase<{ count: number }> {
      async mount() {
        await new Promise<void>((resolve) => {
          ready = resolve;
        });
        await super.mount();
      }
    }
    const payload = ref({ count: 1 });
    const result = mount(
      defineComponent({
        setup: () => () =>
          h(
            OnlyViewModel,
            { model: VM, payload: payload.value },
            {
              default: ({ model }: { model: VM }) =>
                h('div', String(model.payload.count)),
            },
          ),
      }),
    );
    try {
      expect(result.el.textContent).toBe('');
      ready();
      await flush();
      expect(result.el.textContent).toBe('1');
      payload.value = { count: 2 };
      await flush();
      expect(result.el.textContent).toBe('2');
    } finally {
      result.unmount();
    }
  });

  it('null active context shadows the parent and absent store stays null', () => {
    let active: unknown = 'unset';
    let store: unknown = 'unset';
    const Child = defineComponent({
      setup() {
        active = useActiveViewModel();
        store = useViewModelsStore();
        return () => null;
      },
    });
    const Boundary = defineComponent({
      setup() {
        provideActiveViewModel(null);
        return () => h(Child);
      },
    });
    const Root = defineComponent({
      setup() {
        provideActiveViewModel({});
        return () => h(Boundary);
      },
    });
    const result = mount(Root);
    try {
      expect(active).toBeNull();
      expect(store).toBeNull();
    } finally {
      result.unmount();
    }
  });

  it('accepts render options, template options, and a render function', async () => {
    class VM extends ViewModelBase {}
    const Render = withViewModel(VM, { render: () => h('div', 'render') });
    const Template = withViewModel(VM, { template: '<div>template</div>' });
    const Curried = withViewModel(VM, () => h('div', 'function'));
    const result = mount(
      defineComponent({
        setup: () => () => h('section', [h(Render), h(Template), h(Curried)]),
      }),
    );
    try {
      await flush();
      expect(result.el.textContent).toBe('rendertemplatefunction');
    } finally {
      result.unmount();
    }
  });

  it('connect preserves caller anchors and registers the added anchor', async () => {
    class VM extends ViewModelBase {}
    const anchor = defineComponent({ render: () => null });
    const initial = defineComponent({ render: () => null });
    const anchors = [initial];
    const store = new ViewModelStoreBase();
    const Connected = withViewModel(
      VM,
      defineComponent({ render: () => h('div') }),
      { anchors },
    );
    Connected.connect(anchor);
    expect(anchors).toEqual([initial]);
    const result = mount(
      defineComponent({
        setup: () => () =>
          h(ViewModelsProvider, { value: store }, () => h(Connected)),
      }),
    );
    try {
      await flush();
      expect(store.get(anchor)).toBeInstanceOf(VM);
      expect(store.get(initial)).toBe(store.get(anchor));
    } finally {
      result.unmount();
    }
    expect(store.get(anchor)).toBeNull();
  });

  it('model props stay current after parent attrs change', async () => {
    class VM extends ViewModelBase {
      get label() {
        return this.props.label;
      }
    }
    let model: VM | undefined;
    const View = defineComponent({
      props: { model: Object },
      setup(props) {
        model = props.model as VM;
        return () => null;
      },
    });
    const Connected = withViewModel(VM, View);
    const label = ref('first');
    const result = mount(
      defineComponent({
        setup: () => () => h(Connected, { label: label.value }),
      }),
    );
    try {
      await flush();
      expect(model?.label).toBe('first');
      label.value = 'second';
      await flush();
      expect(model?.label).toBe('second');
    } finally {
      result.unmount();
    }
  });

  it('SSR awaits async mount and does not cross request stores', async () => {
    const previousMode = viewModelsConfig.mode;
    viewModelsConfig.mode = 'ssr';
    const unmounted: string[] = [];
    class VM extends ViewModelBase<{ label: string }> {
      protected willUnmount() {
        unmounted.push(this.payload.label);
      }
      async mount() {
        await Promise.resolve();
        await super.mount();
      }
    }
    const Connected = withViewModel(
      VM,
      defineComponent({
        props: { model: Object },
        setup: (props) => () => h('div', (props.model as VM).payload.label),
      }),
      { id: 'page' },
    );
    const render = async (label: string) => {
      const store = new ViewModelStoreBase();
      try {
        return await renderToString(
          createSSRApp(() =>
            h(ViewModelsProvider, { value: store }, () =>
              h(Connected, { payload: { label } }),
            ),
          ),
        );
      } finally {
        for (const model of store.getAll(VM)) await store.unmount(model);
        store.clean();
      }
    };
    try {
      const [one, two] = await Promise.all([render('one'), render('two')]);
      expect(one).toContain('<div>one</div>');
      expect(two).toContain('<div>two</div>');
      expect(unmounted.sort()).toEqual(['one', 'two']);
    } finally {
      viewModelsConfig.mode = previousMode;
    }
  });
});
