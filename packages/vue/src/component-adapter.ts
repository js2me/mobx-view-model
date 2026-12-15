import { observable, runInAction } from 'mobx';
import type {
  Component,
  ComponentInternalInstance,
  ComponentOptions,
  FunctionalComponent,
  SetupContext,
  VNode,
  VNodeRef,
} from 'vue';
import {
  cloneVNode,
  getCurrentInstance,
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
  mapProps: (props: Props, rendered: boolean) => object = (props) => props,
) {
  const Callable = (props: Props, ctx?: Pick<SetupContext, 'slots'>): VNode =>
    h(
      component,
      mapProps(
        { ...props },
        !!ctx && Object.is(getCurrentInstance()?.type, Callable),
      ),
      ctx?.slots,
    );
  Callable.displayName = component.name;
  Callable.inheritAttrs = false;
  return Callable;
}

// Vue assigns refs after rendering. Suppress the assignment to each wrapper
// so only the selected element or exposed child instance receives the ref.
type Binding = Exclude<VNode['ref'], null | unknown[]>;
const originals = new WeakMap<Binding, VNodeRef>();
const ignoreWrapper = () => {};

function transfer(binding: Binding) {
  const ref = originals.get(binding) ?? binding.r;
  originals.set(binding, ref);
  binding.r = ignoreWrapper;
  return { ...binding, r: ref };
}

function transferRef(binding: VNode['ref']) {
  if (!binding) return;
  if (Array.isArray(binding)) return binding.map(transfer);
  const target = transfer(binding);
  // Named, keyed and v-for refs need Vue's original owner and list metadata.
  return typeof target.r === 'string' || target.k || target.f
    ? target
    : target.r;
}

const forwarded = new WeakMap<
  ComponentInternalInstance,
  { target: ReturnType<typeof transferRef> }
>();

export function takeForwardedRef() {
  const instance = getCurrentInstance();
  if (!instance) return;
  const existing = forwarded.get(instance);
  if (existing) return existing.target;

  // Vue still assigns a new vnode and writes its ref when it skips rendering
  // a component with unchanged props. Intercept only this forwarding wrapper,
  // including ref-only updates from compiled templates.
  let vnode = instance.vnode;
  const state = shallowReactive({ target: transferRef(vnode.ref) });
  forwarded.set(instance, state);
  Object.defineProperty(instance, 'vnode', {
    configurable: true,
    enumerable: true,
    get: () => vnode,
    set(next: VNode) {
      vnode = next;
      state.target = transferRef(next.ref);
    },
  });
  return state.target;
}

export const toStatefulComponent = (
  component: FunctionalComponent<any, any>,
  forwardRef = false,
): ComponentOptions => ({
  name: component.displayName ?? component.name ?? 'MobxObserver',
  props: component.props,
  emits: component.emits,
  inheritAttrs: component.props ? component.inheritAttrs : false,
  setup: (props, ctx) => () => {
    const inputs = component.props ? props : ctx.attrs;
    const result = component(
      forwardRef ? { ...inputs, ref: takeForwardedRef() } : inputs,
      ctx,
    );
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
