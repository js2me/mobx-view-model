import { autorun, computed, configure, observable } from 'mobx';

const params = new URLSearchParams(location.search);

// Exercise the bridge even when the host and the standalone bundle cannot
// share MobX reactions (e.g. different MobX versions or isolated runtimes).
configure({
  enforceActions: 'never',
  isolateGlobalState: params.get('runtime') !== 'shared',
});

async function loadDevtools() {
  if (params.get('popup') === 'persisted-open') {
    localStorage.setItem('mobx-view-model-devtools/isPopupOpened', 'true');
  }
  if (params.get('entry') === 'module') {
    const { ViewModelDevtools } = await import('../../../dist/index.js');
    Object.assign(globalThis, { ViewModelDevtools });
    ViewModelDevtools.define();
  } else {
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL(
        '../../../dist/auto.global.js',
        import.meta.url,
      ).href;
      script.onload = () => resolve();
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }
  if (params.get('popup') !== 'persisted-open') {
    (globalThis as any).ViewModelDevtools.define().showPopup();
  }
}

if (params.get('order') === 'devtools-first') await loadDevtools();

const core =
  params.get('core') === '8.0'
    ? await import('mobx-view-model-v8-initial')
    : params.get('core') === '8'
      ? await import('mobx-view-model-v8')
      : params.get('core') === '9'
        ? await import('mobx-view-model-v9')
        : params.get('core') === '10'
          ? await import('mobx-view-model-v10')
          : await import('mobx-view-model');

let store = new core.ViewModelStoreBase();
const manual = params.get('core') === '8.0' || params.get('entry') === 'module';
class CompatibilityVM extends core.ViewModelBase {
  legacyLabel = 'ready';
  state = observable({ loading: false, title: 'Start' });
  get isLoading() {
    return this.state.loading;
  }
  @observable accessor count = 2;

  get snapshot() {
    return { quantity: this.count, title: this.state.title };
  }

  @computed get enabled() {
    return this.count > 0;
  }

  @computed get summary() {
    return `${this.count}/${this.enabled}`;
  }
}
async function register(VM: any, id: string) {
  const config = { VM, id, payload: {}, viewModels: store };
  if ('define' in store) return (store as any).define(config);
  const vm = (store as any).createViewModel(config);
  await (store as any).attach(vm);
  return vm;
}
const model = await register(CompatibilityVM, 'compatibility');
if (params.has('runtime')) {
  const output = document.createElement('output');
  document.body.appendChild(output);
  autorun(() => {
    if (params.has('snapshot')) {
      output.textContent = JSON.stringify(model.snapshot);
      return;
    }
    output.textContent = params.has('getter')
      ? JSON.stringify([model.isLoading, model.state.loading])
      : model.summary;
  });
}

if (params.get('order') !== 'devtools-first') await loadDevtools();
if (manual) (globalThis as any).ViewModelDevtools.connect(store);

Object.assign(globalThis, {
  compatibility: {
    async add() {
      class AddedVM extends core.ViewModelBase {}
      await register(AddedVM, 'added');
    },
    async replace() {
      const map = (store as any).viewModels;
      map.delete('added');
      class ReplacementVM extends core.ViewModelBase {}
      await register(ReplacementVM, 'replacement');
    },
    remove() {
      (store as any).viewModels.delete('replacement');
    },
    async newStore() {
      store = new core.ViewModelStoreBase();
      if (manual) (globalThis as any).ViewModelDevtools.connect(store);
      class NewStoreVM extends core.ViewModelBase {}
      await register(NewStoreVM, 'new-store');
    },
  },
});
