# `withPropsViewModel`

`withPropsViewModel(VM, render, config?)` uses the component props as the model payload. Pass the payload fields directly on the component.

```ts
import { ViewModelBase } from 'mobx-view-model';
import { withPropsViewModel } from 'mobx-view-model-vue';
import { h } from 'vue';

class UserVM extends ViewModelBase<{ userId: string }> {}

export const User = withPropsViewModel(UserVM, ({ model, userId }) =>
  h('div', model.payload.userId),
);
```

```vue
<template>
  <User :userId="userId" />
</template>
```

Adding, replacing or removing a top-level prop sends a fresh shallow payload to `setPayload` on the same model. This also works for simple models. To signal a change inside a nested object, replace that prop with a new object.

The rendered view reserves the name `payload`, as in React. If the model has a field named `payload`, read it through `model.payload.payload`.

The optional third argument accepts the same configuration as `withViewModel`, except `getPayload`. The resulting component supports `.connect(anchor)` and typed `useViewModel(User)` lookup.
