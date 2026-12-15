import type {
  AnyViewModel,
  AnyViewModelSimple,
  ViewModelComponentRef,
  ViewModelSimple,
} from 'mobx-view-model';
import type { Component, VNode } from 'vue';
import type { AnyObject, Class, EmptyObject } from 'yummies/types';
import { allPropsAsPayload } from './component-adapter.js';
import type { View } from './types.js';
import {
  type AllViewModelPropsKeys,
  type ComponentRefProps,
  type ViewModelHocConfig,
  type ViewModelPropsChargedProps,
  type ViewModelSimpleHocConfig,
  withViewModel,
} from './with-view-model.js';

type InferPropsViewModelPayload<TViewModel> = TViewModel extends AnyViewModel
  ? TViewModel['payload']
  : TViewModel extends {
        setPayload(payload: infer TPayload extends AnyObject): any;
      }
    ? TPayload
    : TViewModel extends ViewModelSimple<infer TPayload extends AnyObject>
      ? TPayload
      : EmptyObject;

type ExtractVMPayload<VM> = InferPropsViewModelPayload<VM>;

export type PropsVMComponentProps<
  TViewModel,
  TComponentOriginProps extends AnyObject = ExtractVMPayload<TViewModel>,
  TForwardedRef = unknown,
> = ExtractVMPayload<TViewModel> &
  Omit<
    TComponentOriginProps,
    AllViewModelPropsKeys | keyof ExtractVMPayload<TViewModel>
  > &
  ComponentRefProps<TComponentOriginProps, TForwardedRef>;

export interface PropsVMComponent<
  TViewModel,
  TComponentOriginProps extends AnyObject = ExtractVMPayload<TViewModel>,
  TForwardedRef = unknown,
> extends ViewModelComponentRef<
    TViewModel extends AnyViewModel | AnyViewModelSimple
      ? TViewModel
      : AnyViewModel | AnyViewModelSimple
  > {
  (
    props: PropsVMComponentProps<
      TViewModel,
      TComponentOriginProps,
      TForwardedRef
    >,
  ): VNode;

  connect(
    anchor: Component,
  ): PropsVMComponent<TViewModel, TComponentOriginProps, TForwardedRef>;
}

export type PropsViewModelHocConfig<VM extends AnyViewModel> = Omit<
  ViewModelHocConfig<VM>,
  'getPayload'
>;

export type PropsViewModelSimpleHocConfig<VM> = Omit<
  ViewModelSimpleHocConfig<VM>,
  'getPayload'
>;

/**
 * Like `withViewModel`, but treats all component props as the ViewModel payload.
 */
export function withPropsViewModel<
  TViewModel,
  TComponentOriginProps extends
    AnyObject = InferPropsViewModelPayload<TViewModel>,
  TForwardedRef = unknown,
>(
  model: Class<TViewModel>,
  renderFn: View<
    ViewModelPropsChargedProps<TComponentOriginProps, TViewModel, TForwardedRef>
  >,
  config?: TViewModel extends AnyViewModel
    ? PropsViewModelHocConfig<TViewModel>
    : PropsViewModelSimpleHocConfig<TViewModel>,
): PropsVMComponent<TViewModel, TComponentOriginProps, TForwardedRef> {
  return withViewModel(model, renderFn, {
    ...config,
    getPayload: allPropsAsPayload,
  }) as unknown as PropsVMComponent<
    TViewModel,
    TComponentOriginProps,
    TForwardedRef
  >;
}
