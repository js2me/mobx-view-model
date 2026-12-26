---
"mobx-view-model-react": minor
---

Add optional `memo: true` to `withViewModel` and `withPropsViewModel` to skip unchanged wrappers. Reduce redundant hydration renders and store lookups. Preserve shared view models across concurrent renders, clean up discarded renders without FinalizationRegistry, and forward refs correctly on React 18 and 19.

Handle payload changes batched with a direct `useCreateViewModel` refresh for simple models, including updates from a layout effect.

Keep `OnlyViewModel` usable in JSX with React 18 types and allow bundlers to remove unused model creation code.
