# `useCreateViewModel` hook  

<ReactImportDeprecationWarning />

A hook that connects a [ViewModel](/api/view-models/overview) (or `ViewModelSimple`) to the React render tree, providing seamless MobX integration.  
It shares its lifecycle implementation with [`withViewModel()`](/react/api/with-view-model).

## API Signature
```tsx
function useCreateViewModel<VM extends AnyViewModel>(
  ViewModelClass: Class<VM>,
  payload?: ViewModelPayload<VM>,
  config?: UseCreateViewModelConfig<VM>
): VM;
```

## Configuration

| Option | Description |
| --- | --- |
| `id` | Stable instance id. Defaults to React [`useId()`](https://react.dev/reference/react/useId). |
| `factory` | Custom factory (same idea as [`viewModelsConfig.factory`](/api/view-models/view-models-config#factory)). |
| `vmConfig` | Per-instance [`ViewModelsConfig`](/api/view-models/view-models-config) overrides. |
| `ctx` | Extra context object passed into create config. |
| `anchors` | Extra lookup anchors for [`useViewModel`](/react/api/use-view-model). |
| `props` | Original component props forwarded into create config. |

When a [`ViewModelStore`](/api/view-model-store/interface) is present (via [`ViewModelsProvider`](/react/api/view-models-provider)), the hook creates the VM in React's render-phase registry on the client and registers it with the store's `connect()` method only when the component's commit effect runs. React hooks and VM instances created by the hook can read this registry during render; direct reads from the core store see only committed VM instances. A render pass discarded by React (for example, a duplicate fiber under `Suspense` in React 19) therefore never mutates the store or leaves an orphaned VM behind. Otherwise the hook creates the instance via `factory` / global config and calls `init` / `mount` locally. Cleanup uses [`unmount`](/api/view-model-store/interface#unmount-instance) (with store) or `unmount()` (without).

The store resolves the registration key through `generateId()` before any resource read. Consumers that share a key reuse the same model. On the client, React applies updates to a shared model at commit so that a discarded render cannot replace its payload. The last mounted consumer releases the model.

Keep [`ViewModelsProvider.value`](/react/api/view-models-provider) stable while the component is mounted. To switch stores, remount the provider subtree. See [concurrent rendering](/react/api/with-view-model#concurrent-mode) for cleanup timing without a store.

### Updating a simple model

When a [`ViewModelSimple`](/api/view-models/view-model-simple) implements `setPayload`, the hook applies a new payload at commit and refreshes the component so it can read plain fields. Pass a stable payload reference to skip this work when the input is unchanged.

If a layout effect changes state during that refresh, the hook checks the payload's own enumerable string keys and one level of nested fields. It compares getters and setters by reference without calling them. It permits one follow-up update. For changes that affect only a callback or deeply nested data, include a top-level value such as a revision number so the hook can distinguish the change from an inline object created on every render.

::: tip SSR
With [`viewModelsConfig.mode = 'ssr'`](/api/view-models/view-models-config#mode) on **React 19+**, the server waits for an async `mount()` or `willMount()` with React [`use()`](https://react.dev/reference/react/use). Wrap the tree in [`Suspense`](https://react.dev/reference/react/Suspense) to show loading UI while the server waits.

Client mounting starts in a layout effect after the first render commits. Supply the same initial data on the server and the client.

For models with the [`ViewModel`](/api/view-models/interface) lifecycle, [`withViewModel`](/react/api/with-view-model) tracks readiness during hydration. On **React 18**, which lacks `use()`, configure a [`fallback`](/react/api/with-view-model#fallback) for async mounting. When calling the hook directly, check `model.isMounted`.

The wrapper renders `ViewModelSimple` immediately on the client. If it needs async data, track loading state in the model and check it in the view.
:::

##  Usage  

### 1. Basic Usage (Default Configuration)  
```tsx
import { useCreateViewModel } from "mobx-view-model-react";
import { observer } from "mobx-react-lite";

export const YourComponent = observer(() => {
  const model = useCreateViewModel(YourVM);
  return null;
});
```

### 2. Usage with payload
```tsx
import { useCreateViewModel } from "mobx-view-model-react";
import { observer } from "mobx-react-lite";

export const YourComponent = observer(() => {
  const model = useCreateViewModel(YourVM, { userId: '1' });
  return null;
});
```

### 3. Custom Configuration
```tsx
import { useCreateViewModel } from "mobx-view-model-react";
import { observer } from "mobx-react-lite";

export const YourComponent = observer(() => {
  const model = useCreateViewModel(YourVM, {}, {
    ctx: {}, // extra create-config context
    id: 'your-component', // explicit id for one shared VM instance
    anchors: [], // additional components for useViewModel lookup
  });
  return null;
});
```


### Example:  

```tsx
import { ViewModelBase } from "mobx-view-model";
import { useCreateViewModel } from "mobx-view-model-react";
import { observer } from "mobx-react-lite";
import { observable, action } from "mobx";

class VM extends ViewModelBase {
  @observable
  accessor value = '';

  @action
  setValue = (value: string) => {
    this.value = value;
  }
}

export const YourComponent = observer(() => {
  const model = useCreateViewModel(VM)

  return (
    <div>
      <input value={model.value} onChange={e => model.setValue(e.target.value)} />
    </div>
  )
})
```
