import { _internals, type AnyViewModel } from 'mobx-view-model';
import type { PropType, SetupContext, VNode, VNodeChild } from 'vue';
import { defineComponent, h } from 'vue';
import type { Class, IsPartial } from 'yummies/types';
import { observer } from './observer.js';
import { useRenderAllowed } from './render-state.js';
import type { UseCreateViewModelConfig } from './types.js';
import { useModelWithPayload } from './use-create-view-model.js';

export type OnlyViewModelProps<TViewModel extends AnyViewModel> = {
  model: Class<TViewModel>;
  config?: UseCreateViewModelConfig<TViewModel>;
  children?: VNodeChild | ((model: TViewModel) => VNodeChild);
} & (IsPartial<TViewModel['payload']> extends true
  ? { payload?: TViewModel['payload'] }
  : { payload: TViewModel['payload'] });

// Vue language tools read this type-only context from generic component vnodes.
type OnlyViewModelNode<VM extends AnyViewModel> = VNode & {
  __ctx?: {
    props: OnlyViewModelProps<VM>;
    slots: { default?: (scope: { model: VM }) => VNodeChild };
  };
};

const OnlyViewModelImpl = observer(
  defineComponent({
    name: 'OnlyViewModel',
    props: {
      model: {
        type: Function as unknown as PropType<Class<any>>,
        required: true,
      },
      children: {
        type: null as unknown as PropType<
          VNodeChild | ((model: any) => VNodeChild)
        >,
      },
      payload: {
        type: Object,
        default: () => _internals.emptyObject,
      },
      config: {
        type: Object as PropType<UseCreateViewModelConfig<any>>,
        required: false,
      },
    },
    setup(props, { slots }) {
      const vm = useModelWithPayload(
        props.model,
        () => props.payload,
        props.config,
      );

      const isRenderAllowed = useRenderAllowed(vm);
      return () => {
        if (!isRenderAllowed()) {
          return null;
        }

        return typeof props.children === 'function'
          ? props.children(vm)
          : (props.children ?? slots.default?.({ model: vm }));
      };
    },
  }),
);

/** Renders a real component vnode both as a Vue component and as a direct call. */
export function OnlyViewModel<TViewModel extends AnyViewModel>(
  props: OnlyViewModelProps<TViewModel>,
  ctx?: Pick<SetupContext, 'attrs' | 'slots'>,
): OnlyViewModelNode<TViewModel> {
  return h(OnlyViewModelImpl, { ...ctx?.attrs, ...props }, ctx?.slots);
}

OnlyViewModel.props = OnlyViewModelImpl.props;
OnlyViewModel.inheritAttrs = false;
