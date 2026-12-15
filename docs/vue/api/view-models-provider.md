# `ViewModelsProvider` and `ActiveViewModelProvider`

## `ViewModelsProvider`

Provides a [ViewModelStore](/api/view-model-store/overview) instance to the Vue subtree via `provide` / `inject`, enabling [`useViewModel()`](/vue/api/use-view-model) lookups by id, class, or anchor.

### Props

```ts
type ViewModelsProviderProps = {
  value: ViewModelStore;
  children?: VNodeChild;
};
```

### Usage

```vue
<script setup lang="ts">
import { ViewModelStoreBase } from 'mobx-view-model';
import { ViewModelsProvider } from 'mobx-view-model-vue';

const vmStore = new ViewModelStoreBase();
</script>

<template>
  <ViewModelsProvider :value="vmStore">
    <slot />
  </ViewModelsProvider>
</template>
```

## `ActiveViewModelProvider`

Provides the active model to descendants. This lets a child call [`useViewModel()`](/vue/api/use-view-model) without arguments outside a `withViewModel` subtree.

### Props

```ts
type ActiveViewModelProviderProps = {
  value: AnyViewModel | AnyViewModelSimple;
  children?: VNodeChild;
};
```

### Usage

```vue
<script setup lang="ts">
import { ViewModelBase } from 'mobx-view-model';
import { ActiveViewModelProvider, useCreateViewModel } from 'mobx-view-model-vue';
import ChildThatCallsUseViewModelWithoutArgs from './ChildThatCallsUseViewModelWithoutArgs.vue';

class PageVM extends ViewModelBase {}
const model = useCreateViewModel(PageVM);
</script>

<template>
  <ActiveViewModelProvider :value="model">
    <ChildThatCallsUseViewModelWithoutArgs />
  </ActiveViewModelProvider>
</template>
```

Provider values are stable for the lifetime of their subtree. To switch the store or active model, change the provider's Vue `key` so descendants are recreated with the new context. Existing model lifecycle hooks remain tied to the store that created them.

Both providers accept a default slot or a `children` prop. In a render function you can also call them directly, for example `ViewModelsProvider({ value: vmStore, children: h(Page) })`.

## Reading the contexts

`ViewModelsContext` and `ActiveViewModelContext` are Vue injection keys. To read a context that may be absent, call `inject` inside setup.

```ts
import { inject } from 'vue';
import { ActiveViewModelContext, ViewModelsContext } from 'mobx-view-model-vue';

const store = inject(ViewModelsContext, null);
const active = inject(ActiveViewModelContext, null);
```
