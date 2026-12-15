import type {
  AnyViewModel,
  ViewModelCreateConfig,
  ViewModelsConfig,
} from 'mobx-view-model';
import type {
  Component,
  ComponentPublicInstance,
  FunctionalComponent,
  InjectionKey,
  Ref,
  VNodeChild,
} from 'vue';
import type { AnyObject, Maybe } from 'yummies/types';

// Keep the names and generic parameters used by the React adapter. These
// resolve to Vue's native types so a Vue consumer never needs React installed.
export type RComponentState = AnyObject;
export type RReactNode = VNodeChild;
export type RForwardedRef<T> =
  | Ref<T | null>
  | {
      callback(value: T | Element | ComponentPublicInstance | null): void;
    }['callback'];
export type RLegacyRef<T> = RForwardedRef<T> | string;
export type RComponentType<P = {}> = Component<P>;
export type RComponentClass<P = {}, S = RComponentState> = new (
  ...args: any[]
) => ComponentPublicInstance<P, {}, S>;
export type RFunctionComponent<P = {}> = FunctionalComponent<P>;
export type RRenderFn<P = {}> = (props: P) => RReactNode;
// A Vue single-file component is a component definition at runtime.
export type View<P> =
  | RFunctionComponent<P>
  | Exclude<Component, FunctionalComponent<any>>;
export type RUsable<T> = PromiseLike<T> | InjectionKey<T>;

export interface UseCreateViewModelConfig<TViewModel extends AnyViewModel>
  extends Pick<
    ViewModelCreateConfig<TViewModel>,
    'vmConfig' | 'ctx' | 'anchors' | 'props'
  > {
  id?: Maybe<string>;
  factory?: ViewModelsConfig<TViewModel>['factory'];
}
