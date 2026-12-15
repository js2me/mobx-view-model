import type {
  AnyViewModel,
  AnyViewModelSimple,
  ViewModelLookup,
} from 'mobx-view-model';
import { inject } from 'vue';
import type { AnyObject } from 'yummies/types';
import { ActiveViewModelContext, ViewModelsContext } from './injection-keys.js';

declare const process: { env: { NODE_ENV?: string } };

export const useViewModel = <T extends AnyViewModel | AnyViewModelSimple>(
  vmLookup?: ViewModelLookup<T>,
): T => {
  const viewModels = inject(ViewModelsContext, null);
  const activeViewModel = inject(ActiveViewModelContext, null);
  const model = viewModels?.get(vmLookup);

  if (vmLookup == null || !viewModels) {
    if (process.env.NODE_ENV !== 'production' && !viewModels) {
      console.warn(
        'Warning #1: ViewModelStore not found.\n',
        'Unable to get access to view model by id or class name without using ViewModelStore\n',
        'Last active view model will be returned.\n',
        'More info: https://js2me.github.io/mobx-view-model/warnings/1',
      );
    }

    if (!activeViewModel) {
      if (process.env.NODE_ENV !== 'production') {
        throw new Error(
          'Error #1: Active ViewModel not found.\n' +
            'This happened because "vmLookup" for hook "useViewModel" is not provided and hook trying to lookup active view model using ActiveViewModelProvider.\n' +
            'Please provide "vmLookup" (first argument for "useViewModel" hook) or use ActiveViewModelProvider.\n' +
            'More info: https://js2me.github.io/mobx-view-model/errors/1',
        );
      }
      throw new Error(
        'Error #1: https://js2me.github.io/mobx-view-model/errors/1',
      );
    }

    return activeViewModel as unknown as T;
  }

  if (!model) {
    let displayName: string = '<unknown view model>';

    if (typeof vmLookup === 'string') {
      displayName = vmLookup;
    } else if ('name' in vmLookup) {
      displayName = vmLookup.name;
    } else {
      displayName = (vmLookup as AnyObject).displayName || displayName;
    }

    if (process.env.NODE_ENV !== 'production') {
      throw new Error(
        `Error #2: View model not found for ${displayName}.\n` +
          'This happened because your "vmLookup" provided for hook "useViewModel" is not found in "ViewModelStore".\n' +
          'More info: https://js2me.github.io/mobx-view-model/errors/2',
      );
    } else {
      throw new Error(
        'Error #2: https://js2me.github.io/mobx-view-model/errors/2',
      );
    }
  }

  return model;
};
