// @vitest-environment jsdom
import { autorun } from 'mobx';
import { expect, it } from 'vitest';
import { DevtoolsSession, registerDevtoolsSource } from '../../src/inspector';
import { readPropertyValue } from '../../src/model/editing/mobx-edit-adapter';
import { createIsolatedHost } from './mobx-test-host';

it.each(['mobx', 'mobx-v7'])(
  'tracks isolated %s array edits and releases replaced and closed getter dependencies',
  (name) => {
    const host = createIsolatedHost(name);
    let unrelatedReads = 0;
    class Model {
      id = 'model';
      list = [1];
      labels = ['a'];
      constructor() {
        host.makeObservable(this, {
          list: host.observable,
          labels: host.observable,
        });
      }
      get plain() {
        return this.list[0] * 2;
      }
      get plainLength() {
        return this.list.length;
      }
      get label() {
        unrelatedReads++;
        return this.labels[0].toUpperCase();
      }
    }
    const vm = new Model();
    const seen: number[] = [];
    const stop = host.autorun(() => {
      seen.push(vm.plain);
    });
    const store = {
      viewModels: new Map([[vm.id, vm]]),
      getIds: () => [vm.id],
      get: () => vm,
    };
    const release = registerDevtoolsSource({
      store,
    });
    const session = new DevtoolsSession();
    try {
      let view = session.read();
      const row = (label: string) => {
        const match = view.rows.find((item) => item.label === label);
        if (!match) throw new Error(`Missing row ${label}`);
        return match;
      };
      function perform(
        label: string,
        action: 'expand' | 'edit' | 'apply',
        content?: string,
      ) {
        const { id, index } = row(label);
        view = session.read({
          sourceId: view.sourceId,
          command: { type: 'row', id, index, action, content },
        });
      }
      expect(row('plain').value).toBe('2');
      expect(row('label').value).toBe('"A"');
      const reads = unrelatedReads;
      perform('list', 'expand');
      perform('0', 'edit');
      perform('0', 'apply', '11');
      expect(seen).toEqual([2, 22]);
      expect(row('plain').value).toBe('22');
      vm.list.push(3);
      view = session.read();
      expect(row('plainLength').value).toBe('2');
      expect(unrelatedReads).toBe(reads);
      perform('list', 'expand');
      perform('labels', 'expand');
      perform('0', 'edit');
      perform('0', 'apply', '"next"');
      expect(row('label').value).toBe('"NEXT"');
      const old = vm.list;
      vm.list = [4];
      view = session.read();
      expect(row('plain').value).toBe('8');
      expect(host.getObserverTree(old).observers).toBeUndefined();
      vm.list[0] = 5;
      view = session.read();
      expect(row('plain').value).toBe('10');
    } finally {
      session.destroy();
      release();
      stop();
    }
    expect(host.getObserverTree(vm.list).observers).toBeUndefined();
    expect(host.getObserverTree(vm.labels).observers).toBeUndefined();
  },
);

it.each(['mobx', 'mobx-v7'])(
  'rearms array tracking with only an isolated %s computed available',
  async (name) => {
    const host = createIsolatedHost(name);
    class Model {
      list = ['a'];
      constructor() {
        host.makeObservable(this, {
          list: host.observable,
          size: host.computed,
        });
      }
      get size() {
        return this.list.length;
      }
      get first() {
        return this.list[0];
      }
    }
    const vm = new Model();
    const seen: unknown[] = [];
    const stop = autorun(() => {
      seen.push(readPropertyValue(vm, 'first', true, true));
    });
    try {
      vm.list[0] = 'b';
      await Promise.resolve();
      vm.list[0] = 'c';
      await Promise.resolve();
      expect(seen).toEqual(['a', 'b', 'c']);
      vm.list[0] = 'd';
    } finally {
      stop();
    }
    await Promise.resolve();
    expect(seen).toEqual(['a', 'b', 'c']);
    expect(host.getObserverTree(vm.list).observers).toBeUndefined();
  },
);

it.each(['mobx', 'mobx-v7'])(
  'discovers isolated %s from an observable array on a plain VM',
  (name) => {
    const host = createIsolatedHost(name);
    class Model {
      id = 'model';
      list = host.observable([1]);
      get doubled() {
        return this.list[0] * 2;
      }
    }
    const vm = new Model();
    const seen: number[] = [];
    const stop = host.autorun(() => {
      seen.push(vm.doubled);
    });
    const store = {
      viewModels: new Map([[vm.id, vm]]),
      getIds: () => [vm.id],
      get: () => vm,
    };
    const release = registerDevtoolsSource({ store });
    const session = new DevtoolsSession();
    const doubled = () =>
      session.read().rows.find((row) => row.label === 'doubled')?.value;
    try {
      expect(doubled()).toBe('2');
      vm.list[0] = 7;
      expect(seen).toEqual([2, 14]);
      expect(doubled()).toBe('14');
    } finally {
      session.destroy();
      release();
      stop();
    }
    expect(host.getObserverTree(vm.list).observers).toBeUndefined();
  },
);
