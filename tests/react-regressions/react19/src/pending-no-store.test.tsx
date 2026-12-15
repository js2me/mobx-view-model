import { act, render } from '@testing-library/react';
import { ViewModelBase, type ViewModelParams } from 'mobx-view-model';
import { useCreateViewModel } from 'mobx-view-model-react';
import { Activity, Suspense } from 'react';
import { expect, test, vi } from 'vitest';

test('the timer fallback distinguishes discarded renders from hidden Activity owners', async () => {
  vi.stubGlobal('FinalizationRegistry', undefined);
  vi.resetModules();
  vi.useFakeTimers();
  try {
    const { useCreateViewModel: useModel } = await import('mobx-view-model-react');
    const mount = vi.fn();
    const unmount = vi.fn();
    class Model {
      mount = mount;
      unmount = unmount;
    }
    function Child() {
      useModel(Model);
      return null;
    }
    const hidden = <Activity mode="hidden"><Child /></Activity>;
    const view = await act(async () => render(hidden));
    vi.runAllTimers();
    expect(mount).not.toHaveBeenCalled();
    expect(unmount).not.toHaveBeenCalled();
    view.rerender(<Activity mode="visible"><Child /></Activity>);
    expect(mount).toHaveBeenCalledTimes(1);
    view.unmount();
    vi.runAllTimers();
    expect(unmount).toHaveBeenCalledTimes(1);

    const neverShown = await act(async () => render(hidden));
    neverShown.unmount();
    vi.runAllTimers();
    expect(unmount).toHaveBeenCalledTimes(2);

    const pending = new Promise<void>(() => {});
    const abandoned = new Set<Model>();
    function Suspended(): never {
      abandoned.add(useModel(Model));
      throw pending;
    }
    const discarded = render(<Suspense fallback="pending"><Suspended /></Suspense>);
    discarded.unmount();
    expect(abandoned.size).toBeGreaterThan(0);
    vi.runAllTimers();
    expect(unmount).toHaveBeenCalledTimes(2 + abandoned.size);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  }
});

test('an unrelated commit preserves a hidden VM and its constructor subscription', async () => {
  const source = new EventTarget();
  const onChange = vi.fn();
  const onMount = vi.fn();
  const onCreate = vi.fn();

  class Model extends ViewModelBase {
    constructor(params: ViewModelParams) {
      super(params);
      onCreate(this);
      source.addEventListener('change', onChange, { signal: this.unmountSignal });
    }

    protected didMount() { onMount(this); }
  }
  function Hidden() {
    useCreateViewModel(Model);
    return null;
  }
  class SiblingModel {}
  function Sibling() {
    useCreateViewModel(SiblingModel);
    return null;
  }

  const tree = (visible: boolean) => <Activity mode={visible ? 'visible' : 'hidden'}><Hidden /></Activity>;
  const view = await act(async () => render(tree(false)));
  expect(onCreate).toHaveBeenCalledTimes(1);
  expect(onMount).not.toHaveBeenCalled();

  const sibling = render(<Sibling />);
  try {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    view.rerender(tree(true));
    expect(onMount).toHaveBeenCalledWith(onCreate.mock.calls[0][0]);
    source.dispatchEvent(new Event('change'));
    expect(onChange).toHaveBeenCalledTimes(1);
  } finally {
    sibling.unmount();
    view.unmount();
  }
  source.dispatchEvent(new Event('change'));
  expect(onChange).toHaveBeenCalledTimes(1);
});
