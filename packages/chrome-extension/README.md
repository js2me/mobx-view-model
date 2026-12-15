# View Models for Chrome

Click **MobX View Models** in the Chrome toolbar to inspect your application in the side panel. The same inspector is available in the **View Models** tab in DevTools. Both can stay open together with separate store selections, searches and watches.

![Chrome side panel editing a counter and tracking its changes next to the documentation demo](../../docs/public/devtools-chrome-side-panel.png)

## Install from GitHub Releases

1. Open the latest [DevTools release](https://github.com/js2me/mobx-view-model/releases?q=mobx-view-model-devtools) tagged `mobx-view-model-devtools@…`. Starting with DevTools 0.6.0, **Assets** includes `mobx-view-model-chrome-extension-<version>.zip`. The filename uses the extension's own manifest version.
2. Extract the ZIP. In Chrome 116 or later, open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the extracted directory containing `manifest.json`.
4. Pin **MobX View Models** from Chrome's Extensions menu. Open your application and click the icon.

## Build from source

This private workspace builds an unpacked Manifest V3 extension. No npm publishing step or popup script is required. Use Node.js 24 and the pnpm version pinned in the root `package.json`. From the repository root, run

```sh
corepack enable
pnpm install
pnpm build:extension
```

Follow the installation steps above using `packages/chrome-extension/dist` as the unpacked directory. After a rebuild, reload the extension on `chrome://extensions` and reopen the panel.

## Open the inspector

The side panel follows the active tab in its window. Click the icon again to grant access to a new tab or after crossing origins. Chrome restricts extensions on internal pages such as `chrome://extensions`.

To use DevTools, open it on the application and select **View Models**. On narrow screens, check the **»** menu.

![Two stores and a live property editor in Chrome DevTools](../../docs/public/devtools-chrome.png)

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

The service worker opens the side panel on a toolbar click. The extension uses `sidePanel`, `activeTab` and `scripting` with no permanent host access. The side panel runs the bundled inspector with `chrome.scripting.executeScript` in the active tab's main document. DevTools uses `chrome.devtools.inspectedWindow.eval` on its inspected page. Both render the same React UI and keep display preferences in the extension's local storage.

Switching away releases that panel's subscriptions. When you return, the panel restores search, expansion and watched fields for each live store. History starts again from the current value. The side panel retains drafts and history across same-document route changes. Loading a new document resets the session. The page expires an idle session after ten seconds if a panel closes unexpectedly.

Run the following from the repository root to build and test the real extension in Chromium.

```sh
pnpm --filter ./packages/chrome-extension exec playwright install chromium
pnpm test:extension
```

CI packages the contents of `dist` with `python3 .github/scripts/package-chrome-extension.py <output-directory>` and runs the browser tests from the extracted ZIP. The release workflow attaches the ZIP only when the DevTools version tag points to the built commit. Rerunning that workflow on the same commit can recover a missing or interrupted upload.
