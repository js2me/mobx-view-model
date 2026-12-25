---
"mobx-view-model": patch
---

Use the store registration key for lookups and cleanup when a simple model has its own ID. Look up the latest instance by class or anchor without copying the ID list, skip duplicate checks for new keys, and remove keys in place. Reduce the cost of merging view transition settings.
