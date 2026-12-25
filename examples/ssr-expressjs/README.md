# Example: Express + SSR + mobx-view-model

Аналог `examples/ssr-nextjs`, но без `next`:
- SSR делает `express` + `react-dom/server`.
- Гидрация на клиенте через `hydrateRoot`.
- Тот же сценарий с `RootStore`, `withRootStoreProps`, `withViewModel`.

## Run

```bash
cd examples/ssr-expressjs
pnpm install
pnpm dev
```

Open [http://localhost:3011](http://localhost:3011).

## Browser regression tests

Run these commands from the repository root after installing the workspace dependencies.

```bash
pnpm --filter mobx-view-model-example-ssr-expressjs exec playwright install chromium
pnpm test:react-browser
```

The tests build the workspace bindings, start a local SSR fixture, and exercise hydration, cart persistence and browser history in Chromium.

## Measuring the React bindings

After installing Chromium as above, run `pnpm bench:react` from the repository root. To compare two revisions, pass the other checkout's `packages` directory after building its core and React packages.

```bash
pnpm bench:react /path/to/other-checkout/packages
```

The benchmark uses production builds of React 18 and 19 in headless Chromium. It alternates the order of the two builds, discards five warm-up rounds and reports the median of 15 samples. Times cover synchronous React work through commit, excluding browser paint. Counts are per update.

| Scenario | Workload |
| --- | --- |
| `mount` | Mount 1,000 simple models without a payload setter. |
| `all` | Update all 500 rows with new payloads. |
| `lookup` | Repeat `all` with a `useViewModel(RowVM)` lookup in each row. |
| `one` | Change one of 100 rows using `withPropsViewModel`. |
| `memo` | Repeat `one` with `memo: true`. |

`sets` counts `setPayload` calls and `views` counts calls to the observed render function. Older builds that lack the `memo` option treat `memo` like `one`. Compare runs on the same machine with other workloads paused.
