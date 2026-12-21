// @vitest-environment jsdom
import { observable, runInAction } from 'mobx';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPubSub } from 'yummies/complex';
import { createIsolatedHost, loadMobx } from '../../../tests/ui/mobx-test-host';
import {
  DevtoolsSession,
  type DevtoolsSource,
  type InspectorCommand,
  type InspectorSnapshot,
  registerDevtoolsSource,
  type ViewModelStoreSource,
} from '../../inspector';
import { internalStore } from '../connection/store-discovery';

let session: DevtoolsSession;
const cleanup: VoidFunction[] = [];

beforeEach(() => {
  session = new DevtoolsSession();
});
afterEach(() => {
  session.destroy();
  for (const dispose of cleanup.splice(0)) dispose();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function connect(source: DevtoolsSource) {
  const dispose = registerDevtoolsSource(source);
  cleanup.push(dispose);
  return dispose;
}

function store(...models: { id: string }[]) {
  const viewModels = new Map(models.map((vm) => [vm.id, vm]));
  return {
    viewModels,
    getIds: () => [...viewModels.keys()],
    get: (id: string) => viewModels.get(id),
  };
}

function row(snapshot: InspectorSnapshot, label: string) {
  const match = snapshot.rows.find((item) => item.label === label);
  if (!match) throw new Error(`No row for ${label}`);
  return match;
}

function perform(
  snapshot: InspectorSnapshot,
  label: string,
  action: Extract<InspectorCommand, { type: 'row' }>['action'],
  content?: string,
) {
  const { id, index } = row(snapshot, label);
  return session.read({
    sourceId: snapshot.sourceId,
    command: { type: 'row', id, index, action, content },
  });
}

it('keeps identities and watches isolated between stores and rejects stale VM actions', () => {
  const one = observable({ id: 'same', enabled: false });
  const two = observable({ id: 'same', enabled: false });
  const first = store(one);
  const release = connect({ store: first, name: 'First' });
  connect({ store: store(two), name: 'Second' });
  const initial = session.read();
  expect(initial.sources.map(({ name }) => name)).toEqual(['First', 'Second']);
  const watching = perform(initial, 'enabled', 'watch');
  expect(row(watching, 'watch history (1)')).toBeDefined();
  const second = session.read({ sourceId: initial.sources[1].id });
  expect(second.rows.some(({ kind }) => kind === 'historyHeader')).toBe(false);
  perform(second, 'enabled', 'toggle');
  expect(two.enabled).toBe(true);
  expect(one.enabled).toBe(false);
  runInAction(() => {
    one.enabled = true;
  });
  const back = session.read({ sourceId: initial.sourceId });
  expect(row(back, 'watch history (2)')).toBeDefined();
  const replacement = { id: 'same', enabled: false };
  first.viewModels.set('same', replacement);
  const stale = perform(back, 'enabled', 'toggle');
  expect(stale.notifications.join()).toContain('Row changed');
  expect(replacement.enabled).toBe(false);
  release();
  expect(session.read().sources.map(({ name }) => name)).toEqual(['Second']);
});

it('returns transport-safe values, runs live editors and keeps failed drafts open', () => {
  const model = {
    id: 'account',
    value: 1,
    bigint: 49n,
    token: Symbol('local'),
    settings: { theme: 'dark' },
    self: {} as unknown,
    get blocked() {
      throw new Error('unavailable');
    },
    add(n: number) {
      this.value += n;
    },
  };
  model.self = model;
  connect({ store: store(model) });
  let view = session.read();
  expect(() => JSON.stringify(view)).not.toThrow();
  expect(row(view, 'blocked').value).toContain('Inaccessible');
  expect(row(view, 'bigint').value).toBe('49n');
  view = perform(view, 'settings', 'expand');
  view = perform(view, 'theme', 'edit');
  expect(row(view, 'theme').editor?.content).toBe('"dark"');
  view = perform(view, 'theme', 'apply', '"light"');
  expect(model.settings.theme).toBe('light');
  expect(perform(view, 'theme', 'copy').copyText).toBe('"light"');
  view = perform(view, 'add', 'call');
  view = perform(view, 'add', 'submitCall', 'bad(');
  expect(view.notifications[0]).toContain('Failed to call');
  expect(row(view, 'add').editor?.isFunctionCall).toBe(true);
  view = perform(view, 'add', 'submitCall', '4');
  expect(model.value).toBe(5);
  expect(row(view, 'value').value).toBe('5');
  expect(row(view, 'add').editor).toBeUndefined();
  model.value = 6;
  expect(row(session.read(), 'value').value).toBe('6');
  model.value = 7;
  const refreshed = session.read({ command: { type: 'refresh' } });
  expect(row(refreshed, 'value').value).toBe('7');
});

it('shares Map, Set and watch history actions with the popup', () => {
  const extras = observable({
    balance: 3,
    map: new Map([['alpha', 1]]),
    roles: new Set(['user']),
  });
  connect({ extras });
  let view = session.read();
  view = perform(view, 'map', 'expand');
  view = perform(view, '"alpha" ⇒', 'edit');
  view = perform(view, '"alpha" ⇒', 'apply', '7');
  expect(extras.map.get('alpha')).toBe(7);
  view = perform(view, 'roles', 'expand');
  view = perform(view, '0', 'edit');
  view = perform(view, '0', 'apply', '"admin"');
  expect([...extras.roles]).toEqual(['admin']);
  view = perform(view, 'balance', 'watch');
  view = perform(view, 'balance', 'edit');
  view = perform(view, 'balance', 'apply', '12');
  expect(extras.balance).toBe(12);
  expect(
    view.rows
      .filter((entry) => entry.kind === 'history')
      .map((entry) => entry.value),
  ).toEqual(['3', '12']);
  view = perform(view, 'watch history (2)', 'clearHistory');
  expect(row(view, 'watch history (0)')).toBeDefined();
  view = perform(view, 'balance', 'watch');
  expect(view.rows.some((entry) => entry.kind === 'historyHeader')).toBe(false);
});

it('reports an override on the getter that owns a nested edit', () => {
  const source = observable({ label: 'Original' });
  const model = observable({
    id: 'dialog',
    get selectedOption() {
      return { name: source.label };
    },
  });
  connect({ store: store(model) });
  let view = session.read();
  expect(row(view, 'selectedOption').overrideDescription).toBeUndefined();
  view = perform(view, 'selectedOption', 'expand');
  view = perform(view, 'name', 'edit');
  view = perform(view, 'name', 'apply', '"Example"');
  expect(row(view, 'selectedOption').overrideDescription).toContain(
    'DevTools pinned this getter',
  );
  expect(row(view, 'name').overrideDescription).toBeUndefined();
  expect(model.selectedOption.name).toBe('Example');
  expect(source.label).toBe('Original');
});

it('tracks in-place changes to expanded plain collections and object keys', () => {
  const extras = {
    settings: { country: 'UK' } as Record<string, string>,
    names: ['Alice'],
    prices: new Map([['product', 2]]),
    roles: new Set(['admin']),
  };
  connect({ extras });
  let view = session.read();
  for (const label of Object.keys(extras))
    view = perform(view, label, 'expand');
  extras.settings.locale = 'en';
  extras.names.push('Ben');
  extras.prices.set('product', 12);
  extras.prices.set('shipping', 4);
  extras.roles.delete('admin');
  extras.roles.add('guest');
  view = session.read();
  expect(row(view, 'locale').value).toBe('"en"');
  expect(row(view, '1').value).toBe('"Ben"');
  expect(row(view, '"product" ⇒').value).toBe('12');
  expect(row(view, '"shipping" ⇒').value).toBe('4');
  expect(view.rows.some(({ value }) => value === '"guest"')).toBe(true);
  extras.prices.set('shipping', 8);
  expect(row(session.read(), '"shipping" ⇒').value).toBe('8');
  extras.prices.delete('product');
  view = session.read({ command: { type: 'refresh' } });
  expect(view.rows.some(({ label }) => label === '"product" ⇒')).toBe(false);
  expect(row(view, '"shipping" ⇒').value).toBe('8');
});

it('keeps the viewport lazy, resolves paths and suggestions and does not touch page storage', () => {
  vi.useFakeTimers();
  const values = Array.from({ length: 400 }, (_, i) => ({
    id: `item-${i}`,
    account: { currency: 'EUR' },
  }));
  connect({ store: store(...values) });
  let view = session.read({ count: 5 });
  expect(view.rows).toHaveLength(5);
  expect(view.total).toBe(401);
  view = session.read({ start: 391, count: 5 });
  expect(view.rows[0].value).toBe('item-390');
  view = session.read({ command: { type: 'search', text: 'item-399' } });
  vi.advanceTimersByTime(200);
  expect(session.read().rows[0].value).toBe('item-399');
  view = session.read({ command: { type: 'search', text: 'account.' } });
  expect(view.suggestions[0].value).toBe('currency');
  view = session.read({ command: { type: 'suggest', index: 0 } });
  expect(view.searchText).toBe('account.currency');
  expect(row(view, 'currency').value).toBe('"EUR"');
  session.destroy();
  expect(localStorage.length).toBe(0);
  expect(sessionStorage.length).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
  expect(() => session.read()).toThrow('closed');
});

it('edits store data separately from VM properties and extras', () => {
  const source = Object.assign(store({ id: 'account' }), { region: 'US' });
  connect({ store: source, extras: { region: 'other' } });
  let view = session.read();
  expect(row(view, 'Store data').expanded).toBe(false);
  expect(row(view, 'region').value).toBe('"other"');
  view = perform(view, 'Store data', 'expand');
  expect(row(view, 'region').value).toBe('"US"');
  view = perform(view, 'region', 'edit');
  view = perform(view, 'region', 'apply', '"UK"');
  expect(source.region).toBe('UK');
  expect(
    view.rows
      .filter(({ label }) => label === 'region')
      .map(({ value }) => value),
  ).toEqual(['"UK"', '"other"']);
});

it('restores search, expansion and watch selection after releasing a hidden viewport', () => {
  vi.useFakeTimers();
  const vm = observable({ id: 'item', preferences: { currency: 'USD' } });
  connect({ store: store(vm) });
  let view = perform(session.read(), 'preferences', 'expand');
  view = perform(view, 'currency', 'watch');
  view = session.read({ command: { type: 'search', text: 'preferences' } });
  session.suspend();
  expect(vi.getTimerCount()).toBe(0);
  runInAction(() => {
    vm.preferences.currency = 'EUR';
  });
  const resumed = session.read();
  expect(resumed.sourceId).toBe(view.sourceId);
  expect(resumed.searchText).toBe('preferences');
  expect(row(resumed, 'preferences').expanded).toBe(true);
  expect(row(resumed, 'currency').value).toBe('"EUR"');
  vi.advanceTimersByTime(200);
  expect(row(session.read(), 'watch history (1)')).toBeDefined();
  expect(perform(view, 'currency', 'edit').notifications.join()).toContain(
    'Row changed',
  );
});

it('collects legacy announcements between reads and releases the subscription', () => {
  const key = Symbol.for('VIEW_MODELS_CONFIG');
  const storeCreate = createPubSub<[ViewModelStoreSource]>();
  const previous = Reflect.get(globalThis, key);
  Reflect.set(globalThis, key, { hooks: { storeCreate } });
  cleanup.push(() => Reflect.set(globalThis, key, previous));
  storeCreate(store({ id: 'first' }));
  expect(session.read().sources).toHaveLength(1);
  storeCreate(store({ id: 'second' }));
  storeCreate(store({ id: 'third' }));
  const own = store({ id: 'devtools' });
  Reflect.set(own, 'constructor', { [internalStore]: true });
  storeCreate(own);
  expect(session.read().sources).toHaveLength(3);
  expect(storeCreate.subs).toHaveLength(1);
  session.destroy();
  expect(storeCreate.subs).toHaveLength(0);
});

it('shares live legacy stores across panels and unsubscribes when both hide', () => {
  const key = Symbol.for('VIEW_MODELS_CONFIG');
  const storeCreate = createPubSub<[ViewModelStoreSource]>();
  const previous = Reflect.get(globalThis, key);
  Reflect.set(globalThis, key, { hooks: { storeCreate } });
  cleanup.push(() => Reflect.set(globalThis, key, previous));
  const side = new DevtoolsSession();
  cleanup.push(() => side.destroy());
  const first = store({ id: 'first' });
  storeCreate(first);
  session.read();
  storeCreate(first);
  storeCreate(store({ id: 'second' }));
  expect(side.read().sources).toHaveLength(2);
  expect(storeCreate.subs).toHaveLength(1);

  session.suspend();
  expect(storeCreate.subs).toHaveLength(1);
  storeCreate(store({ id: 'third' }));
  expect(side.read().sources).toHaveLength(3);
  side.suspend();
  expect(storeCreate.subs).toHaveLength(0);

  storeCreate(store({ id: 'latest' }));
  expect(session.read().sources).toHaveLength(4);
  expect(storeCreate.subs).toHaveLength(1);
  session.destroy();
  expect(storeCreate.subs).toHaveLength(0);
});

it('combines Vite, standalone and explicit sources without duplicating or opening a popup', () => {
  const one = store({ id: 'first' });
  const two = store({ id: 'second' });
  const own = store({ id: 'devtools' });
  const define = vi.fn();
  vi.stubGlobal('__MOBX_VM_PLUGIN_STORES__', [one, two, own, one, {}]);
  vi.stubGlobal('ViewModelDevtools', {
    define,
    instance: {
      vmStore: own,
      inspector: { store: one, extras: { note: 'from popup' } },
    },
  });
  connect({ name: 'Cart', store: one });
  const view = session.read();
  expect(view.sources.map(({ name }) => name)).toEqual(['Cart', 'Object']);
  expect(row(view, 'note').value).toBe('"from popup"');
  expect(define).not.toHaveBeenCalled();
});

it('only offers plain getter overrides on VM rows', () => {
  const state = observable({ enabled: false });
  class Base {
    get enabled() {
      return state.enabled;
    }
  }
  class Model extends Base {
    id = 'model';
    get disabled() {
      return !this.enabled;
    }
  }
  const vm = new Model();
  const source = Object.defineProperty(store(vm), 'storeFlag', {
    get: () => state.enabled,
    configurable: true,
  });
  const extras = {
    get extraFlag() {
      return state.enabled;
    },
  };
  connect({ store: source, extras });
  let view = perform(session.read(), 'Store data', 'expand');
  for (const key of ['extraFlag', 'storeFlag']) {
    expect(row(view, key).value).toContain('read-only');
    expect(row(view, key).operations.map((op) => op.id)).not.toContain(
      'toggle',
    );
    expect(row(view, key).operations.map((op) => op.id)).not.toContain('edit');
  }
  for (const value of [true, false]) {
    view = perform(view, 'enabled', 'toggle');
    expect(row(view, 'disabled').value).toBe(String(!value));
    expect(vm.enabled).toBe(value);
    expect(state.enabled).toBe(false);
  }
});

it.each(['mobx', 'mobx-v7'])(
  'refreshes getter rows and toggles the live value on isolated %s',
  (name) => {
    const host = createIsolatedHost(name);
    class Base {
      id = 'model';
      state = host.observable({ busy: false });
      get active() {
        return this.state.busy;
      }
      get pending() {
        return this.active;
      }
    }
    class Model extends Base {
      count = 1;
      constructor() {
        super();
        host.makeObservable(this, { count: host.observable });
      }
      get ready() {
        return !this.pending;
      }
    }
    const vm = new Model();
    const seen: boolean[] = [];
    cleanup.push(
      host.autorun(() => {
        if (vm.count) seen.push(vm.pending);
      }),
    );
    connect({ store: store(vm) });
    let view = session.read();
    expect(row(view, 'state').expanded).toBe(false);
    host.runInAction(() => {
      vm.state.busy = true;
    });
    view = session.read();
    expect(row(view, 'active').value).toBe('true');
    expect(row(view, 'pending').value).toBe('true');
    expect(row(view, 'ready').value).toBe('false');
    host.runInAction(() => {
      vm.state.busy = false;
    });
    view = perform(view, 'state', 'expand');
    expect(row(view, 'pending').value).toBe('false');
    view = perform(view, 'busy', 'toggle');
    expect(vm.state.busy).toBe(true);
    expect(row(view, 'pending').value).toBe('true');
    expect(row(view, 'ready').value).toBe('false');
    view = perform(view, 'pending', 'toggle');
    expect(row(view, 'pending').value).toBe('false');
    expect(vm.state.busy).toBe(true);
    expect(seen).toEqual([false, true, false, true, false]);
    view = perform(view, 'state', 'expand');
    view = perform(view, 'active', 'toggle');
    expect(row(view, 'active').value).toBe('false');
    expect(row(view, 'pending').value).toBe('false');
    view = perform(view, 'pending', 'toggle');
    expect(row(view, 'ready').value).toBe('false');
    expect(vm.state.busy).toBe(true);
  },
);

it.each(['mobx', 'mobx-v7'])(
  'recovers a throwing getter after its isolated %s dependency changes',
  (name) => {
    const host = createIsolatedHost(name);
    const vm = {
      id: 'model',
      state: host.observable({ busy: false }),
      get pending() {
        if (this.state.busy) throw new Error('failed');
        return false;
      },
    };
    cleanup.push(host.autorun(() => void vm.state.busy));
    connect({ store: store(vm) });
    const value = () => row(session.read(), 'pending').value;
    expect(value()).toBe('false');
    host.runInAction(() => {
      vm.state.busy = true;
    });
    expect(value()).toContain('Inaccessible');
    host.runInAction(() => {
      vm.state.busy = false;
    });
    expect(value()).toBe('false');
  },
);

it.each([
  ['shared', 'mobx'],
  ['isolated', 'mobx'],
  ['isolated', 'mobx-v7'],
])(
  'publishes nested edits after replacing getter values on %s %s',
  (runtime, name) => {
    const host =
      runtime === 'shared' ? loadMobx(name) : createIsolatedHost(name);
    class Model {
      id = 'model';
      state = host.observable({ seed: 1 });
      get details() {
        return { count: this.state.seed };
      }
      get list() {
        return [String(this.state.seed)];
      }
    }
    const vm = new Model();
    const seen: string[] = [];
    cleanup.push(
      host.autorun(() => {
        seen.push(`${vm.details.count}/${vm.list[0]}`);
      }),
    );
    connect({ store: store(vm) });
    let view = session.read();
    function edit(key: string, input: string, expected: string) {
      view = perform(view, key, 'edit');
      expect(row(view, key).editor).toBeDefined();
      view = perform(view, key, 'apply', input);
      expect(view.notifications).toEqual([]);
      expect(row(view, key).editor).toBeUndefined();
      expect(`${vm.details.count}/${vm.list[0]}`).toBe(expected);
      expect(seen.at(-1)).toBe(expected);
      if (key === 'count' || key === '0')
        expect(row(view, key).value).toBe(input);
    }
    edit('details', '{"count":2}', '2/1');
    view = perform(view, 'details', 'expand');
    const details = vm.details;
    edit('count', '3', '3/1');
    edit('count', '4', '4/1');
    expect(details.count).toBe(2);
    edit('list', '["a"]', '4/a');
    view = perform(view, 'list', 'expand');
    const list = vm.list;
    edit('0', '"b"', '4/b');
    edit('0', '"c"', '4/c');
    expect(list).toEqual(['a']);
    expect(vm.state.seed).toBe(1);
  },
);

it.each(['store', 'extras'])(
  'edits only stable objects exposed by %s getters',
  (kind) => {
    const shared = { amount: 1 };
    const state = observable({ seed: 2 });
    const target = {
      get stable() {
        return shared;
      },
      get temporary() {
        return { number: state.seed };
      },
    };
    const source = store({ id: 'model' });
    if (kind === 'store')
      Object.defineProperties(source, Object.getOwnPropertyDescriptors(target));
    connect({ store: source, extras: kind === 'extras' ? target : undefined });
    let view = session.read();
    if (kind === 'store') view = perform(view, 'Store data', 'expand');
    view = perform(view, 'stable', 'expand');
    view = perform(view, 'amount', 'edit');
    view = perform(view, 'amount', 'apply', '3');
    expect(view.notifications).toEqual([]);
    expect(shared.amount).toBe(3);
    view = perform(view, 'temporary', 'expand');
    view = perform(view, 'number', 'edit');
    view = perform(view, 'number', 'apply', '4');
    expect(view.notifications.join()).toContain('Read-only getter');
    expect(row(view, 'number').editor?.content).toBe('4');
    expect(state.seed).toBe(2);
  },
);

it.each(['shared', 'mobx', 'mobx-v7'])(
  'refreshes consumers of a pinned snapshot through an alias (%s)',
  (name) => {
    const host =
      name === 'shared' ? loadMobx('mobx') : createIsolatedHost(name);
    class Model {
      id = 'model';
      state = host.observable({ n: 1 });
      get snapshot() {
        return { amount: this.state.n };
      }
      get alias() {
        return this.snapshot;
      }
      get doubled() {
        return this.alias.amount * 2;
      }
    }
    const vm = new Model();
    const seen: number[] = [];
    cleanup.push(
      host.autorun(() => {
        seen.push(vm.doubled);
      }),
    );
    connect({ store: store(vm) });
    let view = perform(session.read(), 'snapshot', 'edit');
    view = perform(view, 'snapshot', 'apply', '{"amount":2}');
    expect(row(view, 'doubled').value).toBe('4');
    view = perform(view, 'alias', 'expand');
    for (const amount of [7, 9]) {
      view = perform(view, 'amount', 'edit');
      view = perform(view, 'amount', 'apply', String(amount));
      expect(view.notifications).toEqual([]);
      expect(vm.doubled).toBe(amount * 2);
      expect(seen.at(-1)).toBe(amount * 2);
      expect(row(view, 'doubled').value).toBe(String(amount * 2));
      expect(row(view, 'amount').value).toBe(String(amount));
    }
    expect(Object.hasOwn(vm, 'alias')).toBe(false);
    expect(vm.state.n).toBe(1);
  },
);

it.each(['object', 'array', 'class', 'shared'])(
  'checks the identity of a live child in a fresh snapshot (%s)',
  (kind) => {
    class Child {
      constructor(public amount: number) {}
    }
    const shared = observable({ amount: 1 });
    const vm = {
      id: 'model',
      state: observable({ n: 1 }),
      get snapshot() {
        const n = this.state.n;
        const child =
          kind === 'shared'
            ? shared
            : kind === 'class'
              ? new Child(n)
              : kind === 'array'
                ? observable.array([n])
                : observable({ amount: n });
        return { child };
      },
    };
    connect({ store: store(vm) });
    let view = perform(session.read(), 'snapshot', 'expand');
    view = perform(view, 'child', 'expand');
    const key = kind === 'array' ? '0' : 'amount';
    view = perform(view, key, 'edit');
    view = perform(view, key, 'apply', '7');
    if (kind === 'shared') {
      expect(view.notifications).toEqual([]);
      expect(vm.snapshot.child).toBe(shared);
      expect(shared.amount).toBe(7);
      expect(row(view, key).value).toBe('7');
    } else {
      expect(view.notifications.join()).toContain('Read-only getter');
      expect(row(view, key).editor?.content).toBe('7');
      expect(Reflect.get(vm.snapshot.child, key)).toBe(1);
    }
    expect(vm.state.n).toBe(1);
  },
);

it('keeps the read-only marker after truncating long getter previews', () => {
  connect({
    extras: {
      get longText() {
        return 'a'.repeat(5000);
      },
    },
  });
  expect(row(session.read(), 'longText').value).toMatch(/… \(read-only\)$/);
});

it.each(['shared', 'mobx', 'mobx-v7'])(
  'notifies the pinned root when its child is edited through an alias (%s)',
  (name) => {
    const host =
      name === 'shared' ? loadMobx('mobx') : createIsolatedHost(name);
    const vm = {
      id: 'model',
      state: host.observable({ n: 1 }),
      get snapshot() {
        return { child: { amount: this.state.n } };
      },
      get alias() {
        return this.snapshot.child;
      },
    };
    const seen: number[] = [];
    cleanup.push(
      host.autorun(() => {
        seen.push(vm.snapshot.child.amount);
      }),
    );
    connect({ store: store(vm) });
    let view = perform(session.read(), 'snapshot', 'edit');
    view = perform(view, 'snapshot', 'apply', '{"child":{"amount":2}}');
    const sibling = vi.fn();
    Object.defineProperties(vm.snapshot, {
      sibling: { value: Object.defineProperty({}, 'unused', { get: sibling }) },
      cycle: { value: vm.snapshot },
    });
    view = perform(view, 'alias', 'expand');
    view = perform(view, 'amount', 'edit');
    view = perform(view, 'amount', 'apply', '7');
    expect(view.notifications).toEqual([]);
    expect(seen).toEqual([1, 2, 7]);
    expect(sibling).not.toHaveBeenCalled();
  },
);

for (const stable of [false, true]) {
  it.each([
    'map',
    'set',
    'array',
    'observableArray',
    'shallowArray',
    'observableMap',
    'observableSet',
  ])(`checks live children under %s entries (stable: ${stable})`, (kind) => {
    const children: { amount: number }[] = [];
    function createCollection() {
      const child = observable({ amount: 1 });
      children.push(child);
      if (kind === 'observableMap') return observable.map([['entry', child]]);
      if (kind === 'observableSet') return observable.set([child]);
      if (kind === 'observableArray') return observable.array([child]);
      if (kind === 'shallowArray')
        return observable.array([{ child }], { deep: false });
      if (kind === 'map') return new Map([['entry', child]]);
      if (kind === 'set') return new Set([child]);
      return [child];
    }
    const shared = createCollection();
    const vm = {
      id: 'model',
      get snapshot() {
        return stable ? shared : createCollection();
      },
    };
    connect({ store: store(vm) });
    let view = perform(session.read(), 'snapshot', 'expand');
    view = perform(
      view,
      kind.toLowerCase().endsWith('map') ? '"entry" ⇒' : '0',
      'expand',
    );
    if (kind === 'shallowArray') view = perform(view, 'child', 'expand');
    view = perform(view, 'amount', 'edit');
    view = perform(view, 'amount', 'apply', '7');
    if (stable) {
      expect(view.notifications).toEqual([]);
      expect(children[0].amount).toBe(7);
    } else {
      expect(view.notifications.length).toBeGreaterThan(0);
      expect(row(view, 'amount').editor?.content).toBe('7');
      expect(children.every((child) => child.amount === 1)).toBe(true);
    }
  });
}

it('rejects array subclass snapshots before losing private fields', () => {
  class Values extends Array<number> {
    #factor = 2;
    total() {
      return this[0] * this.#factor;
    }
  }
  const vm = {
    id: 'model',
    state: observable({ n: 3 }),
    get values() {
      return Values.of(this.state.n) as Values;
    },
  };
  connect({ store: store(vm) });
  let view = perform(session.read(), 'values', 'expand');
  view = perform(view, '0', 'edit');
  view = perform(view, '0', 'apply', '7');
  expect(view.notifications.join()).toContain('custom array');
  expect(row(view, '0').editor?.content).toBe('7');
  expect(vm.values.total()).toBe(6);
});

it.each(['map', 'set', 'array'])(
  'checks observable fields below fresh %s entries',
  (kind) => {
    const entries: { child: { amount: number } }[] = [];
    const vm = {
      id: 'model',
      get snapshot() {
        const entry = observable({ child: { amount: 1 } });
        entries.push(entry);
        if (kind === 'map') return new Map([['k', entry]]);
        if (kind === 'set') return new Set([entry]);
        return [entry];
      },
    };
    connect({ store: store(vm) });
    let view = perform(session.read(), 'snapshot', 'expand');
    view = perform(view, kind === 'map' ? '"k" ⇒' : '0', 'expand');
    view = perform(view, 'child', 'expand');
    view = perform(view, 'amount', 'edit');
    view = perform(view, 'amount', 'apply', '7');
    expect(row(view, 'amount').editor?.content).toBe('7');
    expect(view.notifications.length).toBeGreaterThan(0);
    expect(entries.every((entry) => entry.child.amount === 1)).toBe(true);
  },
);

it.each(['array', 'nested'])(
  'edits a stable child in a fresh observable array (%s)',
  (kind) => {
    const child = observable({ amount: 1 });
    const vm = {
      id: 'model',
      get snapshot() {
        return observable.array([
          kind === 'array' ? child : observable({ child }),
        ]);
      },
    };
    connect({ store: store(vm) });
    let view = perform(session.read(), 'snapshot', 'expand');
    view = perform(view, '0', 'expand');
    if (kind === 'nested') view = perform(view, 'child', 'expand');
    view = perform(view, 'amount', 'edit');
    view = perform(view, 'amount', 'apply', '7');
    expect(view.notifications).toEqual([]);
    expect(child.amount).toBe(7);
  },
);

it.each([false, true])(
  'checks the owner before pinning a nested computed (stable: %s)',
  (stable) => {
    const owners: { details: { amount: number } }[] = [];
    function createOwner() {
      const owner = observable({
        get details() {
          return { amount: 1 };
        },
      });
      owners.push(owner);
      return owner;
    }
    const shared = createOwner();
    const vm = {
      id: 'model',
      get snapshot() {
        return [stable ? shared : createOwner()];
      },
    };
    connect({ store: store(vm) });
    let view = perform(session.read(), 'snapshot', 'expand');
    view = perform(view, '0', 'expand');
    view = perform(view, 'details', 'expand');
    view = perform(view, 'amount', 'edit');
    view = perform(view, 'amount', 'apply', '7');
    if (stable) {
      expect(view.notifications).toEqual([]);
      expect(shared.details.amount).toBe(7);
    } else {
      expect(view.notifications.join()).toContain('Read-only getter snapshot');
      expect(row(view, 'amount').editor?.content).toBe('7');
      expect(owners.every((owner) => owner.details.amount === 1)).toBe(true);
    }
  },
);

it.each([false, true])(
  'checks the owner of a nested plain getter (stable: %s)',
  (stable) => {
    const details = { amount: 1 };
    const owner = {
      get details() {
        return details;
      },
    };
    const vm = {
      id: 'model',
      get snapshot() {
        return stable ? owner : Object.create(owner);
      },
    };
    connect({ store: store(vm) });
    let view = perform(session.read(), 'snapshot', 'expand');
    view = perform(view, 'details', 'expand');
    view = perform(view, 'amount', 'edit');
    view = perform(view, 'amount', 'apply', '7');
    if (stable) {
      expect(view.notifications).toEqual([]);
      expect(details.amount).toBe(7);
    } else {
      expect(row(view, 'amount').editor?.content).toBe('7');
      expect(details.amount).toBe(1);
    }
  },
);
