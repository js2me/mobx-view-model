import { observable, runInAction } from 'mobx';
import { ViewModelBase, ViewModelStoreBase } from 'mobx-view-model';
import { expect, it, vi } from 'vitest';
import {
  defineComponent,
  h,
  nextTick,
  onErrorCaptured,
  ref,
  useTemplateRef,
} from 'vue';
import {
  type ViewModelProps,
  ViewModelsProvider,
  withPropsViewModel,
  withViewModel,
} from './index.js';
import { mount } from './test-utils.fixture.js';

class InputVM extends ViewModelBase<{ label: string }> {}

it('forwards a ref to a nested element and passes it to reactHook outside the payload', async () => {
  const store = new ViewModelStoreBase();
  const hook = vi.fn();
  const label = ref('first');
  const input = ref<HTMLInputElement | null>(null);
  const Field = withPropsViewModel(
    InputVM,
    ({ model, ref }: ViewModelProps<InputVM, HTMLInputElement>) =>
      h('label', [h('input', { ref, value: model.payload.label })]),
    { forwardRef: true, reactHook: hook, ctx: { field: true } },
  );
  const result = mount(
    defineComponent({
      setup: () => () =>
        h(ViewModelsProvider, { value: store }, () =>
          h(Field, { label: label.value, ref: input }),
        ),
    }),
  );
  try {
    const element = result.el.querySelector('input');
    expect(input.value).toBe(element);
    expect(hook).toHaveBeenCalledWith(
      { label: 'first' },
      { field: true },
      store,
      input,
    );
    expect(store.get(Field)?.payload).toEqual({ label: 'first' });
    label.value = 'second';
    await nextTick();
    expect(input.value).toBe(element);
    expect(input.value?.value).toBe('second');
  } finally {
    result.unmount();
  }
  expect(input.value).toBeNull();
});

it('binds a callback only to the chosen node, including with processRender', () => {
  const callback = vi.fn();
  const Field = withViewModel(
    InputVM,
    ({ ref }) => h('label', [h('input', { ref })]),
    {
      forwardRef: true,
      vmConfig: {
        processRender: (render: any) => (props: any) =>
          h('section', [render(props)]),
      },
    },
  );
  const result = mount(
    defineComponent({
      setup: () => () =>
        h(Field, { payload: { label: 'name' }, ref: callback }),
    }),
  );
  try {
    expect(callback.mock.calls.map(([node]) => node)).toEqual([
      result.el.querySelector('input'),
    ]);
  } finally {
    result.unmount();
  }
  expect(callback.mock.calls.at(-1)?.[0]).toBeNull();
});

it('keeps a stable callback through model and prop updates until the caller replaces it', async () => {
  const first = vi.fn();
  const second = vi.fn();
  const replace = ref(false);
  const label = ref('first');
  const suffix = observable.box('!');
  const refs: unknown[] = [];
  const Field = withPropsViewModel(
    InputVM,
    ({ model, ref }) => {
      refs.push(ref);
      return h('input', { ref, value: model.payload.label + suffix.get() });
    },
    { forwardRef: true },
  );
  const result = mount(() =>
    h(Field, { label: label.value, ref: replace.value ? second : first }),
  );
  try {
    const input = result.el.querySelector('input');
    runInAction(() => suffix.set('?'));
    await nextTick();
    expect(input?.value).toBe('first?');
    label.value = 'next';
    await nextTick();
    expect(input?.value).toBe('next?');
    expect(first).toHaveBeenCalled();
    expect(first.mock.calls.every(([node]) => node === input)).toBe(true);
    expect(new Set(refs).size).toBe(1);

    replace.value = true;
    await nextTick();
    expect(refs.at(-1)).not.toBe(refs[0]);
    expect(second.mock.calls.at(-1)?.[0]).toBe(input);
  } finally {
    result.unmount();
  }
  expect(second.mock.calls.at(-1)?.[0]).toBeNull();
});

it('forwards a named template ref to the declaring component', () => {
  let input!: ReturnType<typeof useTemplateRef<HTMLInputElement>>;
  const Field = withViewModel(
    InputVM,
    ({ ref }) => h('label', [h('input', { ref })]),
    { forwardRef: true },
  );
  const result = mount(
    defineComponent({
      setup() {
        input = useTemplateRef<HTMLInputElement>('field');
        return () => h(Field, { payload: { label: 'hello' }, ref: 'field' });
      },
    }),
  );
  try {
    expect(input.value).toBe(result.el.querySelector('input'));
  } finally {
    result.unmount();
  }
  expect(input.value).toBeNull();
});

it('preserves the refs of the declaring component for a forwarded callback', () => {
  const callback = vi.fn();
  const hook = vi.fn();
  const Field = withViewModel(
    InputVM,
    ({ ref }) => h('label', [h('input', { ref })]),
    { forwardRef: true, reactHook: hook },
  );
  const result = mount(
    defineComponent({
      setup: () => () =>
        h('section', [
          h(Field, { payload: { label: 'name' }, ref: callback }),
          h('span', { ref: 'sibling' }),
        ]),
    }),
  );
  try {
    expect(hook.mock.calls[0][3]).toBe(callback);
    expect(callback.mock.calls[0][0]).toBe(result.el.querySelector('input'));
    expect(callback.mock.calls[0][1].sibling).toBe(
      result.el.querySelector('span'),
    );
  } finally {
    result.unmount();
  }
  expect(callback.mock.calls.at(-1)?.[0]).toBeNull();
  expect(callback.mock.calls.at(-1)?.[1]).toBe(callback.mock.calls[0][1]);
});

