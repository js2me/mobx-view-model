---
"mobx-view-model": minor
"mobx-view-model-devtools": minor
---

Expose live browser stores through `viewModelsConfig.hooks.getStores()` so inspectors can find stores created before they opened. Add `mobx-view-model-devtools/inspector` with a reusable inspector session and explicit source registration for the Chrome DevTools panel.

Download the Chrome extension ZIP from **Assets** on the `mobx-view-model-devtools` GitHub release. Extract it and load the folder containing `manifest.json` in `chrome://extensions` to use the side panel or the **View Models** tab in DevTools.
