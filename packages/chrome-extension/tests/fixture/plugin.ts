import { autorun, configure, observable } from 'mobx-v7';

// Emulate the Vite plugin's registry without a current core hook. Keep the
// host's default global MobX 7 runtime, which the inspector must not replace.
configure({ enforceActions: 'never' });
const model = observable({
  id: 'legacy',
  price: 20,
  get total() {
    return this.price * 3;
  },
  adjust(amount: number) {
    this.price += amount;
  },
});
const store = { viewModels: new Map([[model.id, model]]) };
Reflect.set(globalThis, '__MOBX_VM_PLUGIN_STORES__', [store, store]);
autorun(() => {
  document.querySelector('output')!.textContent = String(model.total);
});
