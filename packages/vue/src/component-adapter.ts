import { observable, runInAction } from 'mobx';
import type {
  Component,
  ComponentInternalInstance,
  ComponentOptions,
  FunctionalComponent,
  Ref,
  SetupContext,
  VNode,
  VNodeRef,
} from 'vue';
import {
  callWithErrorHandling,
  cloneVNode,
  ErrorCodes,
  getCurrentInstance,
  h,
  isRef,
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
  // Keep the original owner for callback refs as well as named and list refs.
  return transfer(binding);
}

export type ForwardedRef = ReturnType<typeof transferRef> | VNodeRef;

/** Setup hooks receive the caller's ref, not Vue's internal vnode binding. */
export function originalRef(ref: ForwardedRef) {
  return ref && typeof ref === 'object' && 'r' in ref ? ref.r : ref;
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

// Vue creates fresh bindings for each vnode. The owner and the caller's
// function stay stable, and neither should be kept alive by this cache.
type CallbackRef = Exclude<VNodeRef, string | Ref>;
const callbacksByOwner = new WeakMap<
  ComponentInternalInstance,
  WeakMap<CallbackRef, CallbackRef>
>();

function renderRef() {
  const binding = takeForwardedRef();
  if (!binding || Array.isArray(binding)) return binding;
  const { i: owner, r: ref } = binding;
  // A callback must stay callable for renderers that compose it with a local
  // ref. Route both the refs argument and Vue's error handling to its owner.
  if (typeof ref === 'function' && owner) {
    let callbacks = callbacksByOwner.get(owner);
    if (!callbacks) {
      callbacks = new WeakMap();
      callbacksByOwner.set(owner, callbacks);
    }
    const cached = callbacks.get(ref);
    if (cached) return cached;

    // Vue initially shares an empty refs object. The child ref can fire
    // before Vue initializes the parent's own refs for its first vnode.
    if (owner.refs === getCurrentInstance()?.refs) owner.refs = {};
    const callback: CallbackRef = (value) =>
      callWithErrorHandling(ref, owner, ErrorCodes.FUNCTION_REF, [
        value,
        owner.refs,
      ]);
    callbacks.set(ref, callback);
    return callback;
  }
  return isRef(ref) && !binding.k && !binding.f ? ref : binding;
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
      forwardRef ? { ...inputs, ref: renderRef() } : inputs,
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
