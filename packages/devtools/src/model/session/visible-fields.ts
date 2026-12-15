import { getCollectionKind } from '../inspection/collection-like';
import type { ListItem } from '../list-item/list-item';
import { PropertyListItem } from '../list-item/property-list-item';

function structure(item: PropertyListItem): unknown[] | undefined {
  if (!item.isExpanded || item.isInaccessible) return;
  const data = item.data;
  switch (getCollectionKind(data)) {
    case 'map':
      return [...data.keys()];
    case 'set':
      return [...data.values()];
  }
  if (item.nestedValueType === 'array' || item.nestedValueType === 'object')
    return Object.keys(data);
}

/** Plain fields and collections in an isolated host can change without a
 * MobX notification. Sample just the visible paths, never arbitrary getters. */
export class VisibleFields {
  private fields = new Map<PropertyListItem, unknown[] | undefined>();

  capture(items: ListItem<unknown>[]) {
    const next = new Map<PropertyListItem, unknown[] | undefined>();
    for (let item of items) {
      while (item instanceof PropertyListItem && !next.has(item)) {
        next.set(item, this.fields.get(item) ?? structure(item));
        item = item.parentListItem;
      }
    }
    this.fields = next;
  }

  refresh() {
    for (const [item, previous] of this.fields) {
      if (item.getPreview) continue;
      if (item.collectionEntryKind === 'map') {
        const map = item.parentListItem.data;
        if (
          getCollectionKind(map) === 'map' &&
          !Object.is(map.get(item.mapEntryKey), item.data)
        )
          item.reportDataChanged();
      } else if (!item.collectionEntryKind) {
        const descriptor = item.descriptor;
        if (
          descriptor &&
          'value' in descriptor &&
          !Object.is(descriptor.value, item.data)
        )
          item.reportDataChanged();
      }
      if (!previous) continue;
      const current = structure(item);
      this.fields.set(item, current);
      if (
        current &&
        (current.length !== previous.length ||
          current.some((key, i) => !Object.is(previous[i], key)))
      )
        item.reportDataChanged();
    }
  }

  clear() {
    this.fields.clear();
  }
}
