# View Models for Chrome

Click **MobX View Models** in the Chrome toolbar to inspect your application in the side panel. The same inspector is available in the **View Models** tab in DevTools. Both can stay open together with separate store selections, searches and watches.

![Chrome side panel editing a counter and tracking its changes next to the documentation demo](../../docs/public/devtools-chrome-side-panel.png)

## Install from GitHub Releases

1. Open the latest [DevTools release](https://github.com/js2me/mobx-view-model/releases?q=mobx-view-model-devtools) tagged `mobx-view-model-devtools@…`. Download `mobx-view-model-chrome-extension-<version>.zip` from **Assets**. Current builds use the DevTools package version in both the ZIP filename and the extension manifest.
2. Extract the ZIP. In Chrome 116 or later, open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the extracted directory containing `manifest.json`.
4. Open **MobX View Models** from Chrome's side panel menu or the extension's toolbar icon. The panel connects to the active tab automatically.

## Build from source

This private workspace builds an unpacked Manifest V3 extension. No npm publishing step or popup script is required. Use Node.js 24 and the pnpm version pinned in the root `package.json`. From the repository root, run

```sh
corepack enable
pnpm install
pnpm build:extension
```

Follow the installation steps above using `packages/chrome-extension/dist` as the unpacked directory. After a rebuild, reload the extension on `chrome://extensions` and reopen the panel.

## Open the inspector

Starting with extension 0.2.1, the side panel follows the active tab in its window, including navigation to another website. Chrome requests access to HTTP and HTTPS sites when installing or updating the extension. You can limit **Site access** in the extension's settings. Automatic inspection works on allowed sites. Chrome restricts extensions on internal pages such as `chrome://extensions`.

To use DevTools, open it on the application and select **View Models**. On narrow screens, check the **»** menu.

![Two stores and a live property editor in Chrome DevTools](../../docs/public/devtools-chrome.png)

## Inspect an application

[Try the counter demo](https://js2me.github.io/mobx-view-model/other/dev-tools) in the **Documentation** store. Search for `docs-demo-counter`, watch `count` and call `increment` with no arguments.

Select a store by name and number. The badge shows the live ViewModel count. Expand **Store data** to inspect the store itself. Switch between tree and list views, search by name, ID or path (try `preferences.`) and use the gear menu to change the theme, property order, grouping and highlighting.

Hover or focus a row for its actions. Edit JSON values, toggle booleans, invoke methods with comma-separated arguments, copy values, watch changes or save a live reference as `$temp1`, `$temp2`, etc. in the page console. Press Enter to apply and Escape to cancel an edit. **Force update bound view** can trigger application lifecycle code. Edits and calls affect the running application.

Edit source observables to keep calculations reactive. Editing a computed or a supported getter without a setter overrides the result on that instance. Reload or recreate the instance to clear the override.

Close both panels to stop live inspection. The extension processes data locally, but your app may already have saved changes or sent requests. See the [privacy policy](https://js2me.github.io/mobx-view-model/other/chrome-extension-privacy).

## Store discovery

The panel reads the inspected page's main frame. The current browser core tracks stores with weak references. The panel also reads stores retained by the Vite plugin and sources connected to the popup. On older cores with only a creation hook, both panels can see the most recently announced store and any live stores discovered while either panel was open.

For older releases, named stores or extra data, register a source in development. This works without mounting the popup.

```ts
import { registerDevtoolsSource } from 'mobx-view-model-devtools/inspector';

const disconnect = registerDevtoolsSource({
  name: 'Checkout',
  store: viewModelStore,
  extras: { cart },
});

// Call this when the app tears down.
export function stopInspection() {
  disconnect();
}
```

Disconnecting removes the explicit name and Extras. A live store from the core or Vite registry remains discoverable.

## Implementation and tests

The service worker opens the side panel on a toolbar click. The extension requests HTTP and HTTPS host permissions and retains `activeTab` for manual grants. Only a visible side panel uses `chrome.scripting.executeScript` to inspect the active tab's main document. No content script runs on every page load. DevTools uses `chrome.devtools.inspectedWindow.eval` on its inspected page. Both render the same React UI and keep display preferences in the extension's local storage.

Switching away releases that panel's subscriptions. A port connects the side panel to the service worker. When the port disconnects, the worker asks the original document to suspend that session, even if Chrome skipped the panel's unload handlers. The page still expires an idle session after ten seconds as a fallback.

When you return, the panel restores search, expansion and watched fields for each live store. History starts again from the current value. The side panel retains drafts and history across same-document route changes. Loading a new document resets the session.

Run the following from the repository root to build and test the real extension in Chromium.

```sh
pnpm --filter ./packages/chrome-extension exec playwright install chromium
pnpm test:extension
```

CI packages the contents of `dist` with `python3 .github/scripts/package-chrome-extension.py <output-directory>` and runs the browser tests from the extracted ZIP. The release workflow attaches the ZIP only when the DevTools version tag points to the built commit. Rerunning that workflow on the same commit can recover a missing or interrupted upload.
