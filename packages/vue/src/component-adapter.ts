import { observable, runInAction } from 'mobx';
import type {
  Component,
  ComponentOptions,
  FunctionalComponent,
  SetupContext,
} from 'vue';
import {
  cloneVNode,
  h,
  isVNode,
  shallowReactive,
  shallowReadonly,
  watch,
} from 'vue';
import type { AnyObject } from 'yummies/types';

/** Direct props are both the payload source and the complete view props. */
export const allPropsAsPayload = (props: AnyObject) => ({ ...props });

/** Keep setup and cleanup on a real Vue instance even for Component(props). */
export function asCallableComponent<Props extends object>(
  component: Component,
  mapProps: (props: Props) => object = (props) => props,
) {
  const Callable = (props: Props, ctx?: Pick<SetupContext, 'slots'>) =>
    h(component, mapProps({ ...props }), ctx?.slots);
  Callable.displayName = component.name;
  Callable.inheritAttrs = false;
  return Callable;
}

export const toStatefulComponent = (
  component: FunctionalComponent<any, any>,
): ComponentOptions => ({
  name: component.displayName ?? component.name ?? 'MobxObserver',
  props: component.props,
  emits: component.emits,
  inheritAttrs: component.props ? component.inheritAttrs : false,
  setup: (props, ctx) => () => {
    const result = component(component.props ? props : ctx.attrs, ctx);
    if (
      component.props ||
      component.inheritAttrs === false ||
      !isVNode(result) ||
      !(result.shapeFlag & 7)
    )
      return result;
    // Preserve Vue's restricted fallthrough for functions without declared props.
    const attrs = Object.fromEntries(
      Object.entries(ctx.attrs).filter(
        ([key]) => key === 'class' || key === 'style' || /^on[^a-z]/.test(key),
      ),
    );
    return cloneVNode(result, attrs);
  },
});

/** Keep one live props object for the VM and hook, without relying on $attrs tracking. */
export const useComponentProps = (getProps: () => Record<string, any>) => {
  // Vue tracks setup getters and MobX tracks reads inside computed model fields.
  const live = shallowReactive(
    observable.object({ ...getProps() }, undefined, { deep: false }),
  );
  watch(getProps, (next) => {
    runInAction(() => {
      for (const key of Object.keys(live)) {
        if (!Object.hasOwn(next, key)) delete live[key];
      }
      Object.assign(live, next);
    });
  });
  return shallowReadonly(live);
};
