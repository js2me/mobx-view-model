import { makeAutoObservable, Reaction, runInAction } from 'mobx';
import {
  type DiscoveredSource,
  StoreDiscovery,
} from '../connection/store-discovery';
import { StoreSnapshot } from '../connection/view-model-store-observer';
import { DevtoolsInspector } from '../devtools-inspector';
import { getStoreViewModels } from '../inspection/get-store-view-models';
import { InspectorPreferences } from '../inspector-preferences';
import { LIST_ITEM_HEIGHT } from '../inspector-scroll';
import type { ListItem } from '../list-item/list-item';
import { PropertyListItem } from '../list-item/property-list-item';
import { PropertyWatchHistoryHeaderListItem } from '../list-item/property-watch-history-header-item';
import { PropertyWatchHistoryListItem } from '../list-item/property-watch-history-item';
import type {
  InspectorCommand,
  InspectorDisplay,
  InspectorRequest,
  InspectorSnapshot,
} from './protocol';
import { serializeRow } from './serialize-row';
import { VisibleFields } from './visible-fields';

function countViewModels({ store }: DiscoveredSource): number {
  if (!store) return 0;
  const size = Reflect.get(store, 'viewModels')?.size;
  return typeof size === 'number'
    ? size
    : [...getStoreViewModels(store)].length;
}

/** A page-side inspector. No UI, browser extension APIs, page storage or polling. */
export class DevtoolsSession {
  private readonly discovery = new StoreDiscovery();
  private readonly preferences = makeAutoObservable(new InspectorPreferences());
  private readonly inspectors = new Map<number, DevtoolsInspector>();
  private readonly ids = new WeakMap<object, number>();
  private readonly saved = new WeakMap<
    object,
    { search: string; expansion: Map<string, boolean>; watches: string[] }
  >();
  private nextId = 0;
  private readonly messages: string[] = [];
  private activeId?: number;
  private previous = new StoreSnapshot();
  private scrollTo?: number;
  private disposed = false;
  private readonly visible = new Reaction('DevTools visible rows', () => {});
  private readonly fields = new VisibleFields();

  private rowId(item: ListItem<unknown>) {
    const id = this.ids.get(item) ?? ++this.nextId;
    this.ids.set(item, id);
    return id;
  }

  private configure(display: InspectorDisplay) {
    const settings = this.preferences;
    if (display.presentationMode)
      settings.setPresentationMode(display.presentationMode);
    if (display.sortPropertiesBy)
      settings.setSortPropertiesBy(display.sortPropertiesBy);
    if (display.showInternals != null)
      settings.setShowInternals(display.showInternals);
    if (display.groupViewModelBaseMembers != null)
      settings.setGroupViewModelBaseMembers(display.groupViewModelBaseMembers);
  }

  private connect(source: DiscoveredSource) {
    const { id } = source;
    let inspector = this.inspectors.get(id);
    if (!inspector) {
      inspector = new DevtoolsInspector(
        this.preferences,
        { push: ({ title }) => this.messages.push(title) },
        { includeStore: true },
      );
      inspector.viewport = {
        scrollTo: (offset) => {
          if (this.activeId === id)
            this.scrollTo = Math.floor(offset / LIST_ITEM_HEIGHT);
        },
        scrollBy: () => {},
      };
      this.inspectors.set(id, inspector);
      const key = source.store ?? source.extras;
      const saved = key && this.saved.get(key);
      if (key && saved) {
        this.saved.delete(key);
        const target = inspector;
        runInAction(() => {
          target.expansion.replace(saved.expansion);
          target.watchedPropertyKeys = saved.watches;
          if (saved.search) target.search.setSearchText(saved.search);
        });
      }
    }
    if (this.activeId !== id) {
      this.fields.clear();
      if (this.activeId != null) this.scrollTo = 0;
      this.activeId = id;
      this.previous = new StoreSnapshot();
    }
    inspector.setStore(source.store ?? undefined);
    inspector.setExtras(source.extras);
    if (this.previous.update(inspector.readViewModels()))
      inspector.notifyVmChange();
    return inspector;
  }

