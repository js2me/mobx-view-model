// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { ViewModelStoreBase } from '../view-model/view-model.store.base.js';
import { createStoreHooks } from './store-hooks.js';

it('makes all live browser stores available to late inspectors without changing storeCreate', () => {
  const { storeCreate, getStores } = createStoreHooks();
  const one = new ViewModelStoreBase();
  const two = new ViewModelStoreBase();
  const created = vi.fn();
  const dispose = storeCreate.sub(created);
  storeCreate(one);
  storeCreate(one);
  storeCreate(two);
  dispose();
  expect(created).toHaveBeenCalledTimes(3);
  expect(storeCreate.lastPub?.[0]).toBe(two);
  expect(getStores?.()).toEqual([one, two]);
});

it('retains the original hook without WeakRef support', () => {
  const store = new ViewModelStoreBase();
  vi.stubGlobal('WeakRef', undefined);
  try {
    const { storeCreate, getStores } = createStoreHooks();
    storeCreate(store);
    expect(storeCreate.lastPub?.[0]).toBe(store);
    expect(getStores).toBeUndefined();
  } finally {
    vi.unstubAllGlobals();
  }
});
