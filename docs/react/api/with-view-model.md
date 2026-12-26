# `withViewModel` HOC  

<ReactImportDeprecationWarning />

A Higher-Order Component that connects React components to their [ViewModels](/api/view-models/overview), providing seamless MobX integration.  


::: info This HOC wraps your view component into `observer()` HOC!
The render function is always wrapped with [`observer()`](https://mobx.js.org/api.html#observer) from `mobx-react-lite`.
:::

## API Signature
```tsx
function withViewModel<
  TViewModel extends AnyViewModel,
  TCompProps extends AnyObject = AnyObject,
>(
  model: Class<TViewModel>,
  renderFn: (props: TCompProps & ViewModelProps<TViewModel>) => React.ReactNode,
  config?: ViewModelHocConfig<TViewModel>,
): VMComponent<TViewModel, TCompProps>;
```

## Configuration  

### `getPayload`   
This parameter sets the `payload` for `ViewModel` attached to view.  

Default: resolved from [`viewModelsConfig.getPayload`](/api/view-models/view-models-config#getpayload) (`(props) => props.payload ?? {}`).  

Example:   
_Using all props as "payload" for `ViewModel`_   
```tsx
class VM extends ViewModelBase {
  @computed
  get foo() {
    return this.payload.foo;
  }
}

export const YourComponent = withViewModel(VM, () =>{
  return <div>1</div>
}, {
  getPayload: (props) => props
});

<YourComponent foo={'1'} />
```

Prefer [`withPropsViewModel`](/react/api/with-props-view-model) for this pattern.

### `memo`

Set `memo: true` to wrap the outer component in [`React.memo`](https://react.dev/reference/react/memo). It defaults to `false`. This helps when a parent renders a long list and only a few rows change.

```tsx
const Row = withViewModel(RowVM, ({ model }) => (
  <span>{model.payload.title}</span>
), { memo: true });

<Row payload={item} />
```

React compares each prop with `Object.is`. Keep the same `item` reference for unchanged rows. A new object, callback or JSX child on each render defeats the comparison. When React skips the wrapper, it also skips `getPayload` and `reactHook`.

The view still observes MobX data. Context changes, local state and forwarded refs can trigger updates, and [`connect()`](#connect-anchor) still registers anchors. Pass the original view function to the HOC so it can apply `observer`.

### `forwardRef`   
This parameter wraps the React component with the `React.forwardRef` HOC.  
It might be helpful if you need to forward a ref to your `View` component.   

Using this parameter requires `ViewModelProps<YourVM, RefType>` (second generic type `RefType`) to add the `ref` prop type.   

Default: `false`

Examples:   

```tsx{3,8}
class YourVM extends ViewModelBase {}

const Component = withViewModel(YourVM, ({ ref }) => {
  // ref: React.ForwardedRef<any>!
  return (
    <div ref={ref}>hello</div>
  )
}, { forwardRef: true })
```

_Case with an explicit `ref` type_  

```tsx{5}
class YourVM extends ViewModelBase {}

const Component = withViewModel(
  YourVM,
  ({ ref }: ViewModelProps<YourVM, HTMLDivElement>) => {
    // ref: React.ForwardedRef<HTMLDivElement>!
    return (
      <div ref={ref}>hello</div>
    )
  },
  { forwardRef: true }
)
```

### `factory`  

This is a factory function for creating ViewModel instances.  
[Same as factory function in `viewModelsConfig`](/api/view-models/view-models-config.html#factory)  

### `id`  
Unique identifier for the view.   
If omitted, React [`useId()`](https://react.dev/reference/react/useId) is used (stable across SSR hydration for the same tree).

### `reactHook`  
Function to invoke additional React hooks in the resulting component.   

The wrapper calls `reactHook` after resolving the payload and creating or retrieving the model. Use [`getPayload`](#getpayload) to transform input data. A MobX update can render the observed view without running this wrapper hook again.

Example:   
```tsx
import { ViewModelBase } from "mobx-view-model";
import { withViewModel, type WithViewModelReactHook } from "mobx-view-model-react";
import { useDebugValue } from "react";

const useSuperReactHook: WithViewModelReactHook = (props) => {
  useDebugValue(props.payload);
}

class YourVM extends ViewModelBase {}

const Component = withViewModel(YourVM, () => {
  return <div>1</div>
}, {
  reactHook: useSuperReactHook,
})
```

### `fallback`   
On the client, `mount()` starts in a layout effect. For classes with the [`ViewModel`](/api/view-models/interface) lifecycle, the wrapper can show `fallback` while [`willMount()`](/api/view-models/base-implementation#willmount-void) or `mount()` is pending. The client renders [`ViewModelSimple`](/api/view-models/view-model-simple) immediately, so handle its loading state in the view.

During server rendering on React 19+ with [`mode: 'ssr'`](/api/view-models/view-models-config#mode), the hook passes the mount promise to [`use()`](https://react.dev/reference/react/use). This suspends rendering before the wrapper can show `fallback`. Wrap the tree in [`Suspense`](https://react.dev/reference/react/Suspense) to show loading UI while the server waits. On React 18, the wrapper can render its own `fallback` for a pending `ViewModel`.

Example:   
```tsx{5,12,13,14}
class YourVM extends ViewModelBase {
  protected async willMount() {
    await sleep(1000);
    await fetchData();
  }
}

const Component = withViewModel(YourVM, () => {
  return <div>1</div>
}, {
  fallback: () => {
    return <div>loading...</div>
  }
})
```

### `vmConfig`  
Additional configuration for the `ViewModel`.   
[See `viewModelsConfig` for details](/api/view-models/view-models-config)  

### `ctx`  
Object that contains static, unique data for this HOC call.   

### `anchors`  
Additional React component anchors for the same VM instance.  
When you pass anchor components here, `useViewModel(AnchorComponent)` will return this VM when the connected component is mounted.  
Useful when multiple components need to access the same ViewModel instance.

The default store calls [`link()`](/api/view-model-store/interface#link) with the configured anchors when [`connect()`](/api/view-model-store/interface#connect-instance-config) registers the instance.

Example:
```tsx
const Anchor = () => null;
const Component = withViewModel(VM, View, {
  anchors: [Anchor],
});
// useViewModel(Anchor) returns the same VM as View receives
```

### `connect(anchor)`  
Registers additional anchors dynamically.  
Each anchor is added to `config.anchors`; `useViewModel(anchor)` will return this VM when the connected component is mounted.  
Use `connect()` when the anchor is defined elsewhere.

Example:
```tsx
const Anchor = () => null;
const Component = withViewModel(VM, View, { id: 'page' }).connect(Anchor);

// In another component:
const model = useViewModel(Anchor); // returns the same VM as View receives
```

##  Usage  

### 1. Basic Usage (Default Configuration)  

```tsx
export const YourComponent = withViewModel(VMClass, ViewComponent);
```

### 2. Custom Configuration   
```tsx
export const YourComponent = withViewModel(VMClass, ViewComponent, {
  vmConfig: {}, // vmConfig
  ctx: {}, // internal object used as cache key source inside this HOC
  factory: (config) => new config.VM(config), // factory method for creating VM instances
  fallback: () => <div>loading</div>, // fallback while your VM is mounting/loading
  getPayload: (props) => props.payload, // function to get payload data from props
  id, // unique id if you need to create 1 instance of your VM
  anchors: [], // additional components for useViewModel lookup
  reactHook: (allProps, ctx, viewModels) => void 0, // hook for integration inside render HOC component  
})
```

#### Examples:  

```tsx
import { ViewModelBase } from "mobx-view-model";
import { ViewModelProps, withViewModel } from "mobx-view-model-react";
import { observable, action } from "mobx";

class VM extends ViewModelBase {
  @observable
  accessor value = '';

  @action
  setValue = (value: string) => {
    this.value = value;
  }
}

export const YourComponent = withViewModel(VM, ({ model }: ViewModelProps<VM>) => {
  return (
    <div>
      <input
        value={model.value}
        onChange={e => model.setValue(e.target.value)}
      />
    </div>
  )
});


export const AnotherComponent = withViewModel(VM, ({ model }) => {
  return (
    <div>
      <input
        className="bg-[red]"
        value={model.value}
        onChange={e => model.setValue(e.target.value)}
      />
    </div>
  )
})
```

## `lazy()` and `Suspense`

[`lazy()`](https://react.dev/reference/react/lazy) works with `withViewModel`. When you use a [`ViewModelsProvider`](/react/api/view-models-provider), [`useCreateViewModel`](/react/api/use-create-view-model) stages new VMs during render and connects them to the store on commit. A retry can reuse a staged or committed instance with the same ID. A new `useId()` identifies a separate instance.

For several instances of the **same** VM class under the **same** parent in unusual remount scenarios, pass an explicit [`id`](#id) per instance.

You can still use `loadable()` from `react-simple-loadable` (or similar) and register the wrapper via [`connect()`](#connect-anchor) when you need anchor lookup on the lazy wrapper.

On **React 19+** with [`mode: 'ssr'`](/api/view-models/view-models-config#mode), a [`Suspense`](https://react.dev/reference/react/Suspense) boundary handles async mounting on the server. During hydration the wrapper first renders the server view, then checks client readiness after commit. On **React 18** use [`fallback`](#fallback) or check `isMounted` directly.

### Concurrent Mode

On the client, a hidden or suspended render can keep its VM while other components commit. Store-backed VMs are registered at commit. Without a store, each pending render holds a reference to its VM. When React commits that render, its cleanup effect takes over the reference and releases it on unmount.

For a render discarded before commit without a store, `FinalizationRegistry` releases the reference when the hook owner is garbage-collected. The timing is nondeterministic. Without this API, a timer releases each pending reference after 10 seconds. Committing a hidden React 19 `Activity` cancels the timer even if its layout effects are deferred. A render that takes longer than the grace period to commit may still lose constructor subscriptions. Start subscriptions that require deterministic teardown in `mount()` and dispose them in `unmount()`.

## Generic types for your wrapped `ViewModel` in this HOC   

When using this HOC you can run into a limitation: you cannot pass generic types for your `ViewModel`. For example:   

```tsx{3,9}
type JediType = 'defender'  | 'guard' | 'consul'

export class JediVM<TJediType extends JediType> extends ViewModelBase<{ jedi: TJediType }> {
  get jediType() {
    return this.payload.jedi;
  }
}

const Jedi = withViewModel<JediVM<JediType>>(JediVM, ({ model }) => {
  return (
    <div>
      {model.jediType}
    </div>
  )
})

<Jedi payload={{ jedi: 'defender' }} />
// Anyway `TJediType` will be `JediType`, but should be 'defender'
```

To enable generic types you need to cast the output `Jedi` component to a specific type:   

```tsx{1,7-9}
const Jedi = withViewModel(JediVM<JediType>, ({ model }) => {
  return (
    <div>
      {model.jediType}
    </div>
  )
}) as unknown as <TJediType extends JediType>(
  props: VMComponentProps<JediVM<TJediType>>,
) => React.ReactNode
```

This can be helpful if you need to customize the `payload` of your `ViewModel` based on generic types.  
