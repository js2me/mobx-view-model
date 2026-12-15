import { ViewModelBase, ViewModelStoreBase } from 'mobx-view-model';
import { expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, ref, useTemplateRef } from 'vue';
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
