---
"mobx-view-model-devtools": patch
---

Fix stale property values, missed watch history entries and computed edits in apps using recent MobX 7 releases. Chrome extension 0.2.2 includes the fix in both panels. The `/inspector` module uses the installed MobX runtime so it can load before a MobX 7 app.
