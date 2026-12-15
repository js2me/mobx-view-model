import type {
  AnyViewModel,
  AnyViewModelSimple,
  ViewModel,
  ViewModelComponentRef,
  ViewModelSimple,
  ViewModelStore,
} from 'mobx-view-model';
import { isViewModelSimple, viewModelsConfig } from 'mobx-view-model';
import type { Component, PropType, VNode } from 'vue';
import { defineComponent, getCurrentInstance, h, inject, provide } from 'vue';
import type {
  AnyObject,
  Class,
  Defined,
  EmptyObject,
  HasKey,
  IsAny,
  IsPartial,
  IsUnknown,
  Maybe,
} from 'yummies/types';
import {
  asCallableComponent,
  type ForwardedRef,
  originalRef,
  takeForwardedRef,
  useComponentProps,
} from './component-adapter.js';
import { ActiveViewModelContext, ViewModelsContext } from './injection-keys.js';
import { viewModelPayloadVersions } from './model-revision.js';
import { observer } from './observer.js';
import { provideRenderDependency } from './render-dependencies.js';
import { useRenderAllowed } from './render-state.js';
import type {
  RComponentClass,
  RForwardedRef,
  RLegacyRef,
  RRenderFn,
  UseCreateViewModelConfig,
  View,
} from './types.js';
import { useModelWithPayload } from './use-create-view-model.js';

export type FixedComponentType<P extends AnyObject = {}> =
  | RRenderFn<P>
  | RComponentClass<P>;

export type ExtractReactRef<T> = Defined<T> extends RForwardedRef<infer R>
  ? R
  : Defined<T> extends RLegacyRef<infer R>
    ? R
    : T;

export type ViewModelProps<
  VM,
  TForwardedRef = unknown,
> = IsAny<TForwardedRef> extends true
  ? { model: VM; ref?: RForwardedRef<TForwardedRef> }
  : IsUnknown<TForwardedRef> extends true
    ? { model: VM }
    : { model: VM; ref?: RForwardedRef<TForwardedRef> };

export type ViewModelPropsChargedProps<
  TComponentOriginProps extends AnyObject,
  TViewModel,
  TForwardedRef = unknown,
> = HasKey<TComponentOriginProps, 'ref'> extends true
  ? Omit<TComponentOriginProps, 'ref'> &
      ViewModelProps<TViewModel, ExtractReactRef<TComponentOriginProps['ref']>>
  : TComponentOriginProps &
      ViewModelProps<
        TViewModel,
        IsUnknown<TForwardedRef> extends true ? any : TForwardedRef
      >;

export type ComponentRefProps<Props extends AnyObject, TForwardedRef> = HasKey<
  Props,
  'ref'
> extends true
  ? { ref?: RLegacyRef<ExtractReactRef<Props['ref']>> }
  : IsUnknown<TForwardedRef> extends true
    ? {}
    : { ref?: RLegacyRef<TForwardedRef> };

type VMInputPayloadPropObj<VM> = VM extends ViewModel<infer TPayload, any>
  ? TPayload extends EmptyObject
    ? {}
    : IsPartial<TPayload> extends true
      ? {
          payload?: TPayload;
        }
      : {
          payload: TPayload;
        }
  : VM extends ViewModelSimple<infer TPayload>
    ? TPayload extends EmptyObject
      ? {}
      : IsPartial<TPayload> extends true
        ? {
            payload?: TPayload;
          }
        : {
            payload: TPayload;
          }
    : {};

export type WithViewModelReactHook = (
  allProps: AnyObject,
  ctx: AnyObject,
  viewModels: Maybe<ViewModelStore>,
  ref?: any,
) => void;

export interface ViewModelHocConfig<VM extends AnyViewModel>
  extends Omit<UseCreateViewModelConfig<VM>, 'component' | 'componentProps'> {
  /**
   * Component to render while the view model is mounting
   */
  fallback?: Component;

  /**
   * Extra Vue setup in the resulting component
   */
  reactHook?: WithViewModelReactHook;
  forwardRef?: boolean;

  /**
   * Function that should return the payload for the VM.
   * Default: `(props) => props.payload`
   */
  getPayload?: (allProps: any) => any;

  /**
   * Additional component anchors for the same VM instance.
   * `useViewModel(AnchorComponent)` returns this VM when connected component is mounted.
   */
  anchors?: Component<any>[];
}

export interface ViewModelSimpleHocConfig<_VM> {
  fallback?: Component;
  reactHook?: WithViewModelReactHook;
  forwardRef?: boolean;
  getPayload?: (allProps: any) => any;
  anchors?: Component<any>[];
}

export type AllViewModelPropsKeys = keyof Required<ViewModelProps<any, any>>;

export type VMComponentProps<
  TViewModel,
  TComponentOriginProps extends AnyObject = AnyObject,
  TForwardedRef = unknown,