  private execute(
    inspector: DevtoolsInspector,
    command: InspectorCommand,
  ): string | undefined {
    const { search } = inspector;
    switch (command.type) {
      case 'search':
        if (command.text) search.setSearchText(command.text);
        else search.resetSearch();
        this.scrollTo = 0;
        return;
      case 'suggest': {
        const suggestion = search.suggestionItems[command.index];
        if (suggestion)
          search.applySuggestionFromClick(suggestion, command.index);
        return;
      }
      case 'expandAll':
        inspector.expandAll();
        return;
      case 'collapseAll':
        inspector.collapseAll();
        return;
      case 'refresh':
        inspector.storeItem?.reportDataChanged();
        inspector.extrasItem?.reportDataChanged();
        for (const item of inspector.items.values()) item.reportDataChanged();
        inspector.notifyVmChange();
        inspector.notifyLayoutChange();
        return;
      case 'row': {
        const item = inspector.rows.at(command.index);
        if (!item || this.rowId(item) !== command.id)
          throw new Error('Row changed. Please retry on the current value.');
        if (command.action === 'expand') {
          item.toggleExpand();
          return;
        }
        if (
          command.action === 'clearHistory' &&
          item instanceof PropertyWatchHistoryHeaderListItem
        ) {
          item.parent.clearWatchHistory();
          return;
        }
        const operation = item.operations.find(
          (op) => 'id' in op && op.id === command.action,
        );
        if (!operation || !('action' in operation))
          throw new Error('Operation no longer available');
        if (
          operation.id === 'copy' &&
          (item instanceof PropertyListItem ||
            item instanceof PropertyWatchHistoryListItem)
        )
          return item.getCopyText();
        if (
          item instanceof PropertyListItem &&
          item.editor.isEditMode &&
          command.content !== undefined
        )
          item.editor.editContent = command.content;
        operation.action();
        return;
      }
    }
  }

  /** Each request applies at most one command, then reads a bounded viewport. */
  read(request: InspectorRequest = {}): InspectorSnapshot {
    if (this.disposed) throw new Error('Inspector session is closed');
    const sources = this.discovery.list();
    for (const [id, inspector] of this.inspectors) {
      if (sources.some((source) => source.id === id)) continue;
      inspector.destroy();
      this.inspectors.delete(id);
    }
    const target = request.sourceId ?? this.activeId;
    const source = sources.find(({ id }) => id === target) ?? sources[0];
    const result: InspectorSnapshot = {
      sources: sources.map((source) => ({
        id: source.id,
        name: source.name,
        count: countViewModels(source),
      })),
      sourceId: source?.id,
      searchText: '',
      suggestions: [],
      rows: [],
      total: 0,
      notifications: [],
    };
    if (!source) {
      this.visible.track(() => {});
      this.fields.clear();
      this.activeId = undefined;
      this.previous = new StoreSnapshot();
      return result;
    }
    const inspector = this.connect(source);
    const { command, display } = request;
    runInAction(() => {
      this.fields.refresh();
      if (display) this.configure(display);
      if (command && (target === undefined || target === source.id)) {
        try {
          result.copyText = this.execute(inspector, command);
          if (command.type === 'row') this.fields.refresh();
        } catch (error) {
          this.messages.push(
            error instanceof Error ? error.message : String(error),
          );
        }
      }
    });

    // Retain MobX subscriptions only for the current viewport between requests.
    // This also keeps foreign computed getters stable during an edit.
    this.visible.track(() => {
      const { rows, search } = inspector;
      const count = Math.max(1, Math.min(500, Math.floor(request.count ?? 80)));
      const start = Math.max(
        0,
        Math.min(
          Math.floor(this.scrollTo ?? request.start ?? 0),
          rows.length - count,
        ),
      );
      result.scrollTo = this.scrollTo;
      this.scrollTo = undefined;
      result.total = rows.length;
      result.searchText = search.searchText;
      result.suggestions = search.suggestionItems;
      const stickyIndex = rows.findStickyIndex(start);
      const sticky = rows.at(stickyIndex);
      if (sticky)
        result.sticky = serializeRow(sticky, stickyIndex, this.rowId(sticky));
      const items = rows.slice(start, start + count);
      this.fields.capture(items);
      result.rows = items.map((item, offset) =>
        serializeRow(item, start + offset, this.rowId(item)),
      );
    });
    result.notifications = this.messages.splice(0);
    return result;
  }

  /** Release live subscriptions while the client is hidden. Retain only
   * preferences keyed weakly by each store, never drafts or sampled values. */
  suspend() {
    if (this.disposed) return;
    this.visible.track(() => {});
    for (const inspector of this.inspectors.values()) {
      const key = inspector.store ?? inspector.extras;
      if (key)
        this.saved.set(key, {
          search: inspector.search.searchText,
          expansion: new Map(inspector.expansion),
          watches: inspector.watchedPropertyKeys,
        });
    }
    this.disconnect();
  }

  private disconnect() {
    this.fields.clear();
    this.scrollTo = undefined;
    this.discovery.destroy();
    for (const inspector of this.inspectors.values()) inspector.destroy();
    this.inspectors.clear();
    this.previous = new StoreSnapshot();
  }

  destroy() {
    if (this.disposed) return;
    this.disposed = true;
    this.visible.dispose();
    this.disconnect();
  }
}
