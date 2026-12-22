# DevTools

Use DevTools to find a ViewModel, see what changed and try a fix while the app is running. Start with the popup on this page. For your own app, choose the [Chrome extension](#chrome-devtools-extension) if you want to keep the inspector beside the page, or [add the popup](#in-page-popup) to a development build.

<div id="search-and-change-history"></div>

## Try the counter on this page

1. Click the floating **ViewModels** button or press **Ctrl+F12** (**Cmd+F12** on Mac). You'll see 13 live ViewModels. If you're using the Chrome extension, select **Documentation**.
2. Search for `docs-demo-counter`. Expand **DocsDemoCounterVM** if needed. Hover over `count` and click **Watch property changes**. The first entry is the current value, `42` on a fresh page.
3. On `increment`, click **Call**. Leave the arguments empty and click **Call function**. Check that `count` is now `43`.
4. Click **Edit** on `count`, type `44` and press **Enter**. The watch history should now show three values. Press **Escape** to cancel an unfinished edit.

![The popup after searching for docs-demo-counter and watching count change from 42 to 44](/devtools-screen-2.png)

Expand the counter's own `history` array. Only `increment()` recorded the previous count there. Editing `count` directly skipped that method. The inspector's watch picked up both changes.

Try setting `count` to `999`. The computed value `isAtMax` turns true. Call `reset` to set the count to zero, or reload this page to start the demo over.

<div id="connected-viewmodels"></div>

## Find a value

Clear the search to see the tree again. Expand **DocsDemoNavVM** to find its breadcrumb and API section. Switch to the flat list if you don't know the parent.

![The popup showing parent and child ViewModels in the documentation demo](/devtools-screen-1.png)

Search by class name, instance ID or property. For a nested value, type a dot after the property name to see suggestions. Try `history.` on the counter. In an app with a `preferences` object, try `preferences.currency` or `preferences['currency']`.

**Group VM properties** puts base members under **⚙️ _vm properties_** and leaves them out of search and suggestions. To search them, turn grouping off in **Settings** and enable **Show internals**.

## What happens when you make a change?

The inspector works on live objects. The Chrome extension processes inspection data locally, but your app can still save changes or send requests. Use a test account and data you can change safely. **Copy** puts a value on your clipboard. Saving a reference in Chrome makes the live object available as `$temp1`, `$temp2` and so on in the page console.

- **Edit** an observable or **Toggle** a boolean to change the app's state. MobX reactions still run and interceptors can reject or adjust your edit.
- **Call** runs the actual method. Enter arguments as you would between parentheses, for example `"blue", 2`. Only run code you trust.
- **Force update bound view** refreshes the model's observable and computed fields. It can call `setPayload` with a shallow copy of an object or array payload and trigger lifecycle code. Ordinary field edits skip this step.

### Computed values and getters

To test a calculation, edit its inputs first. Editing `isAtMax` itself pins the result, even if the computed property has a setter. Changing `count` will no longer recalculate that result on this instance. Recreate the model or reload the page to run the original calculation again.

The same debugging override is available for some ViewModel getters without setters. Imagine these getters on a model where `state.count` is observable.

```ts
get count() {
  return this.state.count;
}

get doubleCount() {
  return this.count * 2;
}
```

Set `state.count` to `5` to see `count` become `5` and `doubleCount` become `10`. If you override `doubleCount` with `20`, both inputs stay at `5`. Reload or create a new instance to clear the override.

::: warning Plain getters
DevTools can override a plain getter only on the ViewModel itself and only if it can track the getter's MobX dependencies. If DevTools can't access or track them (for example, in an isolated MobX runtime), edit the source observable (`state.count`) instead.

When DevTools refreshes views after the first override, autoruns that read the same observables may run again even if the source values haven't changed.
:::

Use **Edit** and press **Enter** or click **Apply**. Enter strings in quotes and use JSON for objects and arrays.

Editing a field in a fresh plain object or array pins a copy on the nearest computed property or supported ViewModel getter. Further edits replace the pinned value and notify observers, even after you replaced the whole object or array. The original inputs stay unchanged. If DevTools cannot pin a temporary snapshot, it reports an error and keeps your draft open.

Nested edits on shared observable objects and class instances apply in place. Plain getters that return the same object also keep that reference.

## Chrome DevTools extension

You can use either Chrome panel without adding a popup to your app.

1. In a [DevTools release](https://github.com/js2me/mobx-view-model/releases?q=mobx-view-model-devtools) from 0.6.0 onward, open **Assets**. Download and extract `mobx-view-model-chrome-extension-<version>.zip`. Current builds use the DevTools release version in the filename and the extension manifest.
2. In Chrome 116 or later, open `chrome://extensions`, enable **Developer mode** and click **Load unpacked**. Select the extracted folder containing `manifest.json`.
3. Check **Site access** in the extension's settings. Chrome requests access to HTTP and HTTPS sites on install or update. You can limit access to the sites you debug.
4. Open your app. Choose **MobX View Models** from the side panel menu or pin the extension and click its toolbar icon. Since extension 0.2.1, the side panel follows the active tab in that window on allowed sites.

![The Chrome side panel beside the demo with the Documentation store selected](/devtools-chrome-side-panel.png)

To stay with one page, open Chrome DevTools on it and select **View Models**. Check the **»** menu if the tab is hidden. Both panels can be open at once. Each has its own store selection, search and watches.

Select a store by name and number. The badge counts live models. Expand **Store data** for fields on the store itself.

![The View Models tab in Chrome DevTools with two stores and a live count editor](/devtools-chrome.png)

To [build from source](https://github.com/js2me/mobx-view-model/tree/master/packages/chrome-extension#build-from-source), run `pnpm install` and `pnpm build:extension` at the repository root. Load `packages/chrome-extension/dist` as the unpacked folder.

### Name a store or share extra data

To identify a store in Chrome, register it in development after you create it. Use the [DevTools package](#option-3-package-dependency) and import its inspector entry point. This works without mounting a popup.

```ts
import { registerDevtoolsSource } from 'mobx-view-model-devtools/inspector';

const disconnect = registerDevtoolsSource({
  store: viewModelStore,
  name: 'Checkout',
  extras: { cart },
});

// Call this when the app tears down.
export function stopInspection() {
  disconnect();
}
```

Look for **Checkout** in the store picker and `cart` under **Extras**. Share only the objects you need. Calling `disconnect()` removes this registration. Chrome can still discover the store through the core or Vite plugin.

<div id="installation"></div>

## In-page popup

The [DevTools package](https://github.com/js2me/mobx-view-model/tree/master/packages/devtools) is still in development. Its API may change.

Choose one setup below. Keep it in development. The standalone script and Vite plugin expose `globalThis` under **Extras** and switch the popup to the latest store they connect.

<div id="option-4-—-vite-plugin"></div>

### Vite plugin {#option-4-vite-plugin}

Install the [Vite plugin](/other/vite-plugin#installation) and enable the popup in `vite.config.ts`. The plugin connects stores automatically during development.

```ts
import { mobxVmVitePlugin } from 'mobx-view-model-vite-plugin';

export default {
  plugins: [mobxVmVitePlugin({ devtools: true })],
};
```

<div id="option-1-—-async-script-recommended"></div>

### Standalone script {#option-1-async-script-recommended}

Add this tag to your development HTML. You don't need to install a package.

```html
<script
  async
  crossorigin="anonymous"
  src="https://unpkg.com/mobx-view-model-devtools/auto.global.js"
></script>
```

<div id="option-2-—-dynamic-fetch"></div>

If you share the same HTML across builds, load the script conditionally in your browser entry point. This example uses Vite's development flag.

```ts
if (import.meta.env.DEV) {
  const script = document.createElement('script');
  script.src = 'https://unpkg.com/mobx-view-model-devtools/auto.global.js';
  script.crossOrigin = 'anonymous';
  script.async = true;
  document.head.appendChild(script);
}
```

### Connect a store yourself {#option-3-package-dependency}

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

<div id="connecting-to-a-viewmodelstore"></div>
<div id="example"></div>

Pass the [store](/api/view-model-store/overview) your app uses. If you already have one, skip the constructor below. A new, empty store won't show models from another store.

```ts
import { ViewModelStoreBase } from 'mobx-view-model';
import { ViewModelDevtools } from 'mobx-view-model-devtools';

const viewModelStore = new ViewModelStoreBase();
const popup = ViewModelDevtools.connect(viewModelStore);

// Call this when the app tears down.
export function removePopup() {
  popup.destroy();
}
```

<div id="connecting-extra-data"></div>
<div id="development-only-setup"></div>

For a development-only import, use your bundler's development flag. Here `cart` is an existing object you want to inspect alongside the models.

```ts
if (import.meta.env.DEV) {
  let disposed = false;
  let popup: { destroy(): void } | undefined;

  import.meta.hot?.dispose(() => {
    disposed = true;
    popup?.destroy();
  });

  import('mobx-view-model-devtools').then(({ ViewModelDevtools }) => {
    if (disposed) return;
    popup = ViewModelDevtools.connect(viewModelStore);
    ViewModelDevtools.connectExtras({ cart });
  });
}
```

## Core compatibility

The standalone script finds stores on tested core versions **8.10.1, 9.3.16, 10.2.2 and 11.x**. It works before or after the app loads, including when the app uses an isolated MobX runtime. If the app loads first, the script can pick up the most recently announced store.

Core **8.0.0** has no global store creation hook. [Connect the popup explicitly](#option-3-package-dependency) or [register a source for Chrome](#name-a-store-or-share-extra-data). The package connection is tested with both 8.0.0 and 8.10.1.

## Stop inspecting

- Watches can still record changes while the popup is closed. Click **Stop watching property changes** on each watched row, or call `popup.destroy()` to remove the popup and stop all its watches and timers.
- To keep the popup from coming back, remove the script or connection code, or set `devtools: false` in Vite and restart the dev server.
- Close both Chrome panels to stop their updates. Restrict **Site access**, disable the extension or remove it in `chrome://extensions`. See the [extension privacy policy](/other/chrome-extension-privacy) for storage details.

Reload the page to reset the debugging session. Closing a panel doesn't undo edits. Reloading can't reverse a request, erase saved app data or clear the clipboard.

## Troubleshooting

**Chrome shows no stores.** Check site access and open the app directly in an HTTP or HTTPS tab. Chrome restricts internal pages. The inspector looks in the main document, so open an embedded app in its own tab.

**One store is missing.** The current browser core [tracks live stores](/api/view-models/view-models-config#hooks-getstores) with weak references. Chrome also reads the Vite plugin's list and popup connections. With older creation hooks, both panels can see the last announced store and live stores discovered while either panel was open. Open the panel before reloading the app or register the missing store explicitly.

**The popup is empty.** Clear the search, check which store you connected and open the screen that mounts your model. If the button itself is missing, check that your development flag is on and the browser loaded the script. Use the package if your site blocks the CDN.

**An edit fails.** Check the notification. If the value changed or disappeared, reopen the editor on the current row. On pages that block `unsafe-eval`, try JSON such as `"blue"` or `{"count": 2}`. The editor also accepts `undefined`, `NaN`, `Infinity`, `-Infinity` and decimal BigInts such as `42n`. Other expressions may be blocked.

**Can't override a plain getter?** MobX builds with mangled internal property names may also prevent DevTools from tracking dependencies. Try editing the source observable.

**Watch history restarted.** Chrome keeps history in memory. When you switch away and return, a watch can restart at the current value. Loading a new document starts a new session.
