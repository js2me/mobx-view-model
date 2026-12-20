// @vitest-environment jsdom
import { createRequire } from 'node:module';
import { act, cleanup } from '@testing-library/react';
import { autorun, observable, runInAction } from 'mobx';
import { describe, expect, it } from 'vitest';
import { readPropertyValue } from '@/model/editing/mobx-edit-adapter';
import { inspect } from './inspect';
import { createIsolatedHost, loadMobx } from './mobx-test-host';

// Simulate two independent bundles of the same MobX build, including distinct
// administration symbols, while retaining MobX's default shared global state.
const require = createRequire(import.meta.url);
const appMobx = loadMobx('mobx');

describe('application and devtools MobX bundles', () => {
  it('refreshes dependent rows with MobX 6.12 and its older dependency layout', async () => {
    const legacy = require('mobx-v6-12') as typeof import('mobx-v6-12');
    // Share globals by default. MobX 7 requires incompatible versions to isolate.
    if (legacy._getGlobalState() !== appMobx._getGlobalState())
      legacy.configure({ isolateGlobalState: true, enforceActions: 'never' });
    const model = legacy.observable({
      count: 2,
      get enabled() {
        return this.count > 0;
      },
      get label() {
        return this.enabled ? 'on' : 'off';
      },
    });
    const ui = inspect(model, ['count'], () => null, {
      additionalPaths: [['enabled'], ['label']],
    });
    const enabled = ui.rowFor(['enabled']);
    const label = ui.rowFor(['label']);
    expect(label.getByText('"on"')).toBeInTheDocument();
    await ui.edit('0');
    expect(enabled.getByText('false')).toBeInTheDocument();
    expect(label.getByText('"off"')).toBeInTheDocument();
    await ui.user.click(enabled.getByTitle('Toggle'));
    expect(model.label).toBe('on');
    expect(label.getByText('"on"')).toBeInTheDocument();
    act(() =>
      legacy.runInAction(() => {
        model.count = 3;
      }),
    );
    expect(ui.row.getByText('3')).toBeInTheDocument();
    expect(ui.notifications).toEqual([]);
  });

  it('keeps computed consumers reactive after overriding a foreign computed', async () => {
    const model = appMobx.observable({
      source: 2,
      get value() {
        return this.source * 2;
      },
    });
    const consumer = appMobx.observable({
      get result() {
        return model.value * 10;
      },
    });
    const ui = inspect(model, ['value'], () => consumer.result);
    await ui.edit('7');
    ui.expectApp(70);
    await ui.edit('8');
    ui.expectApp(80);
    act(() =>
      appMobx.runInAction(() => {
        model.source = 3;
      }),
    );
    ui.expectApp(80);
    expect(ui.notifications).toEqual([]);
  });

  it('does not detach a foreign observable array exposed by a computed', async () => {
    const values = appMobx.observable.array([2, 3]);
    const model = appMobx.observable({
      get values() {
        return values;
      },
    });
    const ui = inspect(model, ['values', '0'], () => [...values]);
    await ui.edit('7');
    expect(model.values).toBe(values);
    ui.expectApp([7, 3]);
  });

  it('releases the source of a shared foreign computed after closing the row', () => {
    const model = appMobx.observable({
      count: 2,
      get doubled() {
        return 2 * this.count;
      },
    });
    const ui = inspect(model, ['doubled'], () => null);
    expect(ui.row.getByText('4')).toBeInTheDocument();
    cleanup();
    expect(appMobx.getObserverTree(model, 'doubled').observers).toBeUndefined();
    expect(appMobx.getObserverTree(model, 'count').observers).toBeUndefined();
  });
});

it.each(['key', undefined, {}])(
  'notifies foreign shallow Map values for key %s',
  async (key) => {
    const entries = appMobx.observable.map([[key, { value: 1 }]], {
      deep: false,
    });
    const model = appMobx.observable({
      entries,
      get total() {
        return this.entries.get(key)!.value * 10;
      },
    });
    const ui = inspect(model, ['entries', '0', 'value'], () => model.total);
    await ui.edit('7');
    ui.expectApp(70);
  },
);

it('updates repeated computed overrides when the host MobX runtime is isolated', async () => {
  const host = createIsolatedHost();
  const model = host.observable({
    source: 1,
    get value() {
      return this.source * 2;
    },
  });
  const result = host.observable({
    get value() {
      return model.value * 10;
    },
  });
  const output = observable.box(0);
  const stop = host.autorun(() => {
    runInAction(() => {
      output.set(result.value);
    });
  });
  try {
    const ui = inspect(model, ['value'], () => output.get());
    await ui.edit('7');
    ui.expectApp(70);
    await ui.edit('8');
    ui.expectApp(80);
  } finally {
    stop();
  }
});

