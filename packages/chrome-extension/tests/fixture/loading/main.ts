import {
  autorun,
  computed,
  configure,
  makeObservable,
  observable,
  runInAction,
} from 'mobx';
import { ViewModelBase, ViewModelStoreBase } from 'mobx-view-model';

const params = new URLSearchParams(location.search);
if (params.has('isolated')) configure({ isolateGlobalState: true });

class BaseVM extends ViewModelBase {
  pageState = observable({ loading: false });

  get loading() {
    return this.pageState.loading;
  }

  get isLoading() {
    return this.loading;
  }
}

class PageVM extends BaseVM {
  count = 1;

  get isPageReady() {
    return !this.isLoading;
  }
}

const store = new ViewModelStoreBase({
  vmConfig: { observable: { viewModels: { useDecorators: false } } },
});
const model = store.define({
  VM: PageVM,
  id: 'page',
  payload: {},
  viewModels: store,
});
makeObservable(model, {
  count: observable,
  ...(params.has('computed') && {
    loading: computed,
    isLoading: computed,
    isPageReady: computed,
  }),
});
autorun(() => {
  document.querySelector('output')!.textContent = JSON.stringify([
    model.count,
    model.pageState.loading,
    model.loading,
    model.isLoading,
    model.isPageReady,
  ]);
});
document.querySelector('button')!.onclick = () =>
  runInAction(() => {
    model.pageState.loading = !model.pageState.loading;
  });
