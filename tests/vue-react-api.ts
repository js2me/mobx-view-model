// Compiled against the three built packages by scripts/test-vue-react-api.mjs.
import { ViewModelBase } from 'mobx-view-model';
import * as React from '../packages/react/dist/index.js';
import * as Vue from '../packages/vue/dist/index.js';

type Payload = { name: string };
type Extra = { title: string };
class Model extends ViewModelBase<Payload> {}
class Optional extends ViewModelBase<Partial<Payload>> {}
declare class Simple {
  setPayload(payload: Payload): void;
}

// Compare both directions, including required vs optional properties. Flatten
// intersections first, since renderers may construct equivalent props differently.
type Expand<T> = { [K in keyof T]: T[K] };
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends
  (<T>() => T extends B ? 1 : 2) ? true : false;
type Check<T extends true> = T;
type Props<A, B> = Equal<Expand<A>, Expand<B>>;
type Config<T> = Omit<T, 'fallback' | 'anchors'>;
type Charged<T> = Omit<T, 'ref'>;
type Only<T> = Omit<T, 'children'>;

// Exercise inference at real call sites, including the model returned by a lookup.
const payload = { name: 'Ada' };
const reactModel = React.useCreateViewModel(Model, payload, { id: 'page' }, {});
const vueModel = Vue.useCreateViewModel(Model, payload, { id: 'page' }, {});
const reactSimple = React.useCreateViewModel(Simple, payload);
const vueSimple = Vue.useCreateViewModel(Simple, payload);
const reactView = React.withViewModel<Model, Extra>(Model, () => null).connect(() => null);
const vueView = Vue.withViewModel<Model, Extra>(Model, () => null).connect(() => null);
const reactDirect = React.withPropsViewModel(Model, () => null);
const vueDirect = Vue.withPropsViewModel(Model, () => null);
const reactLookup = React.useViewModel(reactView);
const vueLookup = Vue.useViewModel(vueView);

// Node, component and ref representations belong to each renderer. The model,
// payload, extra props and non-renderer configuration must be interchangeable.
export type Contract = [
  Check<Equal<typeof React.useViewModel, typeof Vue.useViewModel>>,
  Check<Equal<typeof reactModel, typeof vueModel>>,
  Check<Equal<typeof reactSimple, typeof vueSimple>>,
  Check<Equal<typeof reactLookup, typeof vueLookup>>,
  Check<Equal<typeof React.viewModelPayloadVersions, typeof Vue.viewModelPayloadVersions>>,
  Check<Equal<React.WithViewModelReactHook, Vue.WithViewModelReactHook>>,
  Check<Equal<React.AllViewModelPropsKeys, Vue.AllViewModelPropsKeys>>,
  Check<Props<React.UseCreateViewModelConfig<Model>, Vue.UseCreateViewModelConfig<Model>>>,
  Check<Props<Config<React.ViewModelHocConfig<Model>>, Config<Vue.ViewModelHocConfig<Model>>>>,
  Check<Props<Config<React.ViewModelSimpleHocConfig<Simple>>, Config<Vue.ViewModelSimpleHocConfig<Simple>>>>,
  Check<Props<Config<React.PropsViewModelHocConfig<Model>>, Config<Vue.PropsViewModelHocConfig<Model>>>>,
  Check<Props<Config<React.PropsViewModelSimpleHocConfig<Simple>>, Config<Vue.PropsViewModelSimpleHocConfig<Simple>>>>,
  Check<Props<React.ViewModelProps<Model>, Vue.ViewModelProps<Model>>>,
  Check<Props<Charged<React.ViewModelPropsChargedProps<Extra, Model>>, Charged<Vue.ViewModelPropsChargedProps<Extra, Model>>>>,
  Check<Equal<React.ExtractReactRef<React.RForwardedRef<HTMLInputElement>>, Vue.ExtractReactRef<Vue.RForwardedRef<HTMLInputElement>>>>,
  Check<Equal<Parameters<React.RRenderFn<Extra>>, Parameters<Vue.RRenderFn<Extra>>>>,
  Check<Props<React.VMComponentProps<Optional, Extra>, Vue.VMComponentProps<Optional, Extra>>>,
  Check<Props<React.PropsVMComponentProps<Simple>, Vue.PropsVMComponentProps<Simple>>>,
  Check<Props<Parameters<typeof reactView>[0], Parameters<typeof vueView>[0]>>,
  Check<Props<Parameters<typeof reactDirect>[0], Parameters<typeof vueDirect>[0]>>,
  Check<Props<Only<React.OnlyViewModelProps<Model>>, Only<Vue.OnlyViewModelProps<Model>>>>,
  Check<Props<Only<React.OnlyViewModelProps<Optional>>, Only<Vue.OnlyViewModelProps<Optional>>>>,
  Check<Props<Only<Parameters<typeof React.OnlyViewModel<Model>>[0]>, Only<Parameters<typeof Vue.OnlyViewModel<Model>>[0]>>>,
];
