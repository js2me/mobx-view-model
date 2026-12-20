import { untracked } from 'mobx';
import {
  getCollectionKind,
  isMobxObservableMap,
  isMobxObservableSet,
} from '../inspection/collection-like';
import { detectPropertyValueType } from '../inspection/detect-property-value-type';
import type { MapLike, SetLike } from '../inspection/mobx-collection';
import { PropertyListItem } from '../list-item/property-list-item';
import { VMListItem } from '../list-item/vm-list-item';
import {
  hasMobxObject,
  isObservableArrayOwner,
  prepareGetterEdit,
} from './mobx-edit-adapter';
import type { SetEntryIdentity } from './set-entry-identity';
import { propertyWriteMode } from './set-property-value';

export type ComputedProducerTarget = {
  host: object;
  key: string;
  value: unknown;
  setGetter?: (value: unknown) => void;
  identityUpdates?: SetEntryUpdate[];
};

type SetEntryUpdate = { entry: SetEntryIdentity; value: unknown };

type EditSegment =
  | { kind: 'property'; key: string }
  | { kind: 'map'; key: unknown }
  | { kind: 'set'; index: number; identity?: SetEntryIdentity };

function editSegment(item: PropertyListItem): EditSegment {
  if (item.collectionEntryKind === 'map') {
    return { kind: 'map', key: item.mapEntryKey };
  }
  if (item.collectionEntryKind === 'set') {
    return {
      kind: 'set',
      index: item.collectionEntryIndex!,
      identity: item.setEntryIdentity,
    };
  }
  return { kind: 'property', key: item.property! };
}

function applyNestedEdit(
  value: unknown,
  segments: EditSegment[],
  parsed: unknown,
  updates: SetEntryUpdate[],
): unknown {
  if (segments.length === 0) {
    return parsed;
  }

  const [segment, ...rest] = segments;
  if (segment.kind === 'map') {
    if (getCollectionKind(value) !== 'map')
      throw new Error('Map entry was not found');
    const next = new Map((value as MapLike).entries());
    if (!next.has(segment.key)) throw new Error('Map entry was not found');
    next.set(
      segment.key,
      applyNestedEdit(next.get(segment.key), rest, parsed, updates),
    );
    return next;
  }
  if (segment.kind === 'set') {
    if (getCollectionKind(value) !== 'set')
      throw new Error('Set entry was not found');
    const values = [...(value as SetLike).values()];
    if (segment.index < 0 || segment.index >= values.length)
      throw new Error('Set entry was not found');
    values[segment.index] = applyNestedEdit(
      values[segment.index],
      rest,
      parsed,
      updates,
    );
    const nextValue = values[segment.index];
    if (segment.identity)
      updates.push({ entry: segment.identity, value: nextValue });
    return new Set(values);
  }
  const head = segment.key;
  if (!value || typeof value !== 'object' || isLiveOwner(value))
    throw new Error('Snapshot changed while editing');
  const descriptor = Object.getOwnPropertyDescriptor(value, head);
  if (!descriptor || !('value' in descriptor))
    throw new Error('Cannot edit a missing property or accessor in a snapshot');

  // Copy only the path. Preserve sparse arrays, custom keys and sibling
  // accessors without invoking getters or inherited setters.
  const descriptors = Object.getOwnPropertyDescriptors(value);
  descriptors[head].value = applyNestedEdit(
    descriptor.value,
    rest,
    parsed,
    updates,
  );
  const copy = Array.isArray(value)
    ? Object.setPrototypeOf([], Object.getPrototypeOf(value))
    : Object.create(Object.getPrototypeOf(value));
  return Object.defineProperties(copy, descriptors);
}

function isLiveOwner(value: object) {
  return (
    hasMobxObject(value) ||
    isObservableArrayOwner(value) ||
    isMobxObservableMap(value) ||
    isMobxObservableSet(value) ||
    (detectPropertyValueType(value) === 'instance' &&
      getCollectionKind(value) == null)
  );
}

