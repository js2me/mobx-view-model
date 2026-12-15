import {
  _getGlobalState,
  action,
  autorun,
  computed,
  configure,
  makeObservable,
  observable,
  onBecomeObserved,
  onBecomeUnobserved,
} from 'mobx';
import {
  ViewModelBase,
  type ViewModelParams,
  ViewModelStoreBase,
} from 'mobx-view-model';

configure({ isolateGlobalState: true, enforceActions: 'never' });

class CounterVM extends ViewModelBase {
  count = 2;
  enabled = true;
  preferences = { currency: 'USD', theme: 'dark' };
  tags = ['one', 'two'];
  totals = new Map([['April', 34]]);
  flags = new Set(['admin']);
  constructor(params: ViewModelParams) {
    super(params);
    makeObservable(this, {
      count: observable,
      enabled: observable,
      preferences: observable,
      doubled: computed,
      tripled: computed,
      increment: action,
    });
  }
  get doubled() {
    return this.count * 2;
  }
  get tripled() {
    return this.count * 3;
  }
  increment(step = 1) {
    this.count += step;
  }
}

class DetailsVM extends ViewModelBase {
  title = 'Details';
}

const options = {
  vmConfig: { observable: { viewModels: { useDecorators: false } } },
};
const store = new ViewModelStoreBase(options);
Object.assign(store, { region: 'US' });
const counter = store.define({
  VM: CounterVM,
  id: 'cart',
  payload: {},
  viewModels: store,
});
onBecomeObserved(counter, 'tripled', () => {
  document.body.dataset.observing = 'true';
});
onBecomeUnobserved(counter, 'tripled', () => {
  document.body.dataset.observing = 'false';
});
function addChild() {
  store.define({
    VM: DetailsVM,
    id: 'details',
    payload: {},
    viewModels: store,
    parentViewModel: counter,
  });
}
addChild();
const secondStore = new ViewModelStoreBase(options);
const second = secondStore.define({
  VM: CounterVM,
  id: 'cart',
  payload: {},
  viewModels: secondStore,
});
second.count = 80;
autorun(() => {
  document.querySelector('output')!.textContent = JSON.stringify([
    counter.count,
    counter.doubled,
    counter.enabled,
    counter.preferences.currency,
    second.count,
  ]);
});
document.getElementById('increment')!.onclick = () => counter.increment();
document.getElementById('remove')!.onclick = () => {
  const model = store.get('details');
  if (model) store.unmount(model);
};
document.getElementById('attach')!.onclick = addChild;
document.getElementById('collections')!.onclick = () => {
  counter.tags.push('three');
  counter.totals.set('May', 53);
  counter.flags.delete('admin');
  counter.flags.add('viewer');
};
document.getElementById('popup')!.onclick = async () => {
  const { ViewModelDevtools } = await import('mobx-view-model-devtools');
  const popup = ViewModelDevtools.connect(store, { origin: 'popup' });
  document.getElementById('destroy')!.onclick = () => popup.destroy();
};
document.getElementById('extras')!.onclick = async () => {
  const runtime = _getGlobalState();
  const instances = Reflect.get(globalThis, '__mobxInstanceCount');
  const { registerDevtoolsSource } = await import(
    'mobx-view-model-devtools/inspector'
  );
  if (
    runtime !== _getGlobalState() ||
    instances !== Reflect.get(globalThis, '__mobxInstanceCount')
  )
    throw new Error('Importing the inspector changed the app’s MobX runtime');
  const extras = observable({ note: 'initial' });
  const dispose = registerDevtoolsSource({ name: 'Cart', store, extras });
  const stop = autorun(() => {
    document.getElementById('note')!.textContent = extras.note;
  });
  document.getElementById('disconnect')!.onclick = () => {
    stop();
    dispose();
  };
};