describe.each(['mobx', 'mobx-v7'])('isolated %s host', (name) => {
  it('respects the host computed comparer when notifying the inspector', async () => {
    const host = createIsolatedHost(name);
    const model = host.observable(
      {
        count: 1,
        get status() {
          return { enabled: this.count > 0 };
        },
      },
      {
        status: host.computed<{ enabled: boolean }>({
          equals: (prev, next) => prev.enabled === next.enabled,
        }),
      },
    );
    const seen: unknown[] = [];
    const stop = autorun(() => {
      seen.push(readPropertyValue(model, 'status', true));
    });
    try {
      model.count = 2;
      await Promise.resolve();
      expect(seen).toEqual([{ enabled: true }]);
      model.count = 0;
      await Promise.resolve();
      expect(seen).toEqual([{ enabled: true }, { enabled: false }]);
    } finally {
      stop();
    }
  });

  it('edits the live object created by a computed and releases it on unmount', async () => {
    const host = createIsolatedHost(name);
    const model = host.observable({
      source: 2,
      get details() {
        return host.observable({ count: this.source });
      },
    });
    const ui = inspect(model, ['details', 'count'], () => null);
    const live = model.details;
    expect(ui.item.parentListItem.data).toBe(live);
    await ui.edit('7');
    expect(live.count).toBe(7);
    expect(ui.row.getByText('7')).toBeInTheDocument();
    act(() => {
      live.count = 9;
    });
    expect(ui.row.getByText('9')).toBeInTheDocument();
    await act(async () => {
      model.source = 3;
    });
    expect(ui.row.getByText('3')).toBeInTheDocument();
    expect(model.details).not.toBe(live);
    await ui.edit('8');
    expect(model.details.count).toBe(8);
    cleanup();
    expect(host.getObserverTree(model, 'details').observers).toBeUndefined();
    expect(host.getObserverTree(model, 'source').observers).toBeUndefined();
  });

  it('keeps app reactions and inspector rows in sync across repeated toggles', async () => {
    const host = createIsolatedHost(name);
    const model = host.observable({
      count: 1,
      get enabled() {
        return this.count > 0;
      },
    });
    const consumer = host.observable({
      get label() {
        return model.enabled ? 'yes' : 'no';
      },
    });
    const seen: string[] = [];
    const stop = host.autorun(() => {
      seen.push(consumer.label);
    });
    try {
      const ui = inspect(
        { model, consumer },
        ['model', 'enabled'],
        () => null,
        {
          additionalPaths: [['consumer', 'label']],
        },
      );
      for (const value of ['no', 'yes', 'no']) {
        await ui.user.click(ui.row.getByTitle('Toggle'));
        expect(seen.at(-1)).toBe(value);
        expect(
          ui.rowFor(['consumer', 'label']).getByText(`"${value}"`),
        ).toBeInTheDocument();
      }
      expect(seen).toEqual(['yes', 'no', 'yes', 'no']);
    } finally {
      stop();
    }
  });
});

describe.each(['mobx', 'mobx-v7'])('plain getters in isolated %s', (name) => {
  it.each(['state', 'hidden', Symbol('state')])(
    'reconnects existing autoruns with source %s',
    async (key) => {
      const host = createIsolatedHost(name);
      class Model {
        get active() {
          return (Reflect.get(this, key) as typeof state).active;
        }
      }
      const state = host.observable({ active: false });
      const model = Object.defineProperty(new Model(), key, {
        value: state,
        enumerable: key !== 'hidden',
      });
      const values: boolean[] = [];
      const stop = host.autorun(() => {
        values.push(model.active);
      });
      try {
        const ui = inspect(model, ['active'], () => null);
        for (const value of [true, false, true]) {
          await ui.user.click(ui.row.getByTitle('Toggle'));
          expect(ui.notifications).toEqual([]);
          expect(model.active).toBe(value);
          expect(ui.row.getByText(String(value))).toBeInTheDocument();
        }
        expect(values).toEqual([false, true, false, true]);
        expect(state.active).toBe(false);
      } finally {
        stop();
      }
    },
  );
});

it('rebinds a shared foreign autorun once and releases subscriptions', async () => {
  const state = appMobx.observable({ enabled: false });
  const model = {
    get enabled() {
      return state.enabled;
    },
  };
  const values: boolean[] = [];
  const stop = appMobx.autorun(() => {
    values.push(model.enabled);
  });
  try {
    const ui = inspect(model, ['enabled'], () => model.enabled);
    for (const flag of [true, false, true]) {
      await ui.user.click(ui.row.getByTitle('Toggle'));
      ui.expectApp(flag);
      expect(
        appMobx.getObserverTree(state, 'enabled').observers,
      ).toBeUndefined();
    }
    expect(values).toEqual([false, true, false, true]);
    cleanup();
  } finally {
    stop();
  }
  expect(appMobx.getObserverTree(state, 'enabled').observers).toBeUndefined();
});

