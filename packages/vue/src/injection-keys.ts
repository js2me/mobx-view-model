import type {
  AnyViewModel,
  AnyViewModelSimple,
  ViewModelStore,
} from 'mobx-view-model';
import { _internals } from 'mobx-view-model';
import type { InjectionKey } from 'vue';

export const ViewModelsContext: InjectionKey<ViewModelStore | null> =
  Symbol.for(`${_internals.key}/vue/vms-ctx`);
export const ActiveViewModelContext: InjectionKey<
  AnyViewModel | AnyViewModelSimple | null
> = Symbol.for(`${_internals.key}/vue/avm-ctx`);
