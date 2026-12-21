# MobX View Models privacy policy

This policy covers versions 0.2.1, 0.2.2 and 0.2.3 of the MobX View Models browser extension. It applies to both the Chrome side panel and the View Models tab in Chrome DevTools.

## What the inspector reads

When you open the side panel, it follows the active tab in that Chrome window. It checks whether Chrome makes the tab URL available and uses tab and document identifiers to connect to the correct page. It checks the main document of permitted HTTP and HTTPS pages for a compatible application. The DevTools panel inspects the page selected in DevTools.

The inspector reads the stores, view models and extra objects exposed by the application. It can display names, identifiers, property values, methods and changes to watched properties. These values may include sensitive information if the application exposes it. The inspector also processes your searches, edits and method arguments. Use it only on applications you are authorized to debug.

## What happens to your data

The extension processes this information locally to display and debug the running application. It does not send inspection data to the extension developer, analytics providers or other third parties. It does not sell data, keep a list of visited websites or use data for advertising, profiling or credit decisions.

Searches and debugging commands pass between the inspector and code running in the inspected page. Editing a value, calling a method or forcing an update can cause the application to save data or make its own network requests. The application's privacy practices apply to those actions. When you request a copy, the selected value goes to the system clipboard. Saving a reference makes it available in the inspected page's JavaScript environment.

## Storage and controls

The extension saves display preferences such as theme, sorting and layout in its local browser storage. Inspected values and watch history are held in memory. The extension does not write them to a persistent log. Closing or hiding a panel stops its live updates. Some session state can remain in the page until the document is unloaded.

You can limit site access in Chrome's extension settings. Reload the inspected page to reset the debugging session. Remove the extension to clear its saved preferences. This does not undo changes made in the application or clear the system clipboard.

## Limited use and contact

MobX View Models uses the data described here only for its debugging features. Its use and transfer of information follow the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/limited-use), including the Limited Use requirements.

For privacy questions, use the developer contact on the Chrome Web Store listing or the [project issue tracker](https://github.com/js2me/mobx-view-model/issues). Issues are public. Please do not post sensitive data or private application state.
