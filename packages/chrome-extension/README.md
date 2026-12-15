# View Models for Chrome DevTools

This private workspace builds a Manifest V3 extension. Load its output directly in Chrome. No npm publishing step or popup script is required.

![Two stores and a live property editor in Chrome DevTools](../../docs/public/devtools-chrome.png)

## Install from source

Use Node.js 24 and the pnpm version pinned in the root `package.json`. From the repository root, run

```sh
corepack enable
pnpm install
pnpm build:extension
```

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select `packages/chrome-extension/dist`, the directory containing `manifest.json`.
3. Open the application, open DevTools and select **View Models**. On narrow screens, check the **»** menu.

After a rebuild, reload the extension on `chrome://extensions`, refresh the application page and reopen DevTools.

## Inspect an application

Select a store by name and number. The badge shows the live ViewModel count. Expand **Store data** to inspect the store itself. Switch between tree and list views, search by name, ID or path (try `preferences.`) and use the gear menu to change the theme, property order, grouping and highlighting.

Hover or focus a row for its actions. Edit JSON values, toggle booleans, invoke methods with comma-separated arguments, copy values, watch changes or save a live reference as `$temp1`, `$temp2`, etc. in the page console. Press Enter to apply and Escape to cancel an edit. **Force update bound view** can trigger application lifecycle code. Edits and calls affect the running application.

## Store discovery

The panel reads the inspected page's main frame. The current browser core tracks stores with weak references. The panel also reads stores retained by the Vite plugin and sources connected to the popup. Older cores with only a creation hook expose their last announcement and stores created while the panel is open.

For older releases, named stores or extra data, register a source in development. This works without mounting the popup.

```ts
import { registerDevtoolsSource } from 'mobx-view-model-devtools/inspector';

const disconnect = registerDevtoolsSource({
  name: 'Checkout',
  store: viewModelStore,
  extras: { cart },
});

// On application teardown
disconnect();
```

Disconnecting removes the explicit name and Extras. A live store from the core or Vite registry remains discoverable.

## Implementation and tests

The panel uses `chrome.devtools.inspectedWindow.eval` to run the locally bundled inspector in the page. Only visible row previews, suggestions and action results cross the boundary. The panel requests no host permissions and uses no content scripts or background worker. Display preferences live in extension storage.

Switching DevTools tabs releases subscriptions. When you return, the panel restores search, expansion and watched fields for each live store. History starts again from the current value. Navigation resets the session. The page also expires an idle session after ten seconds if DevTools closes unexpectedly.

Run the following from the repository root to build and test the real extension in Chromium.

```sh
pnpm --filter ./packages/chrome-extension exec playwright install chromium
pnpm test:extension
```
