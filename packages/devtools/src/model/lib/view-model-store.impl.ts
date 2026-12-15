import { ViewModelStoreBase, type ViewModelStoreConfig } from 'mobx-view-model';
import { internalStore } from '../connection/store-discovery';

export class ViewModelStoreImpl extends ViewModelStoreBase {
  static readonly [internalStore] = true;
  constructor(config?: ViewModelStoreConfig) {
    super({
      ...config,
      vmConfig: {
        observable: {
          viewModelStores: {
            useDecorators: false,
          },
          viewModels: {
            useDecorators: false,
          },
        },
      },
    });
  }
}
