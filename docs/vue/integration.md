---
id: vue-integration-guide
title: Vue integration guide
sidebar_label: Integration
sidebar_position: 1
slug: /vue/integration
---

# Integration with Vue

Install the bindings with Vue 3.5+ and MobX 6.12.4+ or 7.

```sh
pnpm add mobx-view-model mobx-view-model-vue mobx vue
```

## 1. Connect ViewModel with View

Choose how the component creates its [ViewModel](/api/view-models/interface).

- [`withViewModel()`](/vue/api/with-view-model) — recommended way
- [`withPropsViewModel()`](/vue/api/with-props-view-model) — all props become the model payload
- [`useCreateViewModel()`](/vue/api/use-create-view-model) — create a model in Vue setup

## 2. Render in the Vue tree

### Using [`withViewModel()`](/vue/api/with-view-model)

Render the component returned from `withViewModel`. Pass `payload` as a prop when your view model expects a payload.

```vue
<script setup lang="ts">
import { ViewModelBase } from 'mobx-view-model';
import { withViewModel } from 'mobx-view-model-vue';
import { defineComponent, h, type PropType } from 'vue';

class YourComponentVM extends ViewModelBase {}

const YourComponent = withViewModel(
  YourComponentVM,
  defineComponent({
    props: { model: { type: Object as PropType<YourComponentVM>, required: true } },
    setup(props) {
      return () => h('div', props.model.id);
    },
  }),
);
</script>

<template>
  <YourComponent />
</template>
```

You can also pass a separate view component as the second argument. The wrapper forwards the props except `payload` and injects `model`.

### Using [`useCreateViewModel()`](/vue/api/use-create-view-model)

Call the composable inside `setup` or `<script setup>`. For a static field like the model ID, a template can use the model directly.

```vue
<script setup lang="ts">
import { ViewModelBase } from 'mobx-view-model';
import { useCreateViewModel } from 'mobx-view-model-vue';

class YourComponentVM extends ViewModelBase {}

const model = useCreateViewModel(YourComponentVM);
</script>

<template>
  <div>{{ model.id }}</div>
</template>
```

For a view that reads MobX observables, use [`withViewModel`](/vue/api/with-view-model) or [`withPropsViewModel`](/vue/api/with-props-view-model). Both wrappers automatically track reads during rendering.

## 3. _[Optional]_ Use [ViewModelStore](/api/view-model-store/interface)

[ViewModelStore](/api/view-model-store/interface) lets you look up and access view model instances across the tree.

1. Create an instance of `ViewModelStore` (for example `ViewModelStoreBase`).
2. Wrap your app with [`ViewModelsProvider`](/vue/api/view-models-provider).

```vue
<script setup lang="ts">
import { ViewModelStoreBase } from 'mobx-view-model';
import { ViewModelsProvider } from 'mobx-view-model-vue';

const vmStore = new ViewModelStoreBase();
</script>

<template>
  <ViewModelsProvider :value="vmStore">
    <!-- app -->
  </ViewModelsProvider>
</template>
```

With a store in place, you can use [`useViewModel()`](/vue/api/use-view-model) with a lookup argument (ID, class constructor, or anchor component).

::: tip [`isMounted`](/api/view-models/interface#ismounted-boolean) state

[`mount()`](/api/view-models/interface#mount-void-promise-void) starts during setup. Synchronous full models are ready on the first render. `withViewModel` and `withPropsViewModel` show a fallback while a full model mounts asynchronously. `OnlyViewModel` hides its content until the model is ready. The `useCreateViewModel` composable itself returns immediately and does not gate rendering. Simple models render immediately.

:::

::: warning Lifecycle ownership

[`useCreateViewModel()`](/vue/api/use-create-view-model) and the components that use it manage mounting and cleanup. Avoid calling these methods a second time.

For models you own manually, call `await model.mount?.()` and choose cleanup according to how you obtained the model.

- `store.define(config)` registers or reuses a model. Call `store.unmount(model)` when its last owner releases it.
- `store.create(config)` returns an unregistered instance. Call `model.unmount?.()` directly. Passing that instance to `store.unmount` can remove a different registered model with the same ID.

:::

## Shared API with React

The bindings follow the same calls as `mobx-view-model-react`.

```ts
withViewModel(VM, render, config);
withPropsViewModel(VM, render, config);
useCreateViewModel(VM, payload, config, props);
useViewModel(ConnectedComponent);
```

Use Vue components, render functions or JSX for the view. The option names `reactHook` and `forwardRef` match the React package. The hook runs in Vue setup and receives the live props, context, store and forwarded ref.

For direct context access, pass `ViewModelsContext` or `ActiveViewModelContext` to Vue's `inject`. The [provider guide](/vue/api/view-models-provider) shows how to supply these values.
