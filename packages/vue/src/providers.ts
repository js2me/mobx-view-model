import type {
  AnyViewModel,
  AnyViewModelSimple,
  ViewModelStore,
} from 'mobx-view-model';
import type { PropType, VNodeChild } from 'vue';
import { defineComponent, provide } from 'vue';
import { asCallableComponent } from './component-adapter.js';
import { ActiveViewModelContext, ViewModelsContext } from './injection-keys.js';

const StoreProvider = defineComponent({
  name: 'ViewModelsProvider',
  props: {
    children: {
      type: null as unknown as PropType<VNodeChild>,
    },
    value: {
      type: Object as PropType<ViewModelStore>,
      required: true,
    },
  },
  setup(props, { slots }) {
    provide(ViewModelsContext, props.value);
    return () => props.children ?? slots.default?.();
  },
});

const ModelProvider = defineComponent({
  name: 'ActiveViewModelProvider',
  props: {
    children: {
      type: null as unknown as PropType<VNodeChild>,
    },
    value: {
      type: Object as PropType<AnyViewModel | AnyViewModelSimple>,
      required: true,
    },
  },
  setup(props, { slots }) {
    provide(ActiveViewModelContext, props.value);
    return () => props.children ?? slots.default?.();
  },
});

export const ViewModelsProvider =
  asCallableComponent<InstanceType<typeof StoreProvider>['$props']>(
    StoreProvider,
  );

export const ActiveViewModelProvider =
  asCallableComponent<InstanceType<typeof ModelProvider>['$props']>(
    ModelProvider,
  );