it('keeps separate refs for parents sharing one callback', () => {
  const shared = vi.fn();
  const Field = withPropsViewModel(InputVM, ({ ref }) => h('input', { ref }), {
    forwardRef: true,
  });
  const Parent = defineComponent({
    setup: () => () =>
      h('section', [
        h(Field, { label: 'name', ref: shared }),
        h('span', { ref: 'sibling' }),
      ]),
  });
  const result = mount(() => h('main', [h(Parent), h(Parent)]));
  try {
    expect(shared).toHaveBeenCalledTimes(2);
    for (const [input, refs] of shared.mock.calls) {
      expect(refs.sibling).toBe(input.nextElementSibling);
    }
  } finally {
    result.unmount();
  }
});

it('lets a render function compose a callback ref with a local ref', () => {
  const callback = vi.fn();
  const local = ref<Element | null>(null);
  const Field = withPropsViewModel(
    InputVM,
    ({ ref }: ViewModelProps<InputVM, HTMLInputElement>) =>
      h('input', {
        ref: (el) => {
          local.value = el as HTMLInputElement | null;
          if (typeof ref === 'function') ref(el);
        },
      }),
    { forwardRef: true },
  );
  const result = mount(() => h(Field, { label: 'name', ref: callback }));
  try {
    expect(local.value).toBe(result.el.querySelector('input'));
    expect(callback.mock.calls[0][0]).toBe(local.value);
  } finally {
    result.unmount();
  }
  expect(local.value).toBeNull();
  expect(callback.mock.calls.at(-1)?.[0]).toBeNull();
});

it('reports a callback ref error on the component that declared it', () => {
  const failure = new Error('callback failed');
  const capture = vi.fn(() => false as const);
  const Field = withViewModel(InputVM, ({ ref }) => h('input', { ref }), {
    forwardRef: true,
  });
  const Owner = defineComponent({
    setup: () => () =>
      h(Field, {
        payload: { label: 'name' },
        ref: (el) => {
          if (el) throw failure;
        },
      }),
  });
  const result = mount(
    defineComponent({
      setup() {
        onErrorCaptured(capture);
        return () => h(Owner);
      },
    }),
  );
  try {
    expect(capture).toHaveBeenCalledOnce();
    expect(capture).toHaveBeenCalledWith(
      failure,
      expect.objectContaining({ $options: Owner }),
      expect.any(String),
    );
  } finally {
    result.unmount();
  }
});

it('forwards the exposed instance of a native component', () => {
  const input = ref<{ focus: () => void } | null>(null);
  const focus = vi.fn();
  const View = defineComponent({
    props: ['model'],
    setup(_, { expose }) {
      expose({ focus });
      return () => h('input');
    },
  });
  const Field = withViewModel(InputVM, View, { forwardRef: true });
  const result = mount(
    defineComponent({
      setup: () => () => h(Field, { payload: { label: 'foo' }, ref: input }),
    }),
  );
  try {
    input.value?.focus();
    expect(focus).toHaveBeenCalledOnce();
  } finally {
    result.unmount();
  }
  expect(input.value).toBeNull();
});

it('moves the ref when a parent changes the target without replacing the model', async () => {
  const a = ref<HTMLInputElement | null>(null);
  const b = ref<HTMLInputElement | null>(null);
  const second = ref(false);
  const payload = { label: 'stable' };
  const models = new Set<InputVM>();
  const Field = withViewModel(
    InputVM,
    ({ model, ref }) => {
      models.add(model);
      return h('div', [h('input', { ref })]);
    },
    { forwardRef: true },
  );
  const result = mount(
    defineComponent({
      setup: () => () => h(Field, { payload, ref: second.value ? b : a }),
    }),
  );
  try {
    const input = result.el.querySelector('input');
    expect(a.value).toBe(input);
    second.value = true;
    await nextTick();
    expect(a.value).toBeNull();
    expect(b.value).toBe(input);
    expect(models.size).toBe(1);
  } finally {
    result.unmount();
  }
  expect(b.value).toBeNull();
});

it('keeps the forwarded ref when Vue skips a view update', async () => {
  const input = ref<HTMLInputElement | null>(null);
  const counter = ref(0);
  const label = ref('name');
  const Field = withPropsViewModel(
    InputVM,
    ({ model, ref }) =>
      h('label', [h('input', { ref, value: model.payload.label })]),
    { forwardRef: true },
  );
  const result = mount(
    defineComponent({
      setup: () => () =>
        h('div', [
          String(counter.value),
          h(Field, { label: label.value, ref: input }),
        ]),
    }),
  );
  try {
    const element = result.el.querySelector('input');
    expect(input.value).toBe(element);
    counter.value++;
    await nextTick();
    expect(input.value).toBe(element);
    label.value = 'other';
    await nextTick();
    expect(input.value).toBe(element);
  } finally {
    result.unmount();
  }
  expect(input.value).toBeNull();
});
