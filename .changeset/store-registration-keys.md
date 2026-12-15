---
"mobx-view-model": patch
---

Use the store registration key for lookups and cleanup when a simple model has its own ID. Remove keys in place to avoid rebuilding the observable list on every unmount.
