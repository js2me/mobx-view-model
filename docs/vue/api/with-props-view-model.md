# `withPropsViewModel`

Like `mobx-view-model-solid`, this is `withViewModel` with all component props used as the model payload. Pass payload fields directly rather than nesting them under `payload`.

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

If the model has a field named `payload`, the view receives that field directly as `props.payload`. The same value is available at `props.model.payload.payload`.

The optional third argument accepts the same configuration as `withViewModel`, except `getPayload`. The resulting component supports `.connect(anchor)` and typed `useViewModel(User)` lookup.
