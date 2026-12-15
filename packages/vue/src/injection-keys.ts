import type {
  AnyViewModel,
  AnyViewModelSimple,
  ViewModelStore,
} from 'mobx-view-model';
import { _internals } from 'mobx-view-model';
import type { InjectionKey } from 'vue';

export const ViewModelsKey: InjectionKey<ViewModelStore | null> = Symbol.for(
  `${_internals.key}/vue/vms-ctx`,
);
export const ActiveViewModelKey: InjectionKey<
  AnyViewModel | AnyViewModelSimple | null
> = Symbol.for(`${_internals.key}/vue/avm-ctx`);

export const ViewModelsContext = ViewModelsKey;
export const ActiveViewModelContext = ActiveViewModelKey;
