// @vitest-environment jsdom
import { act } from '@testing-library/react';
import {
  autorun,
  computed,
  makeObservable,
  observable,
  observe,
  runInAction,
} from 'mobx';
import { describe, expect, it, vi } from 'vitest';
import {
  propertyWriteMode,
  setPropertyValue,
} from '@/model/editing/set-property-value';
import { inspect } from './inspect';

class Base {
  state = observable({ busy: false });
  get busy() {
    return this.state.busy;
  }
}
class Model extends Base {
  get pending() {
    return this.busy;
  }
  get ready() {
    return !this.pending;
  }
  get status() {
    return this.ready ? 'ready' : 'busy';
  }
  constructor() {
    super();
    makeObservable(this, { status: computed });
  }
}

describe('plain VM accessors', () => {
  it.each(['busy', 'pending', 'ready'] as const)(
    'pins %s only and rebinds consumers',
    async (key) => {
      const model = new Model();
      const other = new Model();
      const values: boolean[] = [];
      const statuses: string[] = [];
      const stop = autorun(() => {
        values.push(model.ready);
      });
      const stopStatus = autorun(() => {
        statuses.push(model.status);
      });
      const changed = vi.fn();
      const stopSource = observe(model.state, 'busy', changed);
      try {
        const ui = inspect(model, [key], () => model.status);
        expect(ui.row.queryByText('(overridden)')).toBeNull();
        for (const flag of [true, false, true]) {
          await ui.user.click(ui.row.getByTitle('Toggle'));
          expect(ui.row.getByText('(overridden)')).toBeInTheDocument();
          expect(ui.notifications).toEqual([]);
          expect(model.state.busy).toBe(false);
          expect(model.busy).toBe(key === 'busy' && flag);
          expect(model.pending).toBe(key !== 'ready' && flag);
          expect(model.ready).toBe(!flag);
          expect(other.ready).toBe(true);
          ui.expectApp(flag ? 'busy' : 'ready');
        }
        expect(changed).not.toHaveBeenCalled();
        expect(values).toEqual([true, false, true, false]);
        expect(statuses).toEqual(['ready', 'busy', 'ready', 'busy']);
        expect(Object.getOwnPropertyDescriptor(model, key)).toMatchObject({
          enumerable: false,
          set: undefined,
        });
        act(() =>
          runInAction(() => {
            model.state.busy = true;
            model.state.busy = false;
          }),
        );
        expect(values).toHaveLength(4);
      } finally {
        stop();
        stopStatus();
        stopSource();
      }
    },
  );

  it('keeps source edits reactive through both getters and a computed', async () => {
    const model = new Model();
    const ui = inspect(
      model,
      ['state', 'busy'],
      () => [model.pending, model.ready, model.status],
      { additionalPaths: [['pending'], ['ready'], ['status']] },
    );
    for (const flag of [true, false]) {
      await ui.user.click(ui.row.getByTitle('Toggle'));
      ui.expectApp([flag, !flag, flag ? 'busy' : 'ready']);
      expect(
        ui.rowFor(['pending']).getByText(String(flag)),
      ).toBeInTheDocument();
      expect(ui.rowFor(['ready']).getByText(String(!flag))).toBeInTheDocument();
      expect(
        ui.rowFor(['status']).getByText(flag ? '"busy"' : '"ready"'),
      ).toBeInTheDocument();
    }
  });

  it('deduplicates overlapping dependencies and reads only the edited getter once', () => {
    const state = observable({ a: 1, b: 2 });
    const read = vi.fn(() => state.a + state.b + state.a);
    const other = vi.fn(() => false);
    const model = Object.defineProperties(
      {},
      {
        total: { get: read, configurable: true, enumerable: true },
        other: { get: other },
      },
    );
    const values: number[] = [];
    const stop = autorun(() => {
      values.push(Reflect.get(model, 'total') + state.a + state.b);
    });
    try {
      read.mockClear();
      propertyWriteMode(model, 'total', true);
      expect(read).not.toHaveBeenCalled();
      for (const value of [10, 10, 20])
        expect(setPropertyValue(model, 'total', value, true).ok).toBe(true);
      expect(read).toHaveBeenCalledTimes(1);
      expect(other).not.toHaveBeenCalled();
      expect(values).toEqual([7, 13, 23]);
    } finally {
      stop();
    }
  });

  it('retains normal setter semantics', async () => {
    const set = vi.fn();
    const state = observable({ value: false });
    const model = {
      get active() {
        return state.value;
      },
      set active(value: boolean) {
        set(value);
        state.value = value;
      },
    };
    const ui = inspect(model, ['active'], () => model.active);
    await ui.user.click(ui.row.getByTitle('Toggle'));
    ui.expectApp(true);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it.each([
    Object.freeze(new Model()),
    Object.preventExtensions(new Model()),
    Object.defineProperty(new Model(), 'ready', { get: () => true }),
  ])('marks locked accessors read-only', (model) => {
    const ui = inspect(model, ['ready'], () => model.ready);
    expect(ui.row.queryByTitle('Toggle')).toBeNull();
    expect(ui.row.queryByTitle('Edit')).toBeNull();
    expect(ui.row.getByText('(read-only)')).toBeInTheDocument();
    expect(setPropertyValue(model, 'ready', false, true).ok).toBe(false);
  });

  it('reports missing dependencies without shadowing the getter', async () => {
    class Constant {
      get ready() {
        return true;
      }
    }
    const model = new Constant();
    const ui = inspect(model, ['ready'], () => model.ready);
    await ui.user.click(ui.row.getByTitle('Toggle'));
    expect(ui.notifications[0].title).toContain('Read-only getter');
    expect(Object.hasOwn(model, 'ready')).toBe(false);
  });
});

it('rejects prototypes and built-in getters before any write attempt', () => {
  expect(propertyWriteMode(Base.prototype, 'busy', true)).toBe('readonly');
  const set = vi.fn(() => false);
  const defineProperty = vi.fn(() => false);
  for (const [target, key] of [
    [new Map(), 'size'],
    [new Set(), 'size'],
    [new Uint8Array(1), 'byteLength'],
    [/x/, 'source'],
  ] as const) {
    const host = new Proxy(target, { set, defineProperty });
    expect(setPropertyValue(host, key, 0, true).ok).toBe(false);
  }
  expect(set).not.toHaveBeenCalled();
  expect(defineProperty).not.toHaveBeenCalled();
});

it('disposes a failed getter probe and preserves the descriptor', () => {
  const state = observable({ active: false });
  const get = vi.fn(() => {
    if (!state.active) throw new Error('unavailable');
    return true;
  });
  const model = Object.defineProperty({}, 'active', {
    get,
    configurable: true,
  });
  expect(setPropertyValue(model, 'active', true, true)).toEqual({
    ok: false,
    error: 'unavailable',
  });
  expect(Object.getOwnPropertyDescriptor(model, 'active')?.get).toBe(get);
  runInAction(() => {
    state.active = true;
  });
  expect(get).toHaveBeenCalledTimes(1);
});

it.each(['own', 'inherited', 'replaced'])(
  'rolls back a rejected proxy override (%s)',
  (kind) => {
    const target = new Model();
    if (kind === 'own')
      Object.defineProperty(target, 'ready', {
        get: () => !target.state.busy,
        configurable: true,
        enumerable: true,
      });
    const before = Object.getOwnPropertyDescriptor(target, 'ready');
    let reject = false;
    const replacement = () => false;
    const proxy = new Proxy(target, {
      defineProperty(object, key, descriptor) {
        reject = true;
        return Reflect.defineProperty(object, key, descriptor);
      },
      getOwnPropertyDescriptor(object, key) {
        if (reject && key === 'ready') {
          reject = false;
          if (kind === 'replaced')
            Object.defineProperty(object, key, { get: replacement });
          throw new Error('verification failed');
        }
        return Reflect.getOwnPropertyDescriptor(object, key);
      },
    });
    expect(setPropertyValue(proxy, 'ready', false, true)).toEqual({
      ok: false,
      error: 'verification failed',
    });
    const after = Object.getOwnPropertyDescriptor(target, 'ready');
    if (kind === 'replaced') expect(after?.get).toBe(replacement);
    else expect(after).toEqual(before);
  },
);

it('refreshes source-only consumers at most once during the initial rebind', () => {
  const model = new Model();
  const values: boolean[] = [];
  const stop = autorun(() => {
    values.push(model.state.busy);
  });
  try {
    for (const flag of [true, false, true])
      expect(setPropertyValue(model, 'busy', flag, true).ok).toBe(true);
    expect(values).toEqual([false, false]);
  } finally {
    stop();
  }
});

it('rejects and rolls back a proxy reading through the raw target', async () => {
  const target = new Model();
  const proxy = new Proxy(target, {
    get: (object, key) => Reflect.get(object, key),
  });
  const ui = inspect(proxy, ['busy'], () => proxy.busy);
  await ui.user.click(ui.row.getByTitle('Toggle'));
  expect(ui.notifications[0].title).toContain('Read-only getter');
  expect(Object.hasOwn(target, 'busy')).toBe(false);
  expect(target.state.busy).toBe(false);
  act(() =>
    runInAction(() => {
      target.state.busy = true;
    }),
  );
  ui.expectApp(true);
});

describe('editing VM values', () => {
  class Values {
    count = 1;
    text = 'old';
    constructor() {
      makeObservable(this, {
        count: observable,
        text: observable,
        total: computed,
        label: computed,
      });
    }
    get total() {
      return this.count * 2;
    }
    get label() {
      return this.text.toUpperCase();
    }
    get number() {
      return this.count + 1;
    }
    get title() {
      return `${this.text}!`;
    }
    get snapshot() {
      return { entries: [{ amount: this.count, keep: this.text }] };
    }
  }

  it.each(['count', 'text', 'total', 'label', 'number', 'title'] as const)(
    'updates the application and %s row on Enter and Apply',
    async (key) => {
      const model = new Values();
      const seen: unknown[] = [];
      const stop = autorun(() => {
        seen.push(model[key]);
      });
      try {
        const ui = inspect(model, [key], () => model[key]);
        const values =
          typeof model[key] === 'number' ? [7, 9] : ['first', 'second'];
        for (const [index, value] of values.entries()) {
          const input = JSON.stringify(value);
          await ui.edit(input, index ? 'Apply' : 'Enter');
          expect(model[key]).toBe(value);
          expect(seen.at(-1)).toBe(value);
          ui.expectApp(value);
          expect(ui.row.getByText(input)).toBeInTheDocument();
          expect(ui.notifications).toEqual([]);
        }
        if (key !== 'count') expect(model.count).toBe(1);
        if (key !== 'text') expect(model.text).toBe('old');
      } finally {
        stop();
      }
    },
  );

  it('copies a fresh getter snapshot and publishes each nested change', async () => {
    const model = new Values();
    const seen: number[] = [];
    const stop = autorun(() => {
      seen.push(model.snapshot.entries[0].amount);
    });
    try {
      const ui = inspect(
        model,
        ['snapshot', 'entries', '0', 'amount'],
        () => model.snapshot,
      );
      const original = model.snapshot;
      await ui.edit('4');
      const first = model.snapshot;
      await ui.edit('6', 'Apply');
      expect(seen).toEqual([1, 4, 6]);
      expect(original.entries[0].amount).toBe(1);
      expect(first.entries[0].amount).toBe(4);
      expect(model.count).toBe(1);
      ui.expectApp({ entries: [{ amount: 6, keep: 'old' }] });
      expect(ui.row.getByText('6')).toBeInTheDocument();
      expect(ui.notifications).toEqual([]);
    } finally {
      stop();
    }
  });

  it.each(['shared', 'alias', 'writable'] as const)(
    'keeps stable %s references',
    async (key) => {
      const shared = { count: 1 };
      const setter = vi.fn();
      class Owner {
        source = shared;
        constructor() {
          makeObservable(this, { source: observable.ref });
        }
        get shared() {
          return shared;
        }
        get alias() {
          return this.source;
        }
        get writable() {
          return shared;
        }
        set writable(value) {
          setter(value);
        }
      }
      const model = new Owner();
      const ui = inspect(model, [key, 'count'], () => model[key].count);
      await ui.edit('8');
      expect(model[key]).toBe(shared);
      expect(shared.count).toBe(8);
      expect(Object.hasOwn(model, key)).toBe(false);
      expect(setter).not.toHaveBeenCalled();
      expect(ui.notifications).toEqual([]);
      if (key === 'alias') ui.expectApp(8);
    },
  );

  it.each([
    ['snapshot', 'count'],
    ['nested', 'snapshot', 'count'],
    ['writable', 'count'],
  ])('rejects a temporary result under %s', async (...path) => {
    const source = observable({ count: 1 });
    const model = {
      get snapshot() {
        return { count: 1 };
      },
      nested: {
        get snapshot() {
          return { count: source.count };
        },
      },
      get writable() {
        return { count: source.count };
      },
      set writable(value) {
        source.count = value.count;
      },
    };
    const ui = inspect(model, path, () => source.count);
    await ui.edit('8');
    expect(ui.notifications[0].title).toContain('Read-only getter');
    expect(ui.row.getByRole('textbox')).toHaveValue('8');
    expect(source.count).toBe(1);
  });
});

it('allows VM subclasses of built-ins while protecting platform instances', () => {
  const state = observable({ busy: false });
  class List extends Array {
    get busy() {
      return state.busy;
    }
  }
  class Day extends Date {
    get busy() {
      return state.busy;
    }
  }
  for (const model of [new List(), new Day()]) {
    expect(setPropertyValue(model, 'busy', true, true).ok).toBe(true);
    expect(model.busy).toBe(true);
  }
  for (const host of [[], new Date(), new Map(), new Set()]) {
    Object.defineProperty(host, 'busy', {
      configurable: true,
      get: () => state.busy,
    });
    expect(propertyWriteMode(host, 'busy', true)).toBe('readonly');
  }
});

it('does not notify dependencies linked to an alias only through MobX internals', async () => {
  const child = { count: 1 };
  const unrelated = observable({ link: child }, { link: observable.ref });
  const model = {
    source: { child },
    unrelated,
    get alias() {
      void this.unrelated;
      return this.source.child;
    },
  };
  makeObservable(model, { source: observable.ref, unrelated: observable.ref });
  const seen: number[] = [];
  const other = vi.fn();
  const stop = autorun(() => {
    seen.push(model.source.child.count);
  });
  const stopOther = autorun(() => {
    other(model.unrelated);
  });
  try {
    const ui = inspect(model, ['alias', 'count'], () => model.alias.count);
    await ui.edit('8');
    expect(ui.notifications).toEqual([]);
    expect(seen).toEqual([1, 8]);
    expect(other).toHaveBeenCalledTimes(1);
  } finally {
    stop();
    stopOther();
  }
});

it.each(['hidden', Symbol('child'), Symbol('mobx administration')])(
  'notifies the owner of an alias under snapshot key %s',
  async (key) => {
    const child = { count: 1 };
    const sibling = vi.fn();
    const source = Object.defineProperties(
      {},
      {
        unused: { get: sibling },
        [key]: { value: child, enumerable: typeof key === 'symbol' },
      },
    );
    const model = {
      source,
      get alias() {
        return Reflect.get(this.source, key);
      },
    };
    makeObservable(model, { source: observable.ref });
    const seen: number[] = [];
    const stop = autorun(() => {
      seen.push(Reflect.get(model.source, key).count);
    });
    try {
      const ui = inspect(model, ['alias', 'count'], () => model.alias.count);
      await ui.edit('8');
      expect(ui.notifications).toEqual([]);
      expect(seen).toEqual([1, 8]);
      expect(sibling).not.toHaveBeenCalled();
    } finally {
      stop();
    }
  },
);