> = Omit<TComponentOriginProps, AllViewModelPropsKeys> &
  VMInputPayloadPropObj<TViewModel> &
  ComponentRefProps<TComponentOriginProps, TForwardedRef>;

export interface VMComponent<
  TViewModel,
  TComponentOriginProps extends AnyObject = AnyObject,
  TForwardedRef = unknown,
> extends ViewModelComponentRef<
    TViewModel extends AnyViewModel | AnyViewModelSimple
      ? TViewModel
      : AnyViewModel | AnyViewModelSimple
  > {
  (
    props: VMComponentProps<TViewModel, TComponentOriginProps, TForwardedRef>,
  ): VNode;

  /**
   * Registers an anchor component for the same VM instance.
   */
  connect(
    anchor: Component<any>,
  ): VMComponent<TViewModel, TComponentOriginProps, TForwardedRef>;
}

export function withViewModel<
  TViewModel extends AnyViewModel,
  TComponentOriginProps extends AnyObject = AnyObject,
  TForwardedRef = unknown,
>(
  VM: Class<TViewModel>,
  renderFn: View<
    ViewModelPropsChargedProps<TComponentOriginProps, TViewModel, TForwardedRef>
  >,
  config?: ViewModelHocConfig<TViewModel>,
): VMComponent<TViewModel, TComponentOriginProps, TForwardedRef>;
export function withViewModel<
  TViewModel,
  TComponentOriginProps extends AnyObject = ViewModelProps<TViewModel>,
  TForwardedRef = unknown,
>(
  VM: Class<TViewModel>,
  renderFn: View<
    ViewModelPropsChargedProps<TComponentOriginProps, TViewModel, TForwardedRef>
  >,
  config?: ViewModelSimpleHocConfig<TViewModel>,
): VMComponent<TViewModel, TComponentOriginProps, TForwardedRef>;
export function withViewModel(
  VM: Class<any>,
  rawView: Component = () => null,
  rawConfig?: ViewModelHocConfig<any> & ViewModelSimpleHocConfig<any>,
): any {
  // Each wrapper owns its anchors; connect() never mutates caller configuration.
  const config = { ...rawConfig, anchors: [...(rawConfig?.anchors ?? [])] };
  const getPayload = config.getPayload ?? viewModelsConfig.getPayload;
  const Fallback =
    config.fallback ??
    config.vmConfig?.fallbackComponent ??
    viewModelsConfig.fallbackComponent;
  const processRender =
    config.vmConfig?.processRender ?? viewModelsConfig.processRender;
  const SourceView = observer(rawView, config.forwardRef);
  // processRender calls this inside the processed view's render context.
  // That context carries Vue slots, including scoped slots.
  const renderFn = (props: AnyObject) =>
    h(SourceView, props, getCurrentInstance()?.slots);
  const processed = processRender?.(
    renderFn as RRenderFn<AnyObject>,
    VM,
    config,
  );
  const View = processed
    ? observer(processed as Component, config.forwardRef)
    : SourceView;

  const RawComponent = defineComponent({
    name: `ConnectedViewModel(${VM.name})`,
    inheritAttrs: false,
    props: {
      forwardedRef: { type: null as unknown as PropType<ForwardedRef> },
      inputs: { type: Object as PropType<AnyObject>, required: true },
    },
    setup(props, ctx) {
      const allProps = useComponentProps(() => props.inputs);
      const model = useModelWithPayload(
        VM,
        () => getPayload(allProps),
        config,
        allProps,
      ) as AnyViewModel | AnyViewModelSimple;
      provide(ActiveViewModelContext, model);
      if (isViewModelSimple(model)) {
        provideRenderDependency(() => viewModelPayloadVersions.get(model));
      }
      const store = inject(ViewModelsContext, null);
      (config.reactHook ?? viewModelsConfig.reactHook)?.(
        allProps,
        config.ctx ?? {},
        store,
        originalRef(props.forwardedRef),
      );
      const isRenderAllowed = useRenderAllowed(model);
      return () => {
        if (!isRenderAllowed())
          return Fallback ? h(Fallback as Component) : null;
        const viewProps: AnyObject = { ...allProps, model };
        delete viewProps.payload;
        if (config.forwardRef) viewProps.ref = props.forwardedRef;
        return h(View, viewProps, ctx.slots);
      };
    },
  });
  const Connected = Object.assign(
    asCallableComponent<AnyObject>(
      observer(RawComponent),
      (inputs, rendered) => {
        if (!config.forwardRef) return { inputs };
        const forwardedRef = rendered ? takeForwardedRef() : inputs.ref;
        delete inputs.ref;
        return { inputs, forwardedRef };
      },
    ),
    {
      connect(anchor: Component): VMComponent<any> {
        if (!config.anchors.includes(anchor)) config.anchors.push(anchor);
        return Connected;
      },
    },
  );
  config.anchors.push(Connected);
  return Connected;
}
