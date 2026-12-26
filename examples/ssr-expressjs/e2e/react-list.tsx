import { ViewModelStoreBase } from 'mobx-view-model';
import {
  useViewModel, ViewModelsProvider, withPropsViewModel, withViewModel,
} from 'mobx-view-model-react';
import { version } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

type Scenario = 'mount' | 'all' | 'lookup' | 'one' | 'memo';

function measure(scenario: Scenario) {
  const mountOnly = scenario === 'mount';
  const one = scenario === 'one' || scenario === 'memo';
  const count = mountOnly ? 1000 : one ? 100 : 500;
  const updates = mountOnly ? 0 : one ? 10 : 3;
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const store = new ViewModelStoreBase();
  let sets = 0;
  let views = 0;

  class RowVM {
    value = 0;
    setPayload({ value }: { value: number }) {
      sets++;
      this.value = value;
    }
  }
  class BareVM {}

  function renderValue(value: number) {
    views++;
    return <span>{value}</span>;
  }
  const Bare = withPropsViewModel<BareVM, { value: number }>(
    BareVM, ({ value }) => renderValue(value),
  );
  const Flat = withPropsViewModel(RowVM, ({ model }) => renderValue(model.value), {
    memo: scenario === 'memo',
  });
  const Row = withViewModel(RowVM, scenario === 'lookup'
    ? function LookupRow({ model }) {
        if (!(useViewModel(RowVM) instanceof RowVM)) throw new Error('Missing row');
        return renderValue(model.value);
      }
    : ({ model }) => renderValue(model.value));

  const ids = Array.from({ length: count }, (_, i) => i);
  const draw = (tick: number) => flushSync(() => {
    const children = ids.map(i => {
      if (mountOnly) return <Bare key={i} value={i} />;
      if (one) return <Flat key={i} value={i === 0 ? tick : i} />;
      return <Row key={i} payload={{ value: i + tick }} />;
    });
    root.render(<ViewModelsProvider value={store}>{children}</ViewModelsProvider>);
  });
  try {
    const start = performance.now();
    draw(0);
    const mountMs = performance.now() - start;
    sets = views = 0;
    const beforeUpdates = performance.now();
    for (let tick = 1; tick <= updates; tick++) draw(tick);
    const elapsed = performance.now() - beforeUpdates;
    if (container.childElementCount !== count ||
        container.firstElementChild?.textContent !== String(updates) ||
        container.lastElementChild?.textContent !== String(count - 1 + (one ? 0 : updates))) {
      throw new Error('Unexpected list contents');
    }
    return updates
      ? { mountMs, updateMs: elapsed / updates, sets: sets / updates, views: views / updates }
      : { mountMs };
  } finally {
    root.unmount();
    container.remove();
    if (store.getIds(mountOnly ? BareVM : RowVM).length) throw new Error('Leaked rows');
  }
}

Object.assign(window, { measure, reactVersion: version });
