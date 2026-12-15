import type { AnyVM } from '../types';
import { ExtraListItem } from './extra-list-item';
import type { ListItem } from './list-item';
import { VMListItem } from './vm-list-item';

/** Includes snapshot children and watch headers as well as live properties. */
export function getOwnerVm(item: ListItem<any>): AnyVM | undefined {
  const owner = getItemOwner(item);
  return owner instanceof VMListItem ? owner.data : undefined;
}

export function getItemOwner(item: ListItem<any>) {
  let current: ListItem<any> | undefined = item;
  while (current) {
    if (current instanceof VMListItem || current instanceof ExtraListItem)
      return current;
    current =
      Reflect.get(current, 'parentListItem') ?? Reflect.get(current, 'parent');
  }
  return undefined;
}
