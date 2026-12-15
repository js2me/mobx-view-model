import type { AnyViewModel, AnyViewModelSimple } from 'mobx-view-model';
import { shallowReactive } from 'vue';
import { useRenderDependency } from './render-dependencies.js';

type VmInstance = AnyViewModel | AnyViewModelSimple;

// React exposes a numeric revision per plain model. Vue can track the same
// WeakMap directly, including updates to a model shared by several views.
export const viewModelPayloadVersions: WeakMap<VmInstance, number> =
  shallowReactive(new WeakMap<VmInstance, number>());

export const registerModelRevision = (model: VmInstance) => {
  useRenderDependency(() => viewModelPayloadVersions.get(model));
  return () => {
    const current = viewModelPayloadVersions.get(model) ?? 0;
    viewModelPayloadVersions.set(model, current + 1);
  };
};
