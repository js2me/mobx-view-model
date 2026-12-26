import { action, observable, untracked } from 'mobx';
import type { ObservableAnnotationsArray } from 'yummies/mobx';
import type { Class, Maybe } from 'yummies/types';
import {
  applyObservable,
  mergeVMConfigs,
  type ViewModelsConfig,
} from '../config/index.js';
import type { ViewModelStore } from './view-model.store.js';
import type {
  ViewModelCreateConfig,
  ViewModelGenerateIdConfig,
  ViewModelLookup,
  ViewModelStoreConfig,
} from './view-model.store.types.js';
import type {
  AnyViewModel,
  AnyViewModelSimple,
  ViewModelParams,
} from './view-model.types.js';

const baseAnnotations: ObservableAnnotationsArray = [
  [action, 'link', 'unlink'],
];

export class ViewModelStoreBase<VMBase extends AnyViewModel = AnyViewModel>
  implements ViewModelStore<VMBase>
{
  protected viewModels: Map<string, VMBase | AnyViewModelSimple>;
  protected linkedAnchorVMClasses: Map<unknown, Class<VMBase>>;
  protected viewModelIdsByClasses: Map<
    Class<VMBase> | Class<AnyViewModelSimple>,
    string[]
  >;
  // Most instances only use their public ID. A factory can also return the
  // same instance for several store keys, without changing its public ID.
  private extraIds?: WeakMap<object, Set<string>>;
  public vmConfig: ViewModelsConfig;
  public resource: ViewModelStoreConfig['resource'];

  constructor(protected config?: ViewModelStoreConfig) {
    // @ts-ignore ObservableMap is missing getOrInsert/getOrInsertComputed added in TS 6.0
    this.viewModels = observable.map([], { deep: false });
    // @ts-ignore ObservableMap is missing getOrInsert/getOrInsertComputed added in TS 6.0
    this.linkedAnchorVMClasses = observable.map([], { deep: false });
    // @ts-ignore ObservableMap is missing getOrInsert/getOrInsertComputed added in TS 6.0
    this.viewModelIdsByClasses = observable.map([], { deep: true });
    this.vmConfig = mergeVMConfigs(config?.vmConfig);
    this.resource = config?.resource ?? this.vmConfig.resource;

    applyObservable(
      this,
      baseAnnotations,
      this.vmConfig.observable.viewModelStores,
    );

    this.vmConfig.hooks.storeCreate(this as ViewModelStore);
  }

  connect(
    instance: AnyViewModel | AnyViewModelSimple,
    config: ViewModelCreateConfig<any>,
  ): void {
    this.link(config.VM, ...(config.anchors ?? []));
    const previous = untracked(() => this.viewModels.get(config.id));
    if (previous && previous !== instance) {
      this.extraIds?.get(previous)?.delete(config.id);
      if (previous.constructor !== instance.constructor) {
        this.dettachVMConstructor(previous, config.id);
      }
    }
    if (instance.id !== config.id) {
      const extraIds = this.extraIds ??= new WeakMap<object, Set<string>>();
      const ids = extraIds.get(instance);
      if (ids) ids.add(config.id);
      else extraIds.set(instance, new Set([config.id]));
    }
    this.viewModels.set(config.id, instance);
    this.attachVMConstructor(instance, config.id, !previous);

    instance.init?.({ ...config, viewModels: this });
  }

  /**
   * Defines a view model: returns the existing instance if one with the same ID
   * is already registered, otherwise creates a new instance, connects it to the
   * store, and returns it.
   *
   * [**Documentation**](https://js2me.github.io/mobx-view-model/api/view-model-store/interface#define)
   */
  define<VM extends VMBase | AnyViewModelSimple>(
    config: ViewModelCreateConfig<VM>,
  ): VM {
    config.id = this.generateId(config);

    const existing = untracked(() => this.viewModels.get(config.id)) as
      | VM
      | undefined;

    if (existing) {
      return existing;
    }

    const instance = this.create(config);

    this.connect(instance, config);

    return instance;
  }

  unmount(instance: VMBase | AnyViewModelSimple) {
    const id = instance.id;
    try {
      instance.unmount?.();
    } finally {
      if (id != null) this.removeRegistration(instance, id);
      const ids = this.extraIds?.get(instance);
      if (ids) {
        this.extraIds?.delete(instance);
        for (const key of ids) this.removeRegistration(instance, key);
      }
    }
  }

  private removeRegistration(instance: VMBase | AnyViewModelSimple, id: string) {
    // Cleanup can synchronously register another instance under the same key.
    if (this.viewModels.get(id) !== instance) return;
    this.dettachVMConstructor(instance, id);
    this.viewModels.delete(id);
  }

  /**
   * [**Documentation**](https://js2me.github.io/mobx-view-model/api/view-model-store/interface#createviewmodel-config)
   * Creates a new view model instance based on the provided configuration.
   * @param config - The configuration for creating the view model.
   * @returns The newly created view model instance.
   */
  create<VM extends VMBase | AnyViewModelSimple>(
    config: ViewModelCreateConfig<VM>,
  ): VM {
    const vmConfig = mergeVMConfigs(this.vmConfig, config.vmConfig);
    const vmParams: ViewModelParams<any, any> & ViewModelCreateConfig<VM> = {
      ...config,
      vmConfig,
    };

    return (config?.factory?.(config) ?? vmConfig.factory(vmParams)) as VM;
  }

  /**
   * [**Documentation**](https://js2me.github.io/mobx-view-model/api/view-model-store/interface#generateid-config)
   * Generates a unique ID for a view model based on the provided configuration.
   * @param config - The configuration for generating the ID.
   * @returns The generated unique ID.
   */
  generateId<VM extends VMBase | AnyViewModelSimple>(
    config: ViewModelGenerateIdConfig<VM>,
  ): string {
    return config.id;
  }

  /**
   * [**Documentation**](https://js2me.github.io/mobx-view-model/api/view-model-store/interface#link)
   * Link anchors (React components) with view model class.
   * @param VM - The view model class to link to.
   * @param anchors - The anchors to link.
   */
  link(VM: Class<VMBase>, ...anchors: Maybe<unknown>[]): void {
    anchors.forEach((anchor) => {
      if (anchor && !this.linkedAnchorVMClasses.has(anchor)) {
        this.linkedAnchorVMClasses.set(anchor, VM);
      }
    });
  }

  /**
   * [**Documentation**](https://js2me.github.io/mobx-view-model/api/view-model-store/interface#unlink)
   * Unlink anchors (React components) with view model class.
   * @param anchors - The anchors to unlink.
   */
  unlink(...anchors: Maybe<unknown>[]): void {
    anchors.forEach((anchor) => {
      if (anchor && this.linkedAnchorVMClasses.has(anchor)) {
        this.linkedAnchorVMClasses.delete(anchor);
      }
    });
  }

  /**
   * [**Documentation**](https://js2me.github.io/mobx-view-model/api/view-model-store/interface#getids-vmlookup)
   * @param vmLookup - The ID or class type of the view model. See {@link ViewModelLookup}.
   * @returns The IDs of the view models
   */
  getIds<T extends VMBase | AnyViewModelSimple>(
    vmLookup: Maybe<ViewModelLookup<T>>,
  ): string[] {
    if (!vmLookup) return [];

    if (typeof vmLookup === 'string') {
      return [vmLookup];
    }

    // MobX can slice the underlying array without reading each index via its proxy.
    return this.getClassIds(vmLookup)?.slice() ?? [];
  }

  private getClassIds(lookup: unknown) {
    const VM = this.linkedAnchorVMClasses.get(lookup) ?? lookup;
    return this.viewModelIdsByClasses.get(VM as Class<VMBase>);
  }

  /**
   * [**Documentation**](https://js2me.github.io/mobx-view-model/api/view-model-store/interface#getid-vmlookup)
   * @param vmLookup - The ID or class type of the view model. See {@link ViewModelLookup}.
   * @returns The ID of the view model, or null if not found.
   */
  getId<T extends VMBase | AnyViewModelSimple>(
    vmLookup: Maybe<ViewModelLookup<T>>,
  ): string | null {
    // A subclass can override getIds to change the lookup order.
    let viewModelIds: string[] | undefined;
    if (this.getIds !== ViewModelStoreBase.prototype.getIds) {
      viewModelIds = this.getIds(vmLookup);
    } else {
      if (!vmLookup) return null;
      if (typeof vmLookup === 'string') return vmLookup;
      viewModelIds = this.getClassIds(vmLookup);
    }
    if (!viewModelIds?.length) return null;

    if (process.env.NODE_ENV !== 'production' && viewModelIds.length > 1) {
      console.warn(
        `Found more than 1 view model with the same identifier. Last instance will been returned`,
      );
    }

    return viewModelIds.at(-1)!;
  }

  /**
   * [**Documentation**](https://js2me.github.io/mobx-view-model/api/view-model-store/interface#has-vmlookup)
   * @param vmLookup - The ID or class type of the view model. See {@link ViewModelLookup}.
   * @returns True if the instance exists, false otherwise.
   */
  has<T extends VMBase | AnyViewModelSimple>(
    vmLookup: Maybe<ViewModelLookup<T>>,
  ): boolean {
    const id = this.getId(vmLookup);

    if (!id) return false;

    return this.viewModels.has(id);
  }

  /**
   * [**Documentation**](https://js2me.github.io/mobx-view-model/api/view-model-store/interface#get-vmlookup)
   * @param vmLookup - The ID or class type of the view model. See {@link ViewModelLookup}.
   * @returns The view model instance, or null if not found.
   */
  get<T extends VMBase | AnyViewModelSimple>(
    vmLookup: Maybe<ViewModelLookup<T>>,
  ): T | null {
    const id = this.getId(vmLookup);

    if (!id) return null;

    return (
      (this.viewModels.get(id) as Maybe<T> | undefined) ?? null
    );
  }

  /**
   * [**Documentation**](https://js2me.github.io/mobx-view-model/api/view-model-store/interface#getall-vmlookup)
   * @param vmLookup - The ID or class type of the view model. See {@link ViewModelLookup}.
   * @returns All view model instances matching the lookup.
   */
  getAll<T extends VMBase | AnyViewModelSimple>(
    vmLookup: Maybe<ViewModelLookup<T>>,
  ): T[] {
    const viewModelIds = this.getIds(vmLookup);

    return viewModelIds.map(
      (id) => this.viewModels.get(id) as T,
    );
  }

  /**
   * Indexes the instance id by its class so `get(CartPageVM)` / `useViewModel(CartPageVM)` work.
   */
  protected attachVMConstructor(
    model: VMBase | AnyViewModelSimple,
    modelId = model.id!,
    isNewKey = false,
  ) {
    const constructor = (model as any).constructor as Class<any, any>;
    const vmIds = this.viewModelIdsByClasses.get(constructor);

    if (vmIds) {
      // connect already checked the map. Scanning here makes a list of N
      // new siblings of the same class take quadratic time to register.
      if (isNewKey || !vmIds.includes(modelId)) {
        vmIds.push(modelId);
      }
    } else {
      this.viewModelIdsByClasses.set(constructor, [modelId]);
    }
  }

  protected dettachVMConstructor(model: VMBase | AnyViewModelSimple, modelId = model.id!) {
    const constructor = (model as any).constructor as Class<any, any>;
    const vmIds = this.viewModelIdsByClasses.get(constructor);
    if (!vmIds) return;
    const index = vmIds.indexOf(modelId);
    if (index < 0) return;
    // Keep the observable array, just as attachVMConstructor does on push.
    if (vmIds.length === 1) this.viewModelIdsByClasses.delete(constructor);
    else vmIds.splice(index, 1);
  }

  clean(): void {
    this.extraIds = undefined;
    this.viewModels.clear();
    this.linkedAnchorVMClasses.clear();
    this.viewModelIdsByClasses.clear();
  }
}
