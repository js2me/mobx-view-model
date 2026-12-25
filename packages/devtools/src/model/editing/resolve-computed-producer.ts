import { untracked } from 'mobx';
import {
  getCollectionKind,
  getSetValueAt,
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
  propertyWriteNotifies,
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
  // Copying descriptors cannot initialize private fields of array subclasses.
  if (Array.isArray(value) && Object.getPrototypeOf(value) !== Array.prototype)
    throw new Error('Cannot safely copy a custom array snapshot');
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
    ? []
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

function readLiveSegment(value: unknown, part: EditSegment): unknown {
  if (!value || typeof value !== 'object')
    throw new Error('Read-only getter snapshot');
  if (part.kind === 'map')
    return isMobxObservableMap(value)
      ? value.get(part.key)
      : Map.prototype.get.call(value, part.key);
  if (part.kind === 'set') {
    if (isMobxObservableSet(value)) return getSetValueAt(value, part.index);
    let index = 0;
    for (const entry of Set.prototype.values.call(value))
      if (index++ === part.index) return entry;
    throw new Error('Set entry was not found');
  }
  const descriptor = Object.getOwnPropertyDescriptor(value, part.key);
  if (descriptor && 'value' in descriptor) return descriptor.value;
  if (propertyWriteNotifies(value, part.key))
    return Reflect.get(value, part.key);
  throw new Error('Read-only getter snapshot');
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

  let current = item.parentListItem;
  if (!(current instanceof PropertyListItem)) return null;
  const target = current;
  let getterOwner: object | undefined;
  let producer: ReturnType<typeof snapshotTarget> | null = null;
  const path: EditSegment[] = [];
  let direct = false;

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

    // Keep walking past live fields and entries. An outer getter may
    // recreate the owner of the computed we are about to override.
    direct ||= isLiveOwner(current.data);
    if (mode === 'assign' || mode === 'observable') {
      direct ||= hasMobxObject(host);
      path.unshift(editSegment(current));
    } else {
      if (!direct && (typeof mode === 'object' || mode === 'computed')) {
        producer = snapshotTarget(
          host,
          key,
          mode,
          current.data,
          [...path, editSegment(item)],
          parsed,
        );
      } else {
        let value: unknown = Reflect.get(host, key);
        for (const part of path) value = readLiveSegment(value, part);
        if (value !== (getterOwner ?? target.data))
          throw new Error('Read-only getter snapshot');
      }
      // The next getter only needs to reach this owner. Do not replay
      // an already checked accessor or compare a fresh computed result.
      getterOwner = host;
      path.length = 0;
      direct = true;
    }
    current = current.parentListItem;
  }

  return producer;
}
