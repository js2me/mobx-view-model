import { _internals, ViewModelBase, ViewModelStoreBase } from 'mobx-view-model';
import { expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { useCreateViewModel, ViewModelsProvider } from './index.js';
import { mount } from './test-utils.fixture.js';

function runSetup(store: ViewModelStoreBase, setup: () => void) {
  const Child = defineComponent({
    setup() {
      setup();
      return () => null;
    },
  });
  const result = mount(
    defineComponent({
      setup: () => () =>
        h(ViewModelsProvider, { value: store }, () => h(Child)),
    }),
  );
  result.unmount();
}

it('disposes an unregistered instance when preparing anchor rollback fails', () => {
  const store = new ViewModelStoreBase();
  const error = new Error('preparation failed');
  const dispose = vi.fn();
  class VM extends ViewModelBase {
    protected willUnmount() {
      dispose();
    }
  }
  vi.spyOn(store, _internals.prepareAnchorRollback).mockImplementation(() => {
    throw error;
  });
  const connect = vi.spyOn(store, 'connect');
  runSetup(store, () => {
    expect(() => useCreateViewModel(VM, {}, { anchors: [{}] })).toThrow(error);
  });
  expect(connect).not.toHaveBeenCalled();
  expect(dispose).toHaveBeenCalledOnce();
  expect(store.get(VM)).toBeNull();
});

it.each(['idle', 'idle-async', 'mounted', 'mounting'] as const)(
  'rolls back only a mount started by a failed acquisition (previously %s)',
  async (state) => {
    const store = new ViewModelStoreBase();
    Object.defineProperty(store, _internals.prepareAnchorRollback, {
      value: undefined,
    });
    const finish = Promise.withResolvers<void>();
    const active = state === 'mounted' || state === 'mounting';
    class VM extends ViewModelBase {
      protected willMount() {
        if (state === 'mounting' || state === 'idle-async')
          return finish.promise;
      }
      get label() {
        return this.props.label;
      }
    }
    const model = store.define({
      VM,
      id: 'shared',
      payload: {},
      props: { label: 'original' },
    });
    const mounted = active ? model.mount() : undefined;
    const unmount = vi.spyOn(model, 'unmount');
    const error = new Error('rejected link');
    vi.spyOn(store, 'link').mockImplementation(() => {
      throw error;
    });
    runSetup(store, () => {
      expect(() =>
        useCreateViewModel(
          VM,
          {},
          {
            id: 'shared',
            props: { label: 'failed' },
            anchors: [{}],
          },
        ),
      ).toThrow(error);
    });
    if (state === 'idle-async') finish.reject(new Error('cancelled mount'));
    else finish.resolve();
    await mounted;
    try {
      expect(store.get('shared')).toBe(model);
      expect(model.label).toBe('original');
      expect(unmount).toHaveBeenCalledTimes(active ? 0 : 1);
      expect(model.isMounted).toBe(active);
    } finally {
      store.unmount(model);
    }
  },
);

it('keeps the first Vue owner when a second deferred link fails', () => {
  const store = new ViewModelStoreBase();
  Object.defineProperty(store, _internals.prepareAnchorRollback, {
    value: undefined,
  });
  const dispose = vi.fn();
  class VM extends ViewModelBase {
    protected willUnmount() {
      dispose();
    }
    get label() {
      return this.props.label;
    }
  }
  runSetup(store, () => {
    const model = useCreateViewModel(
      VM,
      {},
      { id: 'shared', props: { label: 'one' } },
    );
    vi.spyOn(store, 'link').mockImplementation(() => {
      throw new Error('unavailable');
    });
    expect(() =>
      useCreateViewModel(
        VM,
        {},
        {
          id: 'shared',
          props: { label: 'two' },
          anchors: [{}],
        },
      ),
    ).toThrow('unavailable');
    expect(model.label).toBe('one');
    expect(model.isMounted).toBe(true);
    expect(store.get(VM)).toBe(model);
    expect(dispose).not.toHaveBeenCalled();
  });
  expect(dispose).toHaveBeenCalledOnce();
  expect(store.get(VM)).toBeNull();
});
