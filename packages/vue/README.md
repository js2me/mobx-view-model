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

The public API follows `mobx-view-model-react`. Use `useCreateViewModel(VM, payload, config, props)` during setup, and `useViewModel()` to read the active model. A `ViewModelsProvider` enables typed component lookups, `.connect(anchor)` and shared models. `OnlyViewModel` renders a slot or a `children(model)` callback.

The `reactHook` option runs during Vue setup. Set `forwardRef: true` to pass a ref through the wrapper. The package only needs Vue, MobX and the core runtime.

See the [Vue integration guide](https://js2me.github.io/mobx-view-model/vue/integration) and [SSR setup](https://js2me.github.io/mobx-view-model/vue/ssr).
