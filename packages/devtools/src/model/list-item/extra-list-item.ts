import { untracked } from 'mobx';
import * as annotation from 'yummies/mobx';
import { applyObservable, type ObservableAnnotationsArray } from 'yummies/mobx';
import type { AnyObject } from 'yummies/types';
import type { DevtoolsInspector } from '../devtools-inspector';
import { getAllKeys } from '../inspection/get-all-keys';
import { sortPropertyKeys } from '../inspection/sort-property-keys';
import type { AnyVM } from '../types';
import { ListItem, type ListItemOperation } from './list-item';
import { PropertyListItem } from './property-list-item';

const annotations: ObservableAnnotationsArray<ExtraListItem> = [
  [annotation.computedStruct, 'propertyListItems'],
];

export class ExtraListItem extends ListItem<AnyVM> {
  private get propertyListItems(): PropertyListItem[] {
    this.dataWatchAtom.reportObserved();

    let keys =
      this.kind === 'store'
        ? getAllKeys(this.data)
        : Object.keys(this.data || {});

    keys = sortPropertyKeys(keys, this.inspector.settings.sortPropertiesBy);

    return keys.map((property, order) => {
      return PropertyListItem.create(
        this.inspector,
        property,
        property,
        order,
        this,
      );
    });
  }

  get children(): ListItem<any>[] {
    return this.propertyListItems;
  }

  get operations(): ListItemOperation<any>[] {
    return super.operations;
  }

  get depth(): number {
    return 0;
  }

  searchData;

  displayName;

  constructor(
    inspector: DevtoolsInspector,
    extras: AnyObject,
    readonly kind: 'extras' | 'store' = 'extras',
  ) {
    const displayName = kind === 'store' ? 'Store data' : 'Extras';
    const key = `extra$$$-${displayName}-`;

    super(inspector, key, extras);

    this.displayName = displayName;
    this.searchData = {
      name: displayName.toLowerCase().trim(),
    };

    applyObservable(this, annotations);

    untracked(() => {
      if (kind === 'extras' && !this.inspector.expansion.has(this.key)) {
        this.expand();
      }
    });
  }
}
