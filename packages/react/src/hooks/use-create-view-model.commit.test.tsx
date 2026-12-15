import { act, cleanup, render, screen } from '@testing-library/react';
import { autorun } from 'mobx';
import { ViewModelBase, ViewModelStoreBase, type ViewModelSimple } from 'mobx-view-model';
import { StrictMode, Suspense, useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { ViewModelsProvider } from '../components/index.js';
import { useCreateViewModel } from './use-create-view-model.js';

type Payload = { value: string };

const createFixture = () => {
  class PlainVM implements ViewModelSimple<Payload> {
    id = 'shared';
    value = 'existing';
    setPayload = vi.fn((payload: Payload) => {
      this.value = payload.value;
    });
    mount = vi.fn(() => { mountedValues.push(this.value); });
    unmount = vi.fn();
  }
  const mountedValues: string[] = [];
  const store = new ViewModelStoreBase();
  const vm = store.define({ VM: PlainVM, id: 'shared', payload: { value: 'existing' } });
  const Consumer = ({ payload, initialPayload }: { payload: Payload; initialPayload?: Payload }) => {
    const [ready, setReady] = useState(!initialPayload);
    const current = ready ? payload : initialPayload!;
    const model = useCreateViewModel(PlainVM, current, {
      VM: PlainVM, id: 'shared', payload: current,
    });
    if (!ready) setReady(true);
    return <span data-testid="value">{model.value}</span>;
  };
  const Page = (props: { payload: Payload; initialPayload?: Payload }) => (
    <ViewModelsProvider value={store}><Consumer {...props} /></ViewModelsProvider>
  );
  return { store, vm, mountedValues, Page, PlainVM };
};

afterEach(cleanup);

test('a simple VM keeps its own ID but is looked up and released by its store key', () => {
  const store = new ViewModelStoreBase();
  const disposed = vi.fn();
  class Plain {
    id = 'domain-id';
    unmount = disposed;
  }
  const Page = () => {
    const model = useCreateViewModel(Plain, {}, { VM: Plain, id: 'page', payload: {} });
    return <span>{model.id}</span>;
  };
  const view = render(<ViewModelsProvider value={store}><Page /></ViewModelsProvider>);
  expect(view.container.textContent).toBe('domain-id');
  expect(store.get(Plain)).toBe(store.get('page'));
  expect(store.getIds(Plain)).toEqual(['page']);
  view.unmount();
  expect(store.get('page')).toBeNull();
  expect(store.getIds(Plain)).toEqual([]);
  expect(disposed).toHaveBeenCalledTimes(1);
});

test('store observers see one update for registration and synchronous mount', () => {
  const store = new ViewModelStoreBase();
  const states: string[] = [];
  class PageVM extends ViewModelBase {}
  const Page = () => {
    useCreateViewModel(PageVM, {}, { id: 'page' });
    return null;
  };
  const dispose = autorun(() => {
    const vm = store.get(PageVM);
    if (vm) states.push(vm.vm.state);
  });
  try {
    render(<ViewModelsProvider value={store}><Page /></ViewModelsProvider>);
    expect(states).toEqual(['mounted']);
  } finally {
    dispose();
  }
});

test('a throwing mount releases the store entry and aborts its signal', () => {
  const store = new ViewModelStoreBase();
  const aborted = vi.fn();
  class PageVM extends ViewModelBase {
    protected willMount() {
      this.unmountSignal.addEventListener('abort', aborted);
      throw new Error('mount failed');
    }
  }
  const Page = () => {
    useCreateViewModel(PageVM, {}, { id: 'page' });
    return null;
  };
  expect(() => render(<ViewModelsProvider value={store}><Page /></ViewModelsProvider>))
    .toThrow('mount failed');
  expect(store.get('page')).toBeNull();
  expect(aborted).toHaveBeenCalledTimes(1);
});

test.each(['store', 'factory'])('a suspended sibling cannot change a shared %s VM before mount', source => {
  const store = new ViewModelStoreBase();
  const mounted = vi.fn();
  const init = vi.fn();
  class Plain {
    value = '';
    init = init;
    setPayload(payload: Payload) { this.value = payload.value; }
    mount() { mounted(this.value); }
  }
  const singleton = new Plain();
  const factory = source === 'factory' ? () => singleton : undefined;
  const pending = new Promise<void>(() => {});
  const Consumer = ({ value }: Payload) => {
    const model = useCreateViewModel(Plain, { value }, { VM: Plain, id: 'same', payload: { value }, factory });
    if (value === 'pending') throw pending;
    return <span>{model.value}</span>;
  };
  const tree = (
    <>
      <Consumer value="committed" />
      <Suspense fallback={null}><Consumer value="pending" /></Suspense>
    </>
  );
  render(factory ? tree : <ViewModelsProvider value={store}>{tree}</ViewModelsProvider>);
  expect(mounted.mock.calls).toEqual([['committed']]);
  expect(init).toHaveBeenCalledTimes(1);
  expect((factory ? singleton : store.get<Plain>('same'))?.value).toBe('committed');
});

test('a shared simple VM starts work once and stops when the last owner leaves', () => {
  const { vm, Page } = createFixture();
  const props = { payload: { value: 'same' } };
  const view = render(<><Page {...props} /><Page {...props} /></>);
  expect(vm.mount).toHaveBeenCalledTimes(1);
  view.rerender(<><Page {...props} /></>);
  expect(vm.unmount).not.toHaveBeenCalled();
  view.unmount();
  expect(vm.unmount).toHaveBeenCalledTimes(1);
});

test('a newly committed owner of a stored ViewModelBase mounts with its explicit payload', () => {
  const mounted = vi.fn();
  class PageVM extends ViewModelBase<Payload> {
    protected willMount() { mounted(this.payload.value); }
  }
  const store = new ViewModelStoreBase();
  const existing = store.define({ VM: PageVM, id: 'page', payload: { value: 'old' } });
  const Page = () => {
    useCreateViewModel(PageVM, { value: 'current' }, { id: 'page' });
    return null;
  };
  render(<ViewModelsProvider value={store}><Page /></ViewModelsProvider>);
  expect(store.get('page')).toBe(existing);
  expect(mounted.mock.calls).toEqual([['current']]);
});

test('reconnects a simple VM after StrictMode effect cleanup', async () => {
  const { store, vm, Page, PlainVM } = createFixture();
  const view = await act(async () => render(
    <StrictMode><Page payload={{ value: 'current' }} /></StrictMode>,
  ));
  expect(vm.mount).toHaveBeenCalledTimes(2);
  expect(store.get('shared')).toBe(vm);
  expect(store.get(PlainVM)).toBe(vm);
  await act(async () => view.unmount());
  expect(store.get('shared')).toBeNull();
});

test('binds the committed payload before mounting a reused simple VM', async () => {
  const { mountedValues, Page } = createFixture();
  await act(async () => render(<Page payload={{ value: 'current' }} />));
  expect(mountedValues).toEqual(['current']);
});

test('does not skip stable-reference payload updates after a forced render', async () => {
  const { vm, Page } = createFixture();
  const first = { value: 'first' };
  const second = { value: 'second' };
  const third = { value: 'third' };
  const view = await act(async () => render(<Page payload={first} />));
  await act(async () => view.rerender(<Page payload={second} />));
  expect(screen.getByTestId('value').textContent).toBe('second');
  await act(async () => view.rerender(<Page payload={third} />));
  expect(screen.getByTestId('value').textContent).toBe('third');
  expect(vm.setPayload.mock.calls.map(([payload]) => payload)).toEqual([first, second, third]);
});

test('records a payload changed by a render-phase update before deferred binding', async () => {
  const { vm, Page } = createFixture();
  const first = { value: 'first' };
  const second = { value: 'second' };
  const view = await act(async () => render(<Page initialPayload={first} payload={second} />));
  expect(screen.getByTestId('value').textContent).toBe('second');
  await act(async () => view.rerender(<Page initialPayload={first} payload={first} />));
  expect(screen.getByTestId('value').textContent).toBe('first');
  expect(vm.setPayload.mock.calls.map(([payload]) => payload)).toEqual([second, first]);
});
