# `withPropsViewModel` HOC

<ReactImportDeprecationWarning />

Same as [`withViewModel`](/react/api/with-view-model), but **component props are the ViewModel payload**.

You write `<Page userId="1" />` instead of passing a nested `payload` prop.

Under the hood it is `withViewModel` with `getPayload: (props) => props`. Everything else — `observer()`, SSR, `fallback`, `anchors`, `connect()` — works the same. See [`withViewModel`](/react/api/with-view-model) for details.

::: info This HOC wraps your view component into `observer()` HOC!
Same as `withViewModel`: the render function is always wrapped with [`observer()`](https://mobx.js.org/api.html#observer).
:::

## Signature

```tsx
withPropsViewModel(ViewModelClass, ViewComponent, config?)
```

`config` is [`ViewModelHocConfig`](/react/api/with-view-model#configuration) without `getPayload`.

## Usage

Define payload on the ViewModel. Type the view with [`ViewModelProps`](/react/api/with-view-model#usage) — do not duplicate payload fields there.

```tsx
import { ViewModelBase } from 'mobx-view-model';
import { withPropsViewModel, type ViewModelProps } from 'mobx-view-model-react';

interface Payload {
  userId: string;
}

class PageVM extends ViewModelBase<Payload> {}

interface PageViewProps extends ViewModelProps<PageVM> {}

export const Page = withPropsViewModel(PageVM, ({ model }: PageViewProps) => {
  return <div>{model.payload.userId}</div>;
});

<Page userId="1" />
```

Optional payload fields work as usual — the component can be rendered with no props or with a subset of them.

```tsx
interface Payload {
  title?: string;
}

class TitleVM extends ViewModelBase<Payload> {}

export const Title = withPropsViewModel(TitleVM, ({ model }) => (
  <div>{model.payload.title ?? 'untitled'}</div>
));

<Title />
<Title title="hello" />
```

### Configuration

Set [`memo: true`](/react/api/with-view-model#memo) to skip the wrapper and its payload update when every prop stays the same. For example, in a list of `<Page userId={id} />` elements, React can skip rows whose `userId` is unchanged. The view still observes MobX data.

```tsx
export const Page = withPropsViewModel(
  PageVM,
  () => <div>...</div>,
  {
    memo: true,
    fallback: () => <div>loading...</div>,
  },
);
```

All [`withViewModel` config options](/react/api/with-view-model#configuration) except `getPayload`.

## Notes

- [`lazy()`](https://react.dev/reference/react/lazy) / [`Suspense`](https://react.dev/reference/react/Suspense) — [same as `withViewModel`](/react/api/with-view-model#lazy-and-suspense).
- Generic ViewModel types — [same caveats as `withViewModel`](/react/api/with-view-model#generic-types-for-your-wrapped-viewmodel-in-this-hoc).