it('never constructs an application-specific reaction subclass', async () => {
  const host = createIsolatedHost();
  const state = host.observable({ enabled: false });
  class Model {
    state = state;
    get enabled() {
      return this.state.enabled;
    }
  }
  const model = new Model();
  let constructions = 0;
  let value = false;
  class AppReaction extends host.Reaction {
    constructor() {
      super('application', () => this.read());
      constructions++;
    }
    read() {
      this.track(() => {
        value = model.enabled;
      });
    }
  }
  const reaction = new AppReaction();
  reaction.read();
  try {
    const ui = inspect(model, ['enabled'], () => null);
    await ui.user.click(ui.row.getByTitle('Toggle'));
    expect(value).toBe(true);
    expect(constructions).toBe(1);
  } finally {
    reaction.dispose();
  }
});

it.each(['mobx', 'mobx-v7'])(
  'retains the isolated %s runtime after detaching the last source observer',
  async (name) => {
    const host = createIsolatedHost(name);
    class Model {
      state = host.observable({ busy: false });
      get busy() {
        return this.state.busy;
      }
      get pending() {
        return this.busy;
      }
      get ready() {
        return !this.pending;
      }
    }
    const model = new Model();
    const values: boolean[] = [];
    const stop = host.autorun(() => {
      values.push(model.pending);
    });
    try {
      const ui = inspect(model, ['busy'], () => null, {
        additionalPaths: [['pending'], ['ready']],
      });
      await ui.user.click(ui.row.getByTitle('Toggle'));
      expect(
        host.getObserverTree(model.state, 'busy').observers,
      ).toBeUndefined();
      expect(ui.rowFor(['pending']).getByText('true')).toBeInTheDocument();
      for (const value of [false, true, false]) {
        await ui.user.click(ui.rowFor(['pending']).getByTitle('Toggle'));
        expect(ui.notifications).toEqual([]);
        expect(model.pending).toBe(value);
        expect(model.busy).toBe(true);
        expect(
          ui.rowFor(['ready']).getByText(String(!value)),
        ).toBeInTheDocument();
      }
      expect(values).toEqual([false, true, false, true, false]);
    } finally {
      stop();
    }
  },
);

it('reports pre-minified MobX internals as read-only', async () => {
  const host = loadMobx('mobx', 'production.min');
  host.configure({ isolateGlobalState: true });
  const model = {
    state: host.observable({ busy: false }),
    get busy() {
      return this.state.busy;
    },
  };
  const original = Object.getOwnPropertyDescriptor(model, 'busy');
  const ui = inspect(model, ['busy'], () => null);
  await ui.user.click(ui.row.getByTitle('Toggle'));
  expect(ui.notifications[0].title).toContain(
    'Read-only getter (unsupported MobX runtime)',
  );
  expect(Object.getOwnPropertyDescriptor(model, 'busy')).toEqual(original);
});

it.each(['mobx', 'mobx-v7'])(
  'toggles a live getter after an external isolated %s change despite an opaque sibling',
  async (name) => {
    const host = createIsolatedHost(name);
    class Model {
      opaque = new Proxy(
        {},
        {
          ownKeys() {
            throw new Error('unavailable');
          },
        },
      );
      state = host.observable({ busy: false });
      get pending() {
        return this.state.busy;
      }
    }
    const vm = new Model();
    const seen: boolean[] = [];
    const stop = host.autorun(() => {
      seen.push(vm.pending);
    });
    try {
      const ui = inspect(vm, ['pending'], () => null);
      act(() =>
        host.runInAction(() => {
          vm.state.busy = true;
        }),
      );
      expect(ui.row.getByText('true')).toBeInTheDocument();
      await ui.user.click(ui.row.getByTitle('Toggle'));
      expect(ui.notifications).toEqual([]);
      expect(vm.state.busy).toBe(true);
      expect(vm.pending).toBe(false);
      expect(seen).toEqual([false, true, false]);
    } finally {
      stop();
    }
  },
);

it('inverts the live getter even if the visible boolean is stale', async () => {
  const host = createIsolatedHost();
  const model = {
    state: host.observable({ busy: false }),
    forced: false,
    get active() {
      return this.state.busy || this.forced;
    },
  };
  const seen: boolean[] = [];
  const stop = host.autorun(() => {
    seen.push(model.active);
  });
  try {
    const ui = inspect(model, ['active'], () => null);
    model.forced = true;
    expect(model.active).toBe(true);
    expect(ui.row.getByText('false')).toBeInTheDocument();
    await ui.user.click(ui.row.getByTitle('Toggle'));
    expect(ui.notifications).toEqual([]);
    expect(model.active).toBe(false);
    expect(model.forced).toBe(true);
    expect(seen).toEqual([false, false]);
  } finally {
    stop();
  }
});
