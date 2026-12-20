import { runInAction } from 'mobx';
import {
  isMobxComputedProperty,
  overrideComputedValue,
  overrideGetterValue,
  propertyWriteNotifies,
} from './mobx-edit-adapter';

export type SetPropertyValueResult =
  | { ok: true; notifies: boolean }
  | { ok: false; error: string };

function isInstanceTarget(host: object) {
  // A registered row can still point at a prototype or a platform object.
  // Inspect descriptors only, including for objects from another realm.
  for (
    let current: object | null = host;
    current;
    current = Object.getPrototypeOf(current)
  ) {
    const constructor = Object.getOwnPropertyDescriptor(
      current,
      'constructor',
    )?.value;
    if (typeof constructor !== 'function') continue;
    const prototype = Object.getOwnPropertyDescriptor(
      constructor,
      'prototype',
    )?.value;
    if (prototype === host) return false;
    // Only the nearest class identifies the instance. Ignore shadowing fields.
    if (current === host || prototype !== current) continue;
    return (
      !Object.getPrototypeOf(current) ||
      !Function.prototype.toString.call(constructor).includes('[native code]')
    );
  }
  return true;
}

export function propertyWriteMode(host: object, key: PropertyKey, vm: boolean) {
  if (typeof key === 'string' && isMobxComputedProperty(host, key))
    return 'computed';
  if (propertyWriteNotifies(host, key)) return 'observable';
  for (
    let owner: object | null = host;
    owner;
    owner = Object.getPrototypeOf(owner)
  ) {
    const descriptor = Object.getOwnPropertyDescriptor(owner, key);
    if (!descriptor) continue;
    if ('value' in descriptor) return 'assign';
    if (descriptor.set) return 'setter';
    if (
      !vm ||
      !descriptor.get ||
      !isInstanceTarget(host) ||
      owner === Object.prototype ||
      (owner === host
        ? !descriptor.configurable
        : !Object.isExtensible(host)) ||
      Function.prototype.toString.call(descriptor.get).includes('[native code]')
    )
      return 'readonly';
    return descriptor;
  }
  return 'assign';
}

export function setPropertyValue(
  object: object,
  key: PropertyKey,
  value: unknown,
  vm = false,
  toggle = false,
): SetPropertyValueResult {
  try {
    const mode = propertyWriteMode(object, key, vm);
    if (mode === 'readonly') return { ok: false, error: 'Read-only getter' };
    runInAction(() => {
      if (mode === 'computed')
        overrideComputedValue(object, key as string, value);
      else if (typeof mode === 'object')
        overrideGetterValue(object, key, mode, value, toggle);
      else if (!Reflect.set(object, key, value)) {
        throw new Error(`Cannot update property "${String(key)}"`);
      }
    });
    return { ok: true, notifies: mode !== 'assign' && mode !== 'setter' };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
