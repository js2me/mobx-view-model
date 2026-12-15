# DevTools

::: warning Work in Progress
`mobx-view-model-devtools` is currently a **WIP** project. The API and features may change at any time.
:::

A standalone devtools panel for inspecting and debugging your `ViewModel` instances in real time.

Open the floating **ViewModels** button on this site (or press `Ctrl+F12`) to try a live demo with 13 real ViewModels. Inspect parent/child models, edit the counter and try property-path search.

## Chrome DevTools extension

Use the Chrome side panel to inspect your application while you work. You can also open the **View Models** tab in DevTools. Both use the same inspector and work without the floating popup.

![The Chrome side panel showing the Documentation store, a counter editor and its change history](/devtools-chrome-side-panel.png)

1. Download `mobx-view-model-chrome-extension-<version>.zip` from **Assets** in a [DevTools release](https://github.com/js2me/mobx-view-model/releases?q=mobx-view-model-devtools) (0.6.0 or later) and extract it.
2. In Chrome 116 or later, open `chrome://extensions`, enable **Developer mode** and click **Load unpacked**.
3. Select the extracted folder containing `manifest.json`. Pin **MobX View Models** from Chrome's Extensions menu.
4. Open **MobX View Models** from Chrome's side panel menu or the toolbar icon. Starting with extension 0.2.1, the panel connects automatically when you open it, switch tabs or visit another site.

Chrome asks for access to HTTP and HTTPS sites when you install or update the extension. If you restrict **Site access** in Chrome, automatic inspection works only on allowed sites. Closing the side panel stops its inspection. See the [extension privacy policy](/other/chrome-extension-privacy) for details about local data processing and storage.

To [build from source](https://github.com/js2me/mobx-view-model/tree/master/packages/chrome-extension), run `pnpm install` and `pnpm build:extension` from the repository root and load `packages/chrome-extension/dist`.

Try it on this site. Select **Documentation**, expand **DocsDemoCounterVM** and watch `count`. Call `increment` to see the new value appear in the history. You can also expand **Store data**, edit properties and toggle booleans. Changes affect the running application.

![Chrome DevTools with two stores, a ViewModel tree and a live count editor](/devtools-chrome.png)

The current browser core exposes live stores created before you opened DevTools. The extension also uses the Vite plugin's store list. On older cores with only a creation hook, both panels can see the most recently announced store and live stores discovered while either panel was open. For a custom name, extra data or a core without hooks, register each store in development.

```ts
import { registerDevtoolsSource } from 'mobx-view-model-devtools/inspector';

const disconnect = registerDevtoolsSource({
  store: viewModelStore,
  name: 'Checkout',
  extras: { cart },
});

// Remove this registration on teardown
disconnect();
```

## In-page popup

### Connected ViewModels

The inspector shows real parent/child ViewModels, observable state, computed values and methods.

![DevTools inspecting the documentation ViewModel hierarchy in the compact glass panel](/devtools-screen-1.png)

### Search and change history

Find a model by its ID or property path, edit values and watch their changes.

![DevTools searching the counter ViewModel and showing the watch history for its count](/devtools-screen-2.png)  

Source: [mobx-view-model/packages/devtools](https://github.com/js2me/mobx-view-model/tree/master/packages/devtools)

---

## Core compatibility

The standalone script auto-discovers stores from the tested core versions **8.10.1, 9.3.16, 10.2.2 and 11.x**, in either script load order. It also supports an isolated MobX runtime in the application.

For early **8.0.0**, which has no global store-creation hook, explicitly call `ViewModelDevtools.connect(viewModelStore)` as shown in [Option 3](#option-3-package-dependency). Both the oldest and latest core 8 releases are covered by browser and TypeScript compatibility checks.

## Installation

The easiest way to inject the devtools is via a `<script>` tag — no npm install required.

### Option 1 — async script (recommended)

```html
<script
  async
  crossorigin="anonymous"
  src="https://unpkg.com/mobx-view-model-devtools/auto.global.js"
></script>
```

### Option 2 — dynamic fetch

Use this approach when you need finer control over when the script is loaded (e.g. only in development mode):

```html
<script>
  fetch('https://unpkg.com/mobx-view-model-devtools/auto.global.js').then(async response => {
    const script = await response.text();
    const scriptElement = document.createElement('script');
    scriptElement.innerHTML = script;
    document.head.appendChild(scriptElement);
  });
</script>
```

### Option 3 — package dependency {#option-3-package-dependency}

Install the devtools package with your package manager:

::: code-group

```bash [npm]
npm install mobx-view-model-devtools
```

```bash [pnpm]
pnpm add mobx-view-model-devtools
```

```bash [yarn]
yarn add mobx-view-model-devtools
```

:::

Then import and connect it directly from your application code:

```ts
import { ViewModelDevtools } from 'mobx-view-model-devtools';

ViewModelDevtools.connect(viewModelStore);
```

To keep the devtools out of production bundles, load the package only in development:

```ts
if (process.env.NODE_ENV === 'development') {
  import('mobx-view-model-devtools').then(({ ViewModelDevtools }) => {
    ViewModelDevtools.connect(viewModelStore);
  });
}
```

### Option 4 — Vite plugin

If you're using Vite, the [mobx-view-model-vite-plugin](/other/vite-plugin) can connect the devtools automatically — no manual setup required:

```ts
import { mobxVmVitePlugin } from "mobx-view-model-vite-plugin";

export default {
  plugins: [mobxVmVitePlugin({ devtools: true })],
};
```

---

## Connecting to a ViewModelStore

The automatic script and the Vite plugin subscribe to store creation and connect stores for you. The automatic script also connects the most recently created store if it loads after that store. Call `connect()` only when you import the package directly:

```ts
ViewModelDevtools.connect(viewModelStore);
```

### Example

```ts
import { ViewModelStoreBase } from 'mobx-view-model';

const viewModelStore = new ViewModelStoreBase();

ViewModelDevtools.connect(viewModelStore);
```

---

## Connecting extra data

You can also expose arbitrary data (e.g. global stores, services) alongside your ViewModels:

```ts
ViewModelDevtools.connectExtras({ foo: 'bar' });
```

This is useful for attaching a `RootStore` or any other object you want to inspect in the panel.

---

## Development-only setup

To avoid loading devtools in production, wrap the injection in a condition:

```ts
if (import.meta.env.DEV) {
  const script = document.createElement('script');
  script.src = 'https://unpkg.com/mobx-view-model-devtools/auto.global.js';
  script.crossOrigin = 'anonymous';
  script.async = true;
  document.head.appendChild(script);
}
```
