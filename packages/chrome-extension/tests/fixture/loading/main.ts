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
  pageState = observable({ loading: false, title: 'Start' });

  get loading() {
    return this.pageState.loading;
  }

  get isLoading() {
    return this.loading;
  }
}

class PageVM extends BaseVM {
  count = 1;
  text = 'Hello';

  get doubled() {
    return this.count * 2;
  }

  get caption() {
    return this.text.toUpperCase();
  }

  get summary() {
    return { title: this.pageState.title, count: this.count };
  }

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
  text: observable,
  ...(params.has('computed') && {
    doubled: computed,
    caption: computed,
    loading: computed,
    isLoading: computed,
    isPageReady: computed,
  }),
});
autorun(() => {
  const output = document.querySelector('output')!;
  if (params.has('edit')) {
    output.textContent = JSON.stringify({
      count: model.count,
      text: model.text,
      doubled: model.doubled,
      caption: model.caption,
      title: model.summary.title,
    });
    return;
  }
  output.textContent = JSON.stringify([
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
