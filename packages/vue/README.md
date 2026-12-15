# mobx-view-model-vue

Vue 3.5+ bindings for mobx-view-model, compatible with MobX 6.12.4+ and 7.

```sh
pnpm add mobx-view-model mobx-view-model-vue mobx vue
```

## Quick start

```vue
<script setup lang="ts">
import { h, ref } from 'vue';
import { ViewModelBase } from 'mobx-view-model';
import { withPropsViewModel } from 'mobx-view-model-vue';

class GreetingVM extends ViewModelBase<{ name: string }> {
  get greeting() {
    return `Hello, ${this.payload.name}!`;
  }
}

const name = ref('Ada');
const Greeting = withPropsViewModel(GreetingVM, ({ model }) =>
  h('p', model.greeting),
);
</script>

<template>
  <input v-model="name" />
  <Greeting :name="name" />
</template>
```

`withPropsViewModel` passes the component props to the model as its payload. For an explicit `payload` prop use `withViewModel(VM, render, config)`. Both wrappers track MobX reads and manage the model lifecycle.

The Solid-style API also includes `useCreateViewModel`, typed `useViewModel(Component)` lookups, `.connect(anchor)`, providers and `OnlyViewModel`. Vue supports slots, refs, computed payloads, `vueHook` and `observer` for manually connected components.

See the [Vue integration guide](https://js2me.github.io/mobx-view-model/vue/integration) and [SSR setup](https://js2me.github.io/mobx-view-model/vue/ssr).
