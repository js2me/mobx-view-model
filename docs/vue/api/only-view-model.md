# `OnlyViewModel`

Creates a [`ViewModel`](/api/view-models/interface) and renders its children when the model is mounted. The default scoped slot receives `{ model }`. You can also pass a `children(model)` render function or omit the content entirely.

## Props

- `model` — class constructor (required)
- `payload` — required by TypeScript for models with required fields. For models with optional fields, an omitted payload defaults to an empty object.
- `config` — optional [`UseCreateViewModelConfig`](/vue/api/use-create-view-model#configuration)

## Example

```vue
<script setup lang="ts">
import { ViewModelBase } from 'mobx-view-model';
import { OnlyViewModel } from 'mobx-view-model-vue';

class TestVM extends ViewModelBase {
  foo = 100;
}
</script>

<template>
  <OnlyViewModel :model="TestVM" v-slot="{ model }">
    <span>{{ model.foo }}</span>
  </OnlyViewModel>
</template>
```

```vue
<OnlyViewModel :model="TestVM" />
```
