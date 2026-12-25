import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import {
  action,
  computed,
  makeObservable,
  observable,
  reaction,
  runInAction,
} from 'mobx';
import {
  type ComponentProps,
  type PropsWithChildren,
  type ReactNode,
  useEffect,
  useRef,
  useState,
  memo,
} from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { describe, expect, expectTypeOf, it, test, vi } from 'vitest';
import { observer } from 'mobx-react-lite';
import { sleep } from 'yummies/async';
import { callFunction } from 'yummies/common';
import { createCounter } from 'yummies/complex';
import { applyObservable, comparer, observableRef } from 'yummies/mobx';
import type { AnyObject, EmptyObject, Maybe } from 'yummies/types';
import {
  _internals,
  isViewModel,
  ViewModelBase,
  type ViewModelParams,
  type ViewModelSimple,
  type ViewModelStore,
  ViewModelStoreBase,
  type ViewModelsRawConfig,
  viewModelsConfig,
} from 'mobx-view-model';
import { ViewModelBaseMock } from '../../../core/src/view-model/view-model.base.test.js';
import { ViewModelStoreBaseMock } from '../../../core/src/view-model/view-model.store.base.test.js';
import { ViewModelsProvider } from '../components/index.js';
import { useViewModel } from '../hooks/use-view-model.js';
import { type ViewModelProps, withViewModel } from './with-view-model.js';

const createVMStoreWrapper = (vmStore: ViewModelStore) => {
  return ({ children }: { children?: ReactNode }) => {
    return <ViewModelsProvider value={vmStore}>{children}</ViewModelsProvider>;
  };
};

