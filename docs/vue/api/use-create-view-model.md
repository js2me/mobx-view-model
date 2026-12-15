# `useCreateViewModel`

`useCreateViewModel(VM, payload?, config?, props?)` creates or reuses a model inside Vue setup. It follows the argument order of `mobx-view-model-react`.

Pass the payload object directly. Models with required payload fields need a payload. To call `setPayload` when top-level fields change, wrap a plain object in `reactive()`. The hook passes class instances through unchanged to preserve their identity and methods. Mutating their fields does not trigger `setPayload`, even for a reactive class instance.

```ts
import { reactive } from 'vue';
import { ViewModelBase } from 'mobx-view-model';
import { useCreateViewModel } from 'mobx-view-model-vue';

class UserVM extends ViewModelBase<{ userId: string }> {}

// Inside setup()
const payload = reactive({ userId: '1' });
const model = useCreateViewModel(UserVM, payload);
payload.userId = '2'; // Calls setPayload on the same model during the next Vue update.
```

A synchronous model is mounted before the call returns. Asynchronous mounting starts immediately. For full models, `withViewModel` and `withPropsViewModel` show a fallback until it completes. `OnlyViewModel` hides its content until the model is ready. Simple models render immediately. The hook itself returns the instance immediately. Cleanup runs when the owning component unmounts. SSR awaits the mount promise in `ssr` mode.

## Configuration

```ts
interface UseCreateViewModelConfig<VM extends AnyViewModel> {
  id?: string | null;
  factory?: ViewModelsConfig<VM>['factory'];
  vmConfig?: ViewModelCreateConfig<VM>['vmConfig'];
  ctx?: ViewModelCreateConfig<VM>['ctx'];
  anchors?: ViewModelCreateConfig<VM>['anchors'];
  props?: ViewModelCreateConfig<VM>['props'];
}
```

The optional fourth argument supplies model props and overrides `config.props`.

```ts
const model = useCreateViewModel(UserVM, payload, {
  id: 'user-page',
  ctx: { source: 'route' },
}, props);
```

Models implementing `ViewModelSimple` also accept a payload object and an optional creation config.

When the store already contains a model with the requested ID, the composable applies the incoming payload before mounting or rendering it. A mounted model stays mounted.

If several components share a `ViewModelBase`, `this.props` follows the most recent component that supplied props. When that component unmounts, the model switches back to the previous owner's live props. The last owner releases the model from the store.

When using a store, the store-generated ID takes precedence over a simple model's initial `id`, and a custom factory for a full model must use the ID in its creation config. Without a store, the composable preserves the ID supplied by the factory.

`ViewModelStoreBase` makes component anchors available during `init` and `mount`. If setup throws synchronously, the Vue binding removes only the links it added. With a custom store that cannot roll back links, Vue registers anchors after synchronous setup succeeds and before the first render.

`useCreateViewModel` manages the model lifecycle. For views that also need to track MobX reads, use `withViewModel` or `withPropsViewModel`.

## Simple-model arguments

The full-model overload accepts `UseCreateViewModelConfig` and an optional fourth props argument. A simple model with `setPayload` accepts `useCreateViewModel(SimpleVM, payload, creationConfig?)`, where the third argument is `ViewModelCreateConfig<SimpleVM>`. A model with no payload can use `useCreateViewModel(SimpleVM)`.

```ts
// Inside setup():
const counter = reactive({ count: 1 });
const simple = useCreateViewModel(SimpleVM, counter, {
  VM: SimpleVM,
  id: 'simple-counter',
  payload: counter,
});
```
