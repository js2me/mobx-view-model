import { ViewModelBase } from 'mobx-view-model';
import { expectTypeOf } from 'vitest';
import { h, ref } from 'vue';
import {
  OnlyViewModel,
  type PropsVMComponentProps,
  type RForwardedRef,
  type RLegacyRef,
  useCreateViewModel,
  useViewModel,
  type ViewModelProps,
  type ViewModelPropsChargedProps,
  type VMComponentProps,
  withPropsViewModel,
  withViewModel,
} from './index.js';

class VM extends ViewModelBase<{ label: string; count: number }> {
  readonly specific = true;
}
class SimpleVM {
  setPayload(_payload: { label: string; count: number }) {}
}

// This fixture is compiled by ts:check; it is never rendered.
export function checkTypes() {
  useCreateViewModel(VM, { label: 'label', count: 1 });
  useCreateViewModel(SimpleVM, { label: 'label', count: 1 });
  useCreateViewModel(class EmptyVM {});
  // @ts-expect-error useCreateViewModel accepts the payload itself
  useCreateViewModel(VM, () => ({ label: 'test', count: 1 }));
  // @ts-expect-error Vue refs are not an additional payload overload
  useCreateViewModel(VM, ref({ label: 'test', count: 1 }));
  // @ts-expect-error the zero-argument simple overload must not match a full model
  useCreateViewModel(VM);
  // @ts-expect-error full payloads must match the selected class
  useCreateViewModel(VM, { count: 'invalid' });
  // @ts-expect-error simple payloads must match setPayload
  useCreateViewModel(SimpleVM, { label: 'label', count: 'invalid' });
  const Page = withViewModel<VM, { title: string }>(VM, ({ model, title }) => {
    const specific: true = model.specific;
    return h('span', title + String(specific));
  });
  const PropsPage = withPropsViewModel(VM, ({ model, label, count }) =>
    h('span', model.payload.label + label + count),
  );
  const Simple = withPropsViewModel(SimpleVM, ({ model, label }) => {
    model.setPayload({ label, count: 1 });
    return h('span', label);
  });
  const found: VM = useViewModel(Page);
  const foundProps: VM = useViewModel(PropsPage);
  Page({ title: 'title', payload: { label: 'label', count: 1 } });
  PropsPage({ label: 'label', count: 1 });
  Simple({ label: 'label', count: 1 });
  // @ts-expect-error payload is required
  Page({ title: 'title' });
  // @ts-expect-error extra view props remain required
  Page({ payload: { label: 'label', count: 1 } });
  // @ts-expect-error count is required by the model payload
  PropsPage({ label: 'label' });
  // @ts-expect-error withPropsViewModel uses direct props
  PropsPage({ payload: { label: 'label', count: 1 } });
  // @ts-expect-error simple-model payload types are inferred from setPayload
  Simple({ label: 'label', count: 'invalid' });
  const props: PropsVMComponentProps<VM> = { label: 'label', count: 1 };
  const vmProps: VMComponentProps<VM, { title: string }> = {
    title: 'title',
    payload: props,
  };
  const charged: ViewModelPropsChargedProps<{ title: string }, VM> = {
    title: 'title',
    model: found,
  };
  return { foundProps, vmProps, charged };
}

export function checkOnlyViewModelTypes() {
  h(OnlyViewModel, { model: VM, payload: { label: 'one', count: 1 } });
  // @ts-expect-error Vue's h() must also require a non-partial payload
  h(OnlyViewModel, { model: VM });
  OnlyViewModel({ model: VM, payload: { label: 'one', count: 1 } });
  OnlyViewModel({
    model: VM,
    payload: { label: 'one', count: 1 },
    children: (model) => h('div', model.specific ? model.payload.label : ''),
  });
  // @ts-expect-error a non-partial payload is required
  OnlyViewModel({ model: VM });
  // @ts-expect-error payload must match the selected model
  OnlyViewModel({ model: VM, payload: { label: 'one', count: 'invalid' } });
  class OptionalVM extends ViewModelBase<{ label?: string }> {}
  OnlyViewModel({ model: OptionalVM });
}

export function checkRefTypes() {
  type Props = ViewModelProps<VM, HTMLInputElement>;
  const Field = withPropsViewModel(
    VM,
    ({ ref, model }: Props) => {
      expectTypeOf(ref).toEqualTypeOf<
        RForwardedRef<HTMLInputElement> | undefined
      >();
      return h('input', { ref, value: model.payload.label });
    },
    { forwardRef: true },
  );
  type FieldProps = Parameters<typeof Field>[0];
  expectTypeOf<FieldProps['ref']>().toEqualTypeOf<
    RLegacyRef<HTMLInputElement> | undefined
  >();
  const Page = withViewModel<VM, { title: string }, HTMLInputElement>(
    VM,
    ({ ref, title }) => h('input', { ref, title }),
    { forwardRef: true },
  );
  const input = ref<HTMLInputElement | null>(null);
  const payload = { label: 'abc', count: 1 };
  Field({ ...payload, ref: input });
  Page({ payload, title: 'title', ref: input });
  // @ts-expect-error The ref target must agree with the wrapped view
  Page({ payload, title: 'title', ref: ref<HTMLDivElement | null>(null) });
  // @ts-expect-error A Vue-only hook is outside the React API
  withViewModel(VM, () => null, { vueHook: () => {} });
}