describe('withViewModel', () => {
  test('rejects View components already wrapped in observer or memo', () => {
    class VM extends ViewModelBaseMock {}
    const View = ({ model }: ViewModelProps<VM>) => (
      <div>{model.id}</div>
    );
    const error =
      'Error #4: [mobx-view-model-react] You are trying to wrap a View component in `observer` or `React.memo` inside `withViewModel`. `withViewModel` already applies `observer` automatically, so do not wrap the View component manually.\n' +
      'More info: https://js2me.github.io/mobx-view-model/errors/4';

    expect(() => withViewModel(VM, observer(View))).toThrow(error);
    expect(() => withViewModel(VM, memo(View))).toThrow(error);
  });

  test('renders', async () => {
    class VM extends ViewModelBaseMock {
      mount() {
        super.mount();
      }
    }
    const View = ({ model }: ViewModelProps<VM>) => {
      return <div data-testid={'view'}>{`hello ${model.id}`}</div>;
    };
    const VMChargedComponent = withViewModel(VM, View);

    await act(async () => render(<VMChargedComponent />));
    expect(screen.getByText(/hello /)).toBeDefined();
  });

  describe('SSR', () => {
    const renderOnServer = (node: ReactNode, ssr = true) => {
      const originalMode = viewModelsConfig.mode;
      const originalIsClient = _internals.isClient;
      if (ssr) {
        viewModelsConfig.mode = 'ssr';
      }
      _internals.isClient = false;
      vi.stubGlobal('window', undefined);
      try {
        return renderToString(<>{node}</>);
      } finally {
        viewModelsConfig.mode = originalMode;
        _internals.isClient = originalIsClient;
        vi.unstubAllGlobals();
      }
    };

    test('renders view on SSR without store (sync mount)', () => {
      class VM extends ViewModelBaseMock {}
      const View = ({ model }: ViewModelProps<VM>) => {
        return <div data-testid={'view'}>{`view rendered ${model.id}`}</div>;
      };
      const VMChargedComponent = withViewModel(VM, View, {
        fallback: () => 'fallback-ssr'
});

      const html = renderOnServer(<VMChargedComponent />);
      expect(html).toMatch(/view rendered /);
      expect(html).not.toContain('fallback-ssr');
    });

    test('uses getPayload for SSR main view (sync mount)', () => {
      class VM extends ViewModelBaseMock<{ value: string }> {}
      const View = ({ model }: ViewModelProps<VM>) => {
        return <div>{`payload ${model.payload.value}`}</div>;
      };
      const VMChargedComponent = withViewModel(VM, View, {
        getPayload: (props: { payload: { value: string } }) => ({
          value: `server-${props.payload.value}`
}),
        fallback: ({ payload }: { payload?: { value: string } }) =>
          `fallback ${payload?.value ?? ''}`
});

      const html = renderOnServer(
        <VMChargedComponent payload={{ value: 'x' }} />,
      );
      expect(html).toContain('payload server-x');
      expect(html).not.toContain('fallback');
    });

    test('renders view on SSR with store (sync attach)', () => {
      class VM extends ViewModelBaseMock {}
      const View = ({ model }: ViewModelProps<VM>) => {
        return <div>{`hello ${model.id}`}</div>;
      };
      const vmStore = new ViewModelStoreBaseMock();
      const Component = withViewModel(VM, View, {
        fallback: () => 'fallback-ssr'
});

      const html = renderOnServer(
        <ViewModelsProvider value={vmStore}>
          <Component />
        </ViewModelsProvider>,
      );
      expect(html).toMatch(/hello /);
      expect(html).not.toContain('fallback-ssr');
    });

    test('renders view when store already has VM attached', async () => {
      class VM extends ViewModelBaseMock {}
      const View = ({ model }: ViewModelProps<VM>) => {
        return <div>{`hello ${model.id}`}</div>;
      };
      const vmStore = new ViewModelStoreBaseMock();
      const vm = vmStore.define({ id: 'ssr-1', VM, payload: {} });
      vm.mount();

      const Component = withViewModel(VM, View, {
        id: 'ssr-1'
});

      const html = renderOnServer(
        <ViewModelsProvider value={vmStore}>
          <Component />
        </ViewModelsProvider>,
      );
      expect(html).toContain('hello ssr-1');
    });

    test('invokes reactHook on server with store', () => {
      class VM extends ViewModelBaseMock {}
      const View = ({ model }: ViewModelProps<VM>) => {
        return <div>{`hello ${model.id}`}</div>;
      };
      const vmStore = new ViewModelStoreBaseMock();
      const reactHook = vi.fn();
      const Component = withViewModel(VM, View, {
        reactHook,
        fallback: () => 'fallback-ssr'
});

      renderOnServer(
        <ViewModelsProvider value={vmStore}>
          <Component />
        </ViewModelsProvider>,
      );

      expect(reactHook).toHaveBeenCalledTimes(1);
      expect(reactHook.mock.calls[0]?.[2]).toBe(vmStore);
    });

    test('nextjs-like SSR + hydration renders same markup', async () => {
      class VM extends ViewModelBaseMock<{ value: string }> {}
      const View = ({ model }: ViewModelProps<VM>) => {
        return <div>{`hello ${model.id} ${model.payload.value}`}</div>;
      };
      const Component = withViewModel(VM, View, {
        id: 'ssr-hydration',
        fallback: () => 'loading'
});

      const originalMode = viewModelsConfig.mode;
      const html = renderOnServer(<Component payload={{ value: 'next' }} />);
      expect(html).toContain('hello ssr-hydration next');
      expect(html).not.toContain('loading');

      const container = document.createElement('div');
      container.innerHTML = html;

      let root: any = null;
      try {
        viewModelsConfig.mode = 'ssr';
        await act(async () => {
          root = hydrateRoot(
            container,
            <Component payload={{ value: 'next' }} />,
          );
        });

        expect(container.textContent).toContain('hello ssr-hydration next');
      } finally {
        viewModelsConfig.mode = originalMode;
        root?.unmount();
      }
    });

    test('async mount shows fallback on SSR and CSR initial', async () => {
      class VM extends ViewModelBaseMock {
        async mount() {
          await sleep(100);
          super.mount();
        }
      }
      const View = ({ model }: ViewModelProps<VM>) => {
        return <div>{`hello ${model.id}`}</div>;
      };
      const Component = withViewModel(VM, View, {
        id: 'async-1',
        fallback: () => 'loading'
});

      const html = renderOnServer(<Component />, false);
      expect(html).toContain('loading');

      vi.useFakeTimers();
      try {
        render(<Component />);
        expect(screen.getByText('loading')).toBeDefined();

        await act(async () => {
          vi.advanceTimersByTime(100);
          await Promise.resolve();
        });

        await act(async () => {
          vi.runAllTimers();
          await Promise.resolve();
        });

        expect(screen.getByText('hello async-1')).toBeDefined();
      } finally {
        vi.useRealTimers();
      }
    });

    test('hydrates preloaded payload from store in SSR/CSR (static id)', async () => {
      class VM extends ViewModelBaseMock<{ count: number }> {}
      const View = ({ model }: ViewModelProps<VM>) => {
        return <div>{`count ${model.payload.count}`}</div>;
      };
      const vmStore = new ViewModelStoreBaseMock();

      const Component = withViewModel(VM, View, {
        id: 'hydration-store',
        fallback: () => 'loading'
});

      const html = renderOnServer(
        <ViewModelsProvider value={vmStore}>
          <Component payload={{ count: 1 }} />
        </ViewModelsProvider>,
      );

      const container = document.createElement('div');
      container.innerHTML = html;

      let root: any = null;
      await act(async () => {
        root = hydrateRoot(
          container,
          <ViewModelsProvider value={vmStore}>
            <Component payload={{ count: 1 }} />
          </ViewModelsProvider>,
        );
      });

      await waitFor(() => expect(container.textContent).toContain('count 1'));
      await waitFor(() => {
        const vmFromStore = vmStore.get('hydration-store') as VM | null;
        expect(vmFromStore?.payload.count).toBe(1);
      });
      root?.unmount();
    });

    test('updates hydrated payload in ViewModelBase after CSR render (static id)', async () => {
      class VM extends ViewModelBaseMock<{ count: number }> {}
      const View = ({ model }: ViewModelProps<VM>) => {
        return <div>{`count ${model.payload.count}`}</div>;
      };
      const vmStore = new ViewModelStoreBaseMock();

      const Component = withViewModel(VM, View, {
        id: 'hydration-update',
        fallback: () => 'loading'
});

      const html = renderOnServer(
        <ViewModelsProvider value={vmStore}>
          <Component payload={{ count: 1 }} />
        </ViewModelsProvider>,
      );

      const container = document.createElement('div');
      container.innerHTML = html;

      let root: any = null;
      await act(async () => {
        root = hydrateRoot(
          container,
          <ViewModelsProvider value={vmStore}>
            <Component payload={{ count: 1 }} />
          </ViewModelsProvider>,
        );
      });

      await waitFor(() => {
        const vmFromStore = vmStore.get('hydration-update') as VM | null;
        expect(vmFromStore?.payload.count).toBe(1);
      });
      const vm = vmStore.get('hydration-update') as VM;

      await act(async () => {
        root?.render(
          <ViewModelsProvider value={vmStore}>
            <Component payload={{ count: 2 }} />
          </ViewModelsProvider>,
        );
      });

      expect(container.textContent).toContain('count 2');
      root?.unmount();
    });

    test('hydrates preloaded payload from store in SSR/CSR (generated id)', async () => {
      class VM extends ViewModelBaseMock<{ count: number }> {}
      const View = ({ model }: ViewModelProps<VM>) => {
        return <div>{`count ${model.payload.count}`}</div>;
      };
      const vmStore = new ViewModelStoreBaseMock();

      const Component = withViewModel(VM, View, {
        fallback: () => 'loading'
});

      const html = renderOnServer(
        <ViewModelsProvider value={vmStore}>
          <Component payload={{ count: 1 }} />
        </ViewModelsProvider>,
      );

      const container = document.createElement('div');
      container.innerHTML = html;

      let root: any = null;
      await act(async () => {
        root = hydrateRoot(
          container,
          <ViewModelsProvider value={vmStore}>
            <Component payload={{ count: 1 }} />
          </ViewModelsProvider>,
        );
      });

      await waitFor(() => expect(container.textContent).toContain('count 1'));
      await waitFor(() => {
        const vmFromStore = vmStore.get(VM) as VM | null;
        expect(vmFromStore?.payload.count).toBe(1);
      });
      root?.unmount();
    });

    test('updates hydrated payload in ViewModelBase after CSR render (generated id)', async () => {
      class VM extends ViewModelBaseMock<{ count: number }> {}
      const View = ({ model }: ViewModelProps<VM>) => {
        return <div>{`count ${model.payload.count}`}</div>;
      };
      const vmStore = new ViewModelStoreBaseMock();

      const Component = withViewModel(VM, View, {
        fallback: () => 'loading'
});

      const html = renderOnServer(
        <ViewModelsProvider value={vmStore}>
          <Component payload={{ count: 1 }} />
        </ViewModelsProvider>,
      );

      const container = document.createElement('div');
      container.innerHTML = html;

      let root: any = null;
      await act(async () => {
        root = hydrateRoot(
          container,
          <ViewModelsProvider value={vmStore}>
            <Component payload={{ count: 1 }} />
          </ViewModelsProvider>,
        );
      });

      await waitFor(() => {
        const vmFromStore = vmStore.get(VM) as VM | null;
        expect(vmFromStore?.payload.count).toBe(1);
      });
      const vm = vmStore.get(VM) as VM;

      await act(async () => {
        root?.render(
          <ViewModelsProvider value={vmStore}>
            <Component payload={{ count: 2 }} />
          </ViewModelsProvider>,
        );
      });

      expect(container.textContent).toContain('count 2');
      root?.unmount();
    });

    test('hydrates payloads for two different VMs in SSR/CSR (generated id)', async () => {
      class VMFirst extends ViewModelBaseMock<{ count: number }> {}
      class VMSecond extends ViewModelBaseMock<{ total: number }> {}

      const ViewFirst = ({ model }: ViewModelProps<VMFirst>) => {
        return <div>{`first ${model.payload.count}`}</div>;
      };
      const ViewSecond = ({ model }: ViewModelProps<VMSecond>) => {
        return <div>{`second ${model.payload.total}`}</div>;
      };

      const vmStore = new ViewModelStoreBaseMock();
      const ComponentFirst = withViewModel(VMFirst, ViewFirst, {
        fallback: () => 'loading'
});
      const ComponentSecond = withViewModel(VMSecond, ViewSecond, {
        fallback: () => 'loading'
});

      const html = renderOnServer(
        <ViewModelsProvider value={vmStore}>
          <ComponentFirst payload={{ count: 1 }} />
          <ComponentSecond payload={{ total: 10 }} />
        </ViewModelsProvider>,
      );

      const container = document.createElement('div');
      container.innerHTML = html;

      let root: any = null;
      await act(async () => {
        root = hydrateRoot(
          container,
          <ViewModelsProvider value={vmStore}>
            <ComponentFirst payload={{ count: 1 }} />
            <ComponentSecond payload={{ total: 10 }} />
          </ViewModelsProvider>,
        );
      });

      await waitFor(() => expect(container.textContent).toContain('first 1'));
      await waitFor(() => expect(container.textContent).toContain('second 10'));
      await waitFor(() => {
        const vmFirst = vmStore.get(VMFirst) as VMFirst | null;
        const vmSecond = vmStore.get(VMSecond) as VMSecond | null;
        expect(vmFirst?.payload.count).toBe(1);
        expect(vmSecond?.payload.total).toBe(10);
      });
      root?.unmount();
    });

    test('updates hydrated payloads for two different VMs after CSR render (generated id)', async () => {
      class VMFirst extends ViewModelBaseMock<{ count: number }> {}
      class VMSecond extends ViewModelBaseMock<{ total: number }> {}

      const ViewFirst = ({ model }: ViewModelProps<VMFirst>) => {
        return <div>{`first ${model.payload.count}`}</div>;
      };
      const ViewSecond = ({ model }: ViewModelProps<VMSecond>) => {
        return <div>{`second ${model.payload.total}`}</div>;
      };

      const vmStore = new ViewModelStoreBaseMock();
      const ComponentFirst = withViewModel(VMFirst, ViewFirst, {
        fallback: () => 'loading'
});
      const ComponentSecond = withViewModel(VMSecond, ViewSecond, {
        fallback: () => 'loading'
});

      const html = renderOnServer(
        <ViewModelsProvider value={vmStore}>
          <ComponentFirst payload={{ count: 1 }} />
          <ComponentSecond payload={{ total: 10 }} />
        </ViewModelsProvider>,
      );

      const container = document.createElement('div');
      container.innerHTML = html;

      let root: any = null;
      await act(async () => {
        root = hydrateRoot(
          container,
          <ViewModelsProvider value={vmStore}>
            <ComponentFirst payload={{ count: 1 }} />
            <ComponentSecond payload={{ total: 10 }} />
          </ViewModelsProvider>,
        );
      });

      await waitFor(() => {
        const vmFirst = vmStore.get(VMFirst) as VMFirst | null;
        const vmSecond = vmStore.get(VMSecond) as VMSecond | null;
        expect(vmFirst?.payload.count).toBe(1);
        expect(vmSecond?.payload.total).toBe(10);
      });
      const vmFirst = vmStore.get(VMFirst) as VMFirst;
      const vmSecond = vmStore.get(VMSecond) as VMSecond;

      await act(async () => {
        root?.render(
          <ViewModelsProvider value={vmStore}>
            <ComponentFirst payload={{ count: 2 }} />
            <ComponentSecond payload={{ total: 20 }} />
          </ViewModelsProvider>,
        );
      });

      expect(container.textContent).toContain('first 2');
      expect(container.textContent).toContain('second 20');
      expect(vmFirst.spies.setPayload).toHaveBeenCalled();
      expect(vmSecond.spies.setPayload).toHaveBeenCalled();
      root?.unmount();
    });

    test('hydrates payloads for two different VMs in SSR/CSR (static id)', async () => {
      class VMFirst extends ViewModelBaseMock<{ count: number }> {}
      class VMSecond extends ViewModelBaseMock<{ total: number }> {}

      const ViewFirst = ({ model }: ViewModelProps<VMFirst>) => {
        return <div>{`first ${model.payload.count}`}</div>;
      };
      const ViewSecond = ({ model }: ViewModelProps<VMSecond>) => {
        return <div>{`second ${model.payload.total}`}</div>;
      };

      const vmStore = new ViewModelStoreBaseMock();
      const ComponentFirst = withViewModel(VMFirst, ViewFirst, {
        id: 'vm-first',
        fallback: () => 'loading'
});
      const ComponentSecond = withViewModel(VMSecond, ViewSecond, {
        id: 'vm-second',
        fallback: () => 'loading'
});

      const html = renderOnServer(
        <ViewModelsProvider value={vmStore}>
          <ComponentFirst payload={{ count: 1 }} />
          <ComponentSecond payload={{ total: 10 }} />
        </ViewModelsProvider>,
      );

      const container = document.createElement('div');
      container.innerHTML = html;

      let root: any = null;
      await act(async () => {
        root = hydrateRoot(
          container,
          <ViewModelsProvider value={vmStore}>
            <ComponentFirst payload={{ count: 1 }} />
            <ComponentSecond payload={{ total: 10 }} />
          </ViewModelsProvider>,
        );
      });

      await waitFor(() => expect(container.textContent).toContain('first 1'));
      await waitFor(() => expect(container.textContent).toContain('second 10'));
      await waitFor(() => {
        const vmFirst = vmStore.get('vm-first') as VMFirst | null;
        const vmSecond = vmStore.get('vm-second') as VMSecond | null;
        expect(vmFirst?.payload.count).toBe(1);
        expect(vmSecond?.payload.total).toBe(10);
      });
      root?.unmount();
    });

    test('updates hydrated payloads for two different VMs after CSR render (static id)', async () => {
      class VMFirst extends ViewModelBaseMock<{ count: number }> {}
      class VMSecond extends ViewModelBaseMock<{ total: number }> {}

      const ViewFirst = ({ model }: ViewModelProps<VMFirst>) => {
        return <div>{`first ${model.payload.count}`}</div>;
      };
      const ViewSecond = ({ model }: ViewModelProps<VMSecond>) => {
        return <div>{`second ${model.payload.total}`}</div>;
      };

      const vmStore = new ViewModelStoreBaseMock();
      const ComponentFirst = withViewModel(VMFirst, ViewFirst, {
        id: 'vm-first',
        fallback: () => 'loading'
});
      const ComponentSecond = withViewModel(VMSecond, ViewSecond, {
        id: 'vm-second',
        fallback: () => 'loading'
});

      const html = renderOnServer(
        <ViewModelsProvider value={vmStore}>
          <ComponentFirst payload={{ count: 1 }} />
          <ComponentSecond payload={{ total: 10 }} />
        </ViewModelsProvider>,
      );

      const container = document.createElement('div');
      container.innerHTML = html;

      let root: any = null;
      await act(async () => {
        root = hydrateRoot(
          container,
          <ViewModelsProvider value={vmStore}>
            <ComponentFirst payload={{ count: 1 }} />
            <ComponentSecond payload={{ total: 10 }} />
          </ViewModelsProvider>,
        );
      });

      await waitFor(() => {
        const vmFirst = vmStore.get('vm-first') as VMFirst | null;
        const vmSecond = vmStore.get('vm-second') as VMSecond | null;
        expect(vmFirst?.payload.count).toBe(1);
        expect(vmSecond?.payload.total).toBe(10);
      });
      const vmFirst = vmStore.get('vm-first') as VMFirst;
      const vmSecond = vmStore.get('vm-second') as VMSecond;

      await act(async () => {
        root?.render(
          <ViewModelsProvider value={vmStore}>
            <ComponentFirst payload={{ count: 2 }} />
            <ComponentSecond payload={{ total: 20 }} />
          </ViewModelsProvider>,
        );
      });

      expect(container.textContent).toContain('first 2');
      expect(container.textContent).toContain('second 20');
      root?.unmount();
    });
  });

  test('renders fallback', async () => {
    class VM extends ViewModelBaseMock {
      mount() {}
    }
    const View = ({ model }: ViewModelProps<VM>) => {
      return <div data-testid={'view'}>{`hello ${model.id}`}</div>;
    };
    const Component = withViewModel(VM, View, {
      fallback: () => {
        return 'fallback';
      }
});

    const { container } = await act(async () => render(<Component />));
    expect(container).toMatchInlineSnapshot(`
      <div>
        fallback
      </div>
    `);
  });

  test('shows the fallback when an unmounted VM starts a new async mount', async () => {
    let finish!: () => void;
    let pending: Promise<void> | undefined;
    class PageVM extends ViewModelBase {
      protected willMount() { return pending; }
    }
    const store = new ViewModelStoreBase();
    const Page = withViewModel(PageVM, () => 'ready', { fallback: () => 'loading' });
    const view = render(<ViewModelsProvider value={store}><Page /></ViewModelsProvider>);
    const model = store.get(PageVM)!;
    expect(view.container.textContent).toBe('ready');
    act(() => model.unmount());
    pending = new Promise<void>(resolve => { finish = resolve; });
    act(() => { void model.mount(); });
    expect(view.container.textContent).toBe('loading');
    await act(async () => finish());
    expect(view.container.textContent).toBe('ready');
    view.unmount();
  });

  test('renders fallback (times)', async () => {
    class VM extends ViewModelBaseMock {
      mount() {}
    }
    const View = ({ model }: ViewModelProps<VM>) => {
      return <div data-testid={'view'}>{`hello ${model.id}`}</div>;
    };

    const spyFallbackRender = vi.fn(() => 'fallback');

    const Component = withViewModel(VM, View, {
      fallback: spyFallbackRender
});

    await act(async () => render(<Component />));
    expect(spyFallbackRender).toHaveBeenCalledTimes(1);
  });

  test('renders fallback until commit mount completes synchronously', async () => {
    class VM extends ViewModelBaseMock {}
    const View = ({ model }: ViewModelProps<VM>) => {
      return <div data-testid={'view'}>{`hello ${model.id}`}</div>;
    };

    const spyFallbackRender = vi.fn(() => 'fallback');

    const Component = withViewModel(VM, View, {
      fallback: spyFallbackRender
});

    await act(async () => render(<Component />));

    expect(spyFallbackRender).toHaveBeenCalledTimes(1);
  });

  test('renders nesting', () => {
    const Component1 = withViewModel(ViewModelBaseMock, ({ children }: { children?: ReactNode }) => {
        return (
          <div data-testid={'parent-container'}>
            <div>parent</div>
            {children}
          </div>
        );
      });
    const Component2 = withViewModel(ViewModelBaseMock, () => {
      return <div>child</div>;
    });

    const { container } = render(
      <Component1>
        <Component2 />
      </Component1>,
    );

    expect(container.firstChild).toMatchInlineSnapshot(`
      <div
        data-testid="parent-container"
      >
        <div>
          parent
        </div>
        <div>
          child
        </div>
      </div>
    `);
  });

  test('renders twice', async () => {
    class VM extends ViewModelBaseMock {}
    const View = ({ model }: ViewModelProps<VM>) => {
      return <div>{`hello ${model.id}`}</div>;
    };
    const ComponentA = withViewModel(VM, View, { id: 'a' });
    const ComponentB = withViewModel(VM, View, { id: 'b' });

    render(
      <>
        <ComponentA />
        <ComponentB />
      </>,
    );
    expect(screen.getByText('hello a')).toBeDefined();
    expect(screen.getByText('hello b')).toBeDefined();
  });

  test('useViewModel(AnotherComponent) returns VM when anchors in config', async () => {
    class VM extends ViewModelBaseMock {
      foo = 'foooooo';
    }
    const View = ({ model }: ViewModelProps<VM>) => (
      <div data-testid="view">{`hello_${model.id}_${model.foo}`}</div>
    );
    const Anchor = () => <span data-testid="anchor-placeholder" />;
    const Consumer = () => {
      const model = useViewModel<VM>(Anchor);
      return <span data-testid="anchor">{`${model.foo}_anchor`}</span>;
    };
    const Component = withViewModel(VM, View, {
      id: 'anchored',
      anchors: [Anchor],
    });

    const vmStore = new ViewModelStoreBaseMock();
    await act(async () =>
      render(
        <ViewModelsProvider value={vmStore}>
          <Component />
          <Consumer />
        </ViewModelsProvider>,
      ),
    );
    expect(screen.getByText('hello_anchored_foooooo')).toBeDefined();
    expect(screen.getByText('foooooo_anchor')).toBeDefined();
  });

  test('useViewModel(AnotherComponent) returns VM when connect() used', async () => {
    class VM extends ViewModelBaseMock {
      foo = 'foooooo';
    }
    const View = ({ model }: ViewModelProps<VM>) => (
      <div data-testid="view">{`hello_${model.id}_${model.foo}`}</div>
    );
    const Anchor = () => <span data-testid="anchor-placeholder" />;
    const Consumer = () => {
      const model = useViewModel<VM>(Anchor);
      return <span data-testid="anchor">{`${model.foo}_anchor`}</span>;
    };
    const Component = withViewModel(VM, View, { id: 'connected' }).connect(Anchor);

    const vmStore = new ViewModelStoreBaseMock();
    await act(async () =>
      render(
        <ViewModelsProvider value={vmStore}>
          <Component />
          <Consumer />
        </ViewModelsProvider>,
      ),
    );
    expect(screen.getByText('hello_connected_foooooo')).toBeDefined();
    expect(screen.getByText('foooooo_anchor')).toBeDefined();
  });

  test('renders with fixed id', () => {
    class VM extends ViewModelBaseMock {}
    const View = ({ model }: ViewModelProps<VM>) => {
      return <div>{`hello ${model.id}`}</div>;
    };
    const VMChargedComponent = withViewModel(VM, View, { id: 'my-test' });

    render(<VMChargedComponent />);
    expect(screen.getByText('hello my-test')).toBeDefined();
  });

  test('renders twice with fixed id', async () => {
    class VM extends ViewModelBaseMock {}
    const View = ({ model }: ViewModelProps<VM>) => {
      return <div>{`hello ${model.id}`}</div>;
    };
    const Component = withViewModel(VM, View, { id: 'my-test' });

    render(
      <>
        <Component />
        <Component />
      </>,
    );
    expect(await screen.findAllByText('hello my-test')).toHaveLength(2);
  });

  test('View should be only mounted (renders only 1 time)', () => {
    class VM extends ViewModelBaseMock {}
    const View = vi.fn(({ model }: ViewModelProps<VM>) => {
      return <div>{`hello ${model.id}`}</div>;
    });
    const VMChargedComponent = withViewModel(VM, View);

    render(<VMChargedComponent />);
    expect(View).toHaveBeenCalledTimes(1);
  });

  test('updates view when component props change', async () => {
    class VM extends ViewModelBaseMock {}
    const View = ({ model, title }: ViewModelProps<VM> & { title: string }) => {
      return <div>{`${title}-${model.id}`}</div>;
    };
    const Component = withViewModel(VM, View, { id: 'props-vm' });

    const SuperContainer = () => {
      const [title, setTitle] = useState('first');
      return (
        <>
          <button data-testid="toggle" onClick={() => setTitle('second')}>
            toggle
          </button>
          <Component title={title} />
        </>
      );
    };

    await act(async () => render(<SuperContainer />));

    fireEvent.click(screen.getByTestId('toggle'));

    expect(screen.getByText('second-props-vm')).toBeDefined();
  });

  test('withViewModel reactHook runs during initial render and commit update', () => {
    class VM extends ViewModelBaseMock {}
    const View = vi.fn(({ model }: ViewModelProps<VM>) => {
      return <div>{`hello ${model.id}`}</div>;
    });

    const useHookSpy = vi.fn(() => {});

    const Component = withViewModel(VM, View, {
      reactHook: useHookSpy
});

    render(<Component />);
    expect(useHookSpy).toHaveBeenCalledTimes(2);
  });

  test('reactHook sees the current provider while the VM retains its original store', () => {
    class VM extends ViewModelBaseMock {}
    const first = new ViewModelStoreBaseMock();
    const second = new ViewModelStoreBaseMock();
    const reactHook = vi.fn();
    const Component = withViewModel(VM, () => null, { id: 'retained', reactHook });
    const tree = (store: ViewModelStore) => <ViewModelsProvider value={store}><Component /></ViewModelsProvider>;
    const view = render(tree(first));
    const model = first.get('retained');
    expect(model).toBeInstanceOf(VM);
    view.rerender(tree(second));
    expect(reactHook.mock.lastCall?.[2]).toBe(second);
    expect(first.get('retained')).toBe(model);
    expect(second.get('retained')).toBeNull();
    view.unmount();
    expect(first.get('retained')).toBeNull();
  });

  test('memo preserves anchor lookup, provider changes and observed updates', () => {
    class PageVM extends ViewModelBase {}
    const first = new ViewModelStoreBase();
    const second = new ViewModelStoreBase();
    const value = observable.box('initial');
    const reactHook = vi.fn();
    const Anchor = () => null;
    const Page = withViewModel(PageVM, () => <span>{value.get()}</span>, { memo: true, reactHook });
    expect(Page.connect(Anchor)).toBe(Page);
    const Lookup = () => {
      const model = useViewModel(Page);
      expect(model).toBeInstanceOf(PageVM);
      expect(useViewModel(Anchor)).toBe(model);
      return null;
    };
    const tree = (store: ViewModelStore) => (
      <ViewModelsProvider value={store}>
        <Page />
        {store === first && <Lookup />}
      </ViewModelsProvider>
    );
    const view = render(tree(first));
    expect(first.get(Page)).toBeInstanceOf(PageVM);
    expect(first.get(Anchor)).toBe(first.get(Page));
    reactHook.mockClear();
    view.rerender(tree(first));
    act(() => runInAction(() => value.set('updated')));
    expect(view.container.textContent).toBe('updated');
    expect(reactHook).not.toHaveBeenCalled();
    view.rerender(tree(second));
    expect(reactHook.mock.lastCall?.[2]).toBe(second);
    view.unmount();
    expect(first.get(Page)).toBeNull();
  });

  describe('payload manipulations', () => {
    test('View should be updated when payload is changed (no touching payload in View)', async () => {
      class VM extends ViewModelBaseMock<{ counter: number }> {}
      const View = vi.fn(({ model }: ViewModelProps<VM>) => {
        return <div>{`hello ${model.id}`}</div>;
      });
      const Component = withViewModel(VM, View);

      const SuperContainer = () => {
        const [counter, setCounter] = useState(0);

        return (
          <>
            <button
              data-testid={'increment'}
              onClick={() => setCounter(counter + 1)}
            >
              increment
            </button>
            <Component payload={{ counter }} />
          </>
        );
      };

      await act(() => render(<SuperContainer />));

      const incrementButton = screen.getByTestId('increment');

      fireEvent.click(incrementButton);
      fireEvent.click(incrementButton);
      fireEvent.click(incrementButton);

      expect(View).toHaveBeenCalledTimes(1);
    });
    test('View should be updated when payload is changed (touching payload in View)', async () => {
      class VM extends ViewModelBaseMock<{ counter: number }> {}
      const View = vi.fn(({ model }: ViewModelProps<VM>) => {
        return <div>{`hello ${model.id} ${model.payload.counter}`}</div>;
      });
      const Component = withViewModel(VM, View);

      const SuperContainer = () => {
        const [counter, setCounter] = useState(0);

        return (
          <>
            <button
              data-testid={'increment'}
              onClick={() => setCounter(counter + 1)}
            >
              increment
            </button>
            <Component payload={{ counter }} />
          </>
        );
      };

      await act(() => render(<SuperContainer />));

      const incrementButton = screen.getByTestId('increment');

      fireEvent.click(incrementButton);
      fireEvent.click(incrementButton);
      fireEvent.click(incrementButton);

      expect(screen.getByText(/hello .* 3/)).toBeDefined();
    });

    const createTestPayloadChanges = async ({
      vmConfig,
      wrapViewInObserver,
      renderPayloadInView,
      expectedCounterInPayload,
      expectedRerendersCountInVMComponentView,
    }: {
      vmConfig?: ViewModelsRawConfig;
      wrapViewInObserver?: boolean;
      renderPayloadInView?: boolean;
      expectedCounterInPayload: number;
      expectedRerendersCountInVMComponentView: number;
    }) => {
      let vm: ViewModelBaseMock<{ counter: number }> | null;

      class VM extends ViewModelBaseMock<{ counter: number }> {
        constructor(...args: any[]) {
          super(...args);
          vm = this;
        }
      }

      const vmConnectedComponentViewRenderSpy = vi.fn();

      let VMConnectedComponentView: React.ComponentType<ViewModelProps<VM>> = ({
        model,
      }: ViewModelProps<VM>) => {
        vmConnectedComponentViewRenderSpy();
        return renderPayloadInView ? (
          <div>{`hello ${model.id} ${model.payload.counter}`}</div>
        ) : (
          <div>{`hello ${model.id}`}</div>
        );
      };

      if (wrapViewInObserver) {
        VMConnectedComponentView = VMConnectedComponentView;
      }

      const Component = withViewModel(VM, VMConnectedComponentView as any, {
        vmConfig
});

      const SuperContainer = () => {
        const [counter, setCounter] = useState(0);
        const [, forceUpdate] = useState({});

        return (
          <>
            <button
              data-testid={'increment'}
              onClick={() => {
                setCounter(counter + 1);
              }}
            >
              increment
            </button>
            <button
              data-testid={'forceUpdate'}
              onClick={() => {
                forceUpdate({});
              }}
            >
              forceUpdate
            </button>
            <Component payload={{ counter }} />
          </>
        );
      };

      await act(() => render(<SuperContainer />));

      const incrementButton = screen.getByTestId('increment');
      const forceUpdateButton = screen.getByTestId('forceUpdate');

      fireEvent.click(incrementButton);
      fireEvent.click(incrementButton);
      fireEvent.click(incrementButton);

      // @ts-expect-error
      expect(vm?.payload).toEqual({ counter: expectedCounterInPayload });

      fireEvent.click(forceUpdateButton);
      fireEvent.click(forceUpdateButton);
      fireEvent.click(forceUpdateButton);

      expect(vmConnectedComponentViewRenderSpy).toHaveBeenCalledTimes(
        expectedRerendersCountInVMComponentView,
      );
    };

    test('View should have actual payload state (comparePayload: unset)', async () => {
      await createTestPayloadChanges({
        expectedCounterInPayload: 3,
        expectedRerendersCountInVMComponentView: 1,
      });
    });



    test('View should have actual payload state (comparePayload: strict)', async () => {
      await createTestPayloadChanges({
        vmConfig: { comparePayload: 'strict' },
        expectedCounterInPayload: 3,
        expectedRerendersCountInVMComponentView: 1,
      });
    });



    test('View should have actual payload state (comparePayload: shallow)', async () => {
      await createTestPayloadChanges({
        vmConfig: { comparePayload: 'shallow' },
        expectedCounterInPayload: 3,
        expectedRerendersCountInVMComponentView: 1,
      });
    });



    test('View should have actual payload state (comparePayload: false)', async () => {
      await createTestPayloadChanges({
        vmConfig: { comparePayload: false },
        expectedCounterInPayload: 3,
        expectedRerendersCountInVMComponentView: 1,
      });
    });



    test('View should have actual payload state (comparePayload: comparer.shallow)', async () => {
      await createTestPayloadChanges({
        vmConfig: { comparePayload: comparer.shallow },
        expectedCounterInPayload: 3,
        expectedRerendersCountInVMComponentView: 1,
      });
    });



    test('View should have actual payload state (comparePayload: comparer.structural)', async () => {
      await createTestPayloadChanges({
        vmConfig: { comparePayload: comparer.structural },
        expectedCounterInPayload: 3,
        expectedRerendersCountInVMComponentView: 1,
      });
    });



    test('View should have actual payload state (comparePayload: identity)', async () => {
      await createTestPayloadChanges({
        vmConfig: { comparePayload: (a, b) => a === b },
        expectedCounterInPayload: 3,
        expectedRerendersCountInVMComponentView: 1,
      });
    });



    test('View should have actual payload state (comparePayload: comparer.default)', async () => {
      await createTestPayloadChanges({
        vmConfig: { comparePayload: comparer.default },
        expectedCounterInPayload: 3,
        expectedRerendersCountInVMComponentView: 1,
      });
    });



  });

  test('access to parent view model x3', async ({ task, expect }) => {
    class VM1 extends ViewModelBaseMock {
      vm1Value = 'foo';
    }
    const Component1 = withViewModel(VM1, ({ children, model }: PropsWithChildren & ViewModelProps<VM1>) => {
        return <div data-testid={`vm-${model.vm1Value}`}>{children}</div>;
      });

    class VM2 extends ViewModelBaseMock<EmptyObject, VM1> {
      vm2Value = 'bar';
    }
    const Component2 = withViewModel(VM2, ({ children, model }: PropsWithChildren & ViewModelProps<VM2>) => {
        return (
          <div
            data-testid={`vm-${model.vm2Value}-${model.parentViewModel.vm1Value}`}
          >
            {children}
          </div>
        );
      });

    class VM3 extends ViewModelBaseMock<EmptyObject, VM2> {
      vm3Value = 'baz';
    }
    const Component3 = withViewModel(VM3, ({ children, model }: PropsWithChildren & ViewModelProps<VM3>) => {
        return (
          <div
            data-testid={`vm-${model.vm3Value}-${model.parentViewModel.vm2Value}`}
          >
            {children}
          </div>
        );
      });

    const { container } = await act(async () =>
      render(
        <Component1>
          <Component2>
            <Component3 />
          </Component2>
        </Component1>,
      ),
    );

    await expect(container.firstChild).toMatchFileSnapshot(
      `../../../../tests/snapshots/hoc/with-view-model/${task.name}.html`,
    );
  });

  describe('with ViewModelStore', () => {
    test('renders', async () => {
      class VM extends ViewModelBaseMock {}
      const View = ({ model }: ViewModelProps<VM>) => {
        return (
          <div>
            <div>{`hello my friend. Model id is ${model.id}`}</div>
          </div>
        );
      };
      const Component = withViewModel(VM, View);
      const vmStore = new ViewModelStoreBaseMock();

      const Wrapper = ({ children }: { children?: ReactNode }) => {
        return (
          <ViewModelsProvider value={vmStore}>{children}</ViewModelsProvider>
        );
      };

      await act(async () =>
        render(<Component />, {
          wrapper: Wrapper,
        }),
      );

      expect(screen.getByText(/hello my friend\. Model id is /)).toBeDefined();
    });

    test('able to get access to view model store', async () => {
      let viewModels: ViewModelStore = null as any;

      class VM extends ViewModelBaseMock {
        constructor(params: any) {
          super(params);
          viewModels = params.viewModels;
        }
      }
      const View = ({ model }: ViewModelProps<VM>) => {
        return (
          <div>
            <div>{`hello my friend. Model id is ${model.id}`}</div>
          </div>
        );
      };
      const Component = withViewModel(VM, View);
      const vmStore = new ViewModelStoreBaseMock();

      const Wrapper = ({ children }: { children?: ReactNode }) => {
        return (
          <ViewModelsProvider value={vmStore}>{children}</ViewModelsProvider>
        );
      };

      await act(async () =>
        render(<Component />, {
          wrapper: Wrapper,
        }),
      );

      expect(viewModels).toBeDefined();
      expect(
        [...vmStore._viewModels.values()].filter(
          (viewModel) => !isViewModel(viewModel) || viewModel.isMounted,
        ),
      ).toHaveLength(1);
    });

    test('access to parent view model x3', async ({ task }) => {
      const vmStore = new ViewModelStoreBaseMock();

      const Wrapper = ({ children }: { children?: ReactNode }) => {
        return (
          <ViewModelsProvider value={vmStore}>{children}</ViewModelsProvider>
        );
      };

      class VM1 extends ViewModelBaseMock {
        vm1Value = 'foo';
      }
      const Component1 = withViewModel(VM1, ({ children, model }: PropsWithChildren & ViewModelProps<VM1>) => {
          return <div data-testid={`vm-${model.vm1Value}`}>{children}</div>;
        });

      class VM2 extends ViewModelBaseMock<EmptyObject, VM1> {
        vm2Value = 'bar';
      }
      const Component2 = withViewModel(VM2, ({ children, model }: PropsWithChildren & ViewModelProps<VM2>) => {
          return (
            <div
              data-testid={`vm-${model.vm2Value}-${model.parentViewModel.vm1Value}`}
            >
              {children}
            </div>
          );
        });

      class VM3 extends ViewModelBaseMock<EmptyObject, VM2> {
        vm3Value = 'baz';
      }
      const Component3 = withViewModel(VM3, ({ children, model }: PropsWithChildren & ViewModelProps<VM3>) => {
          return (
            <div
              data-testid={`vm-${model.vm3Value}-${model.parentViewModel.vm2Value}`}
            >
              {children}
            </div>
          );
        });

      const { container } = await act(async () =>
        render(
          <Component1>
            <Component2>
              <Component3 />
            </Component2>
          </Component1>,
          {
            wrapper: Wrapper,
          },
        ),
      );

      await expect(container.firstChild).toMatchFileSnapshot(
        `../../../../tests/snapshots/hoc/with-view-model/view-model-store/${task.name}.html`,
      );
      expect(
        [...vmStore._viewModels.values()].filter(
          (viewModel) => !isViewModel(viewModel) || viewModel.isMounted,
        ),
      ).toHaveLength(3);
    });

    test('access to child view model through VM in the middle (Parent -> Middle -> Child) (using useEffect + setState)', async ({
      task,
      expect,
    }) => {
      const vmStore = new ViewModelStoreBaseMock();

      const Wrapper = ({ children }: { children?: ReactNode }) => {
        return (
          <ViewModelsProvider value={vmStore}>{children}</ViewModelsProvider>
        );
      };

      class ChildVM extends ViewModelBaseMock<EmptyObject, MiddleVM> {
        value = 'value-from-child';
      }
      const Child = withViewModel(ChildVM, ({ children, model }: PropsWithChildren & ViewModelProps<ChildVM>) => {
        return (
          <div data-testid={'child'}>
            <label>{model.value}</label>
            {children}
          </div>
        );
      }, {
        id: 'child'
});

      class ParentVM extends ViewModelBaseMock {
        value = 'value-from-parent';

        get child() {
          return vmStore.get<ChildVM>(Child);
        }

        get childValue() {
          return this.child?.value;
        }
      }
      const Parent = withViewModel(ParentVM, ({ children, model }: PropsWithChildren & ViewModelProps<ParentVM>) => {
          return (
            <div data-testid={'parent'}>
              <label>
                {model.value}
                {`and this is child value: "${model.childValue}"`}
              </label>
              {children}
              {model.child?.id}
            </div>
          );
        });

      class MiddleVM extends ViewModelBaseMock<EmptyObject, ParentVM> {
        value = 'value-from-middle';
      }
      const Middle = withViewModel(MiddleVM, ({ model }: PropsWithChildren & ViewModelProps<MiddleVM>) => {
          const [showChild, setShowChild] = useState(false);

          useEffect(() => {
            setTimeout(() => {
              setShowChild(true);
            }, 400);
          }, []);

          return (
            <div data-testid={'middle'}>
              <label>{model.value}</label>
              {showChild && <Child />}
            </div>
          );
        });

      const { container } = await act(async () =>
        render(
          <Parent>
            <Middle />
          </Parent>,
          {
            wrapper: Wrapper,
          },
        ),
      );

      await waitFor(async () => {
        await screen.findByTestId('child');
      });

      await expect(container).toMatchFileSnapshot(
        `../../../../tests/snapshots/hoc/with-view-model/view-model-store/${task.name}.html`,
      );
    });

    test('access to child view model through VM in the middle (Parent -> Middle -> Child) (using observable values)', async ({
      task,
      expect,
    }) => {
      const vmStore = new ViewModelStoreBaseMock();

      const Wrapper = ({ children }: { children?: ReactNode }) => {
        return (
          <ViewModelsProvider value={vmStore}>{children}</ViewModelsProvider>
        );
      };

      class ChildVM extends ViewModelBaseMock<EmptyObject, MiddleVM> {
        value = 'value-from-child';
      }
      const Child = withViewModel(ChildVM, 
          ({
            children,
            model,
          }: PropsWithChildren & ViewModelProps<ChildVM>) => {
            return (
              <div data-testid={'child'}>
                <label>{model.value}</label>
                {children}
              </div>
            );
          }, {
        id: 'child'
});

      class ParentVM extends ViewModelBaseMock {
        value = 'value-from-parent';

        get child() {
          return vmStore.get<ChildVM>(Child);
        }

        get childValue() {
          return this.child?.value;
        }
      }
      const Parent = withViewModel(ParentVM, 
          ({
            children,
            model,
          }: PropsWithChildren & ViewModelProps<ParentVM>) => {
            return (
              <div data-testid={'parent'}>
                <label>
                  {model.value}
                  {`and this is child value: "${model.childValue}"`}
                </label>
                {children}
                {model.child?.id}
              </div>
            );
          },);

      class MiddleVM extends ViewModelBaseMock<EmptyObject, ParentVM> {
        value = 'value-from-middle';

        showChild: boolean;

        constructor(params?: Partial<ViewModelParams<EmptyObject, ParentVM>>) {
          super(params);
          this.showChild = false;
          applyObservable(this, [[observable, 'showChild']], viewModelsConfig.observable.viewModels.useDecorators);
        }

        mount() {
          super.mount();
          setTimeout(() => {
            runInAction(() => {
              this.showChild = true;
            });
          }, 400);
        }
      }
      const Middle = withViewModel(MiddleVM, ({ model }: PropsWithChildren & ViewModelProps<MiddleVM>) => {
          return (
            <div data-testid={'middle'}>
              <label>{model.value}</label>
              {model.showChild && <Child />}
            </div>
          );
        },);

      const { container } = await act(async () =>
        render(
          <Parent>
            <Middle />
          </Parent>,
          {
            wrapper: Wrapper,
          },
        ),
      );

      await waitFor(async () => {
        await screen.findByTestId('child');
      });

      await expect(container).toMatchFileSnapshot(
        `../../../../tests/snapshots/hoc/with-view-model/view-model-store/${task.name}.html`,
      );
    });

    test('endless rerenders bug', async () => {
      const vmStore = new ViewModelStoreBaseMock({
        vmConfig: {
          comparePayload: false,
          payloadObservable: 'deep',
        },
      });

      const renderParentCounter = createCounter();
      const renderChildCounter = createCounter();
      class ParentVM extends ViewModelBaseMock {
        get payloadParam1() {
          return {};
        }

        get payloadParam2() {
          return {};
        }

        get payloadParam3() {
          return 10;
        }

        get payloadParam4() {
          return [];
        }
      }
      class ChildVM extends ViewModelBaseMock<{
        payloadParam1: AnyObject;
        payloadParam2: AnyObject;
        payloadParam3: number;
        payloadParam4: any[];
      }> {}

      const Child = withViewModel(ChildVM, ({ model }) => {
        renderChildCounter();
        return (
          <div>
            <label>{JSON.stringify(model.payload.payloadParam1)}</label>
            <label>{JSON.stringify(model.payload.payloadParam2)}</label>
            <label>{model.payload.payloadParam3}</label>
          </div>
        );
      });

      const Parent = withViewModel(ParentVM, ({ model }) => {
        renderParentCounter();
        return (
          <div>
            <Child
              payload={{
                payloadParam1: model.payloadParam1,
                payloadParam2: model.payloadParam2,
                payloadParam3: model.payloadParam3,
                payloadParam4: model.payloadParam4,
              }}
            />
          </div>
        );
      });

      await act(async () =>
        render(<Parent />, {
          wrapper: createVMStoreWrapper(vmStore),
        }),
      );

      expect(renderParentCounter.value).toBe(1);
      expect(renderChildCounter.value).toBe(1);
    });
  });

  describe('ViewModelSimple', () => {
    test('updates every observed view of a shared VM without rerunning wrapper hooks', () => {
      class Label {
        text = '';
        setPayload({ text }: { text: string }) { this.text = text; }
      }
      const store = new ViewModelStoreBase();
      const config = { id: 'label', reactHook: vi.fn(), getPayload: vi.fn(props => props.payload) };
      const Item = withViewModel(Label, ({ model }) => <span>{model.text}</span>, config);
      const initial = { text: 'initial' };
      const tree = (payload: typeof initial) => (
        <ViewModelsProvider value={store}>
          <Item payload={payload} />
          <Item payload={initial} />
        </ViewModelsProvider>
      );
      const view = render(tree(initial));
      config.reactHook.mockClear();
      config.getPayload.mockClear();
      view.rerender(tree({ text: 'updated' }));
      expect(view.getAllByText('updated')).toHaveLength(2);
      expect(config.reactHook).toHaveBeenCalledTimes(2);
      expect(config.getPayload).toHaveBeenCalledTimes(2);
    });

    test('keeps payload updates local to each nested simple view', () => {
      class Label implements ViewModelSimple<{ text: string }> {
        text = '';
        setPayload({ text }: { text: string }) { this.text = text; }
      }
      const renderInner = vi.fn();
      const Inner = withViewModel(Label, ({ model }) => {
        renderInner();
        return <span>{model.text}</span>;
      });
      const innerPayload = { text: 'inner' };
      const Outer = withViewModel(Label, ({ model }) => (
        <><span>{model.text}</span><Inner payload={innerPayload} /></>
      ));

      const view = render(<Outer payload={{ text: 'first' }} />);
      const initialRenders = renderInner.mock.calls.length;
      view.rerender(<Outer payload={{ text: 'second' }} />);
      expect(view.getByText('second')).toBeDefined();
      expect(view.getByText('inner')).toBeDefined();
      expect(renderInner).toHaveBeenCalledTimes(initialRenders);
    });

    test('renders a simple model with its own isMounted field', () => {
      class VM {
        isMounted = false;
      }
      const Component = withViewModel(VM, ({ model }) => <div>{String(model.isMounted)}</div>);
      render(<Component />);
      expect(screen.getByText('false')).toBeDefined();
    });

    test('renders (1 overload)', async () => {
      class VM implements ViewModelSimple {
        id: string = '1234';
      }
      const View = ({ model }: ViewModelProps<VM>) => {
        return <div data-testid={'view'}>{`hello ${model.id}`}</div>;
      };
      const Component = withViewModel(VM, View);

      await act(async () => render(<Component />));
      expect(screen.getByText('hello 1234')).toBeDefined();
    });

    test('renders (1 overload) inline function', async () => {
      class VM implements ViewModelSimple {
        id: string = '1234';
        foo = 'bar';
      }

      const Component = withViewModel(VM, ({ model }) => {
        return (
          <div data-testid={'view'}>{`hello ${model.id} ${model.foo}`}</div>
        );
      });

      await act(async () => render(<Component />));
      expect(screen.getByText('hello 1234 bar')).toBeDefined();
    });

    test('renders (1 overload) outer function declaration', async () => {
      class VM implements ViewModelSimple {
        id: string = '1234';
        foo = 'bar';
      }

      const VMView = ({ model }: ViewModelProps<VM>) => {
        return (
          <div data-testid={'view'}>{`hello ${model.id} ${model.foo}`}</div>
        );
      };

      const Component = withViewModel(VM, VMView);

      await act(async () => render(<Component />));
      expect(screen.getByText('hello 1234 bar')).toBeDefined();
    });


    describe('without id property', () => {
      test('renders (1 overload)', async () => {
        class VM {
          foo = 'bar';
        }
        const View = ({ model }: ViewModelProps<VM>) => {
          return <div data-testid={'view'}>{`hello ${model.foo}`}</div>;
        };
        const Component = withViewModel(VM, View);

        await act(async () => render(<Component />));
        expect(screen.getByText('hello bar')).toBeDefined();
      });

      test('renders (1 overload) inline function', async () => {
        class VM {
          foo = 'bar';
        }

        const Component = withViewModel(VM, ({ model }) => {
          return <div data-testid={'view'}>{`hello ${model.foo}`}</div>;
        });

        await act(async () => render(<Component />));
        expect(screen.getByText('hello bar')).toBeDefined();
      });

      test('renders (1 overload) outer function declaration', async () => {
        class VM {
          foo = 'bar';
        }

        const VMView = ({ model }: ViewModelProps<VM>) => {
          return <div data-testid={'view'}>{`hello ${model.foo}`}</div>;
        };

        const Component = withViewModel(VM, VMView);

        await act(async () => render(<Component />));
        expect(screen.getByText('hello bar')).toBeDefined();
      });

    });
  });

  describe('typings', () => {
    it('simple no props declaration (model prop infer type)', async () => {
      class ParentMemeVM extends ViewModelBase {
        kek = 1;
      }
      class MemeVM extends ViewModelBase<EmptyObject, ParentMemeVM> {
        pek = this.parentViewModel?.kek;

        getFoo() {
          return '1';
        }
      }

      const Meme = withViewModel(MemeVM, ({ model }) => {
        expectTypeOf(model).toEqualTypeOf<MemeVM>();
        return <div>{`hello ${model.pek} ${model.getFoo()}`}</div>;
      });

      const TestApp = () => {
        return <Meme />;
      };

      const screen = await act(async () => render(<TestApp />));
      expect(screen.getByText('hello undefined 1')).toBeDefined();
    });

    it('forwarding refs', async () => {
      type JediType = 'defender' | 'guard' | 'consul';

      class JediVM<TJediType extends JediType> extends ViewModelBase<{
        jedi: TJediType;
      }> {
        get jediType() {
          return this.payload.jedi;
        }
      }

      const Jedi = withViewModel(JediVM<JediType>, ({ model, ref }) => {
          expectTypeOf(model.jediType).toEqualTypeOf<JediType>();
          expectTypeOf(ref).toEqualTypeOf<
            React.ForwardedRef<any> | undefined
          >();

          expect(ref).toBeUndefined();

          return <div>{model.jediType}</div>;
        });

      const data = {
        payload: {
          jedi: 'defender',
        },
        ref: undefined,
      } as const satisfies ComponentProps<typeof Jedi>;

      await act(async () => render(<Jedi {...data} />));
    });
    it('Using second generic type in ViewModelProps to define ref', async () => {
      class YourVM extends ViewModelBase {}

      interface ComponentProps extends ViewModelProps<YourVM, HTMLDivElement> {}

      const Component = withViewModel(
        YourVM,
        ({ ref }: ComponentProps) => {
          expectTypeOf(ref).toEqualTypeOf<
            React.ForwardedRef<HTMLDivElement> | undefined
          >();
          return <div ref={ref}>hello</div>;
        },
        { forwardRef: true },
      );

      const TestApp = () => {
        const ref = useRef<HTMLDivElement>(null);
        return <Component ref={ref} />;
      };

      await act(async () => render(<TestApp />));
    });
    it('ref already defined in ComponentProps', async () => {
      class YourVM extends ViewModelBase {}

      interface ComponentProps extends ViewModelProps<YourVM> {
        ref?: React.LegacyRef<number>;
      }

      const Component = withViewModel<YourVM, ComponentProps>(
        YourVM,
        ({ ref }) => {
          expectTypeOf(ref).toEqualTypeOf<
            React.ForwardedRef<number> | undefined
          >();
          return <div>hello</div>;
        },
        {
          forwardRef: true,
        },
      );

      const TestApp = () => {
        const ref = useRef(1);
        return <Component ref={ref} />;
      };

      const screen = await act(async () => render(<TestApp />));
      expect(screen.getByText('hello')).toBeDefined();
    });

    it('get access to another vm using withViewModel fn ref', async () => {
      class VM1 extends ViewModelBase {
        vm1 = 1;

        protected willMount(): void {
          const vmFromComponentRef: VM2 | null = this.viewModels.get(VMC2);
          expectTypeOf(vmFromComponentRef).toEqualTypeOf<VM2 | null>();
          expectTypeOf(this.viewModels.get(VM2)).toEqualTypeOf<VM2 | null>();
        }
      }
      class VM2 extends ViewModelBase<{ foo: number }> {
        vm2 = 2;

        protected willMount(): void {
          const vmFromComponentRef: VM1 | null = this.viewModels.get(VMC1);
          expectTypeOf(vmFromComponentRef).toEqualTypeOf<VM1 | null>();
          expectTypeOf(this.viewModels.get(VM1)).toEqualTypeOf<VM1 | null>();
        }
      }

      const VMC2 = withViewModel(VM2, () => <span>vmc2</span>);
      const VMC1 = withViewModel(VM1, () => <VMC2 payload={{ foo: 1 }} />);

      type SomeReactType<T> = import('react').FunctionComponent<T>;

      VMC1 satisfies SomeReactType<AnyObject>;

      VMC2 satisfies SomeReactType<{ payload: { foo: number } }>;

      const TestApp = () => {
        return (
          <ViewModelsProvider value={new ViewModelStoreBase()}>
            <VMC1 />
          </ViewModelsProvider>
        );
      };

      const screen = await act(async () => render(<TestApp />));
      expect(screen.getByText('vmc2')).toBeDefined();
    });

    describe('ViewModelProps', () => {
      it('default TForwardedRef (unknown) exposes only model', () => {
        class YourVM extends ViewModelBase {}

        type Props = ViewModelProps<YourVM>;

        expectTypeOf<Props>().toEqualTypeOf<{ model: YourVM }>();
        expectTypeOf<Props>().not.toHaveProperty('ref');
      });

      it('TForwardedRef any adds optional ref', () => {
        class YourVM extends ViewModelBase {}

        type Props = ViewModelProps<YourVM, any>;

        expectTypeOf<Props['model']>().toEqualTypeOf<YourVM>();
        expectTypeOf<Props['ref']>().toEqualTypeOf<
          React.ForwardedRef<any> | undefined
        >();
      });

      it('concrete TForwardedRef adds typed optional ref', () => {
        class YourVM extends ViewModelBase {}

        type Props = ViewModelProps<YourVM, HTMLDivElement>;

        expectTypeOf<Props['model']>().toEqualTypeOf<YourVM>();
        expectTypeOf<Props['ref']>().toEqualTypeOf<
          React.ForwardedRef<HTMLDivElement> | undefined
        >();
      });
    });
  });

  it('complex test with predefined values and inheritence', async () => {
    const value = 1000;

    class DataStore {
      requestingId: Maybe<number> = null;

      loadedId: Maybe<number> = null;

      get id() {
        // Временный костыль
        if (this.loadedId != null) {
          return this.loadedId;
        }

        return this.requestingId;
      }

      constructor(params: { getValue?: () => Maybe<number> }) {
        makeObservable(this, { requestingId: observableRef, loadedId: observableRef, id: computed });

        if (params.getValue) {
          reaction(
            () => callFunction(params.getValue),
            action((id) => {
              this.requestingId = id;
            }),
            {
              fireImmediately: true,
            },
          );
        }
      }
    }

    const missingCallSpy = vi.fn();
    const okCallSpy = vi.fn();

    class PageVM extends ViewModelBase {
      data = new DataStore({
        getValue: () => value,
      });

      mount(): void {
        if (this.data.id == null) {
          missingCallSpy();
          return;
        }

        okCallSpy();
        super.mount();
      }
    }

    const Component = withViewModel(PageVM, () => null);

    const store = new ViewModelStoreBase();

    const TestApp = () => {
      return (
        <ViewModelsProvider value={store}>
          <Component />
        </ViewModelsProvider>
      );
    };

    await act(async () => render(<TestApp />));

    expect(missingCallSpy).toHaveBeenCalledTimes(0);
    expect(okCallSpy).toHaveBeenCalledTimes(1);
  });
});