// A plain getter can allocate a new observable or class inside each result.
// Verify the same child is reachable through a fresh read before mutating it.
function verifyLiveChild(child: PropertyListItem) {
  const path: EditSegment[] = [];
  let current = child;
  while (current.parentListItem instanceof PropertyListItem) {
    const parent = current.parentListItem;
    const container = parent.data;
    // Observable collections own their entries. Check the collection itself
    // against the fresh getter result, including for observable array indices.
    if (
      current.collectionEntryKind
        ? isMobxObservableMap(container) || isMobxObservableSet(container)
        : Array.isArray(container) && isObservableArrayOwner(container)
    ) {
      child = parent;
      path.length = 0;
    } else {
      path.unshift(editSegment(current));
    }
    current = parent;
    if (current.collectionEntryKind) continue;
    if (current.property == null) return;
    const host = current.parentListItem.data;
    const key = current.property;
    const mode = propertyWriteMode(
      host,
      key,
      current.parentListItem instanceof VMListItem,
    );
    if (mode === 'observable' && Array.isArray(host)) continue;
    if (mode === 'computed' || mode === 'observable') return;
    if (mode === 'assign') continue;
    let value = Reflect.get(host, key);
    for (const part of path) {
      if (part.kind === 'map') {
        value = Map.prototype.get.call(value, part.key);
        continue;
      }
      if (part.kind === 'set') {
        value = [...Set.prototype.values.call(value)][part.index];
        continue;
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, part.key);
      if (!descriptor || !('value' in descriptor))
        throw new Error('Read-only getter snapshot');
      value = descriptor.value;
    }
    if (value !== child.data) throw new Error('Read-only getter snapshot');
    return;
  }
}

function snapshotTarget(
  host: object,
  key: string,
  mode: PropertyDescriptor | 'computed',
  displayed: unknown,
  segments: EditSegment[],
  parsed: unknown,
) {
  const getter =
    typeof mode === 'object' ? prepareGetterEdit(host, key, mode) : undefined;
  // A stable alias owns no snapshot. A pinned value also has stable
  // identity, but must be replaced to notify the override's observers.
  if (getter?.notifyOwner && getter.value === displayed)
    return { notifyOwner: getter.notifyOwner };
  const rootValue = getter
    ? getter.value
    : untracked(() => Reflect.get(host, key));
  const updates: SetEntryUpdate[] = [];
  const value = applyNestedEdit(rootValue, segments, parsed, updates);
  return {
    host,
    key,
    value,
    ...(getter && { setGetter: getter.set }),
    ...(updates.length ? { identityUpdates: updates } : {}),
  };
}

/**
 * Pin the nearest plain computed or VM getter snapshot on the edited path. Observable
 * values are edited in place, retaining their owner's dependencies. If that
 * owner later creates a new value, its normal recomputation remains authoritative.
 */
export function resolveComputedProducerForEdit(
  item: PropertyListItem,
  parsed: unknown,
): ComputedProducerTarget | { notifyOwner: () => void } | null {
  if (item.property == null) {
    return null;
  }

  const segments = [editSegment(item)];
  let current = item.parentListItem;

  while (current instanceof PropertyListItem && current.property != null) {
    const host = current.parentListItem.data;
    const key = current.property;
    const mode = current.collectionEntryKind
      ? 'assign'
      : propertyWriteMode(
          host,
          key,
          current.parentListItem instanceof VMListItem,
        );
    const live = isLiveOwner(current.data);
    if (
      mode === 'readonly' ||
      mode === 'setter' ||
      (live && typeof mode === 'object')
    ) {
      if (Reflect.get(host, key) === current.data) return null;
      throw new Error('Read-only getter snapshot');
    }
    if (live) {
      if (mode === 'assign' || (mode === 'observable' && Array.isArray(host)))
        verifyLiveChild(current);
      return null;
    }
    if (typeof mode === 'object' || mode === 'computed') {
      return snapshotTarget(host, key, mode, current.data, segments, parsed);
    }

    // An observable field (including observable.ref) owns the value below it.
    // Editing that value must not pin a computed higher up the inspector tree.
    if (hasMobxObject(host)) {
      return null;
    }

    segments.unshift(editSegment(current));
    current = current.parentListItem;
  }

  return null;
}
