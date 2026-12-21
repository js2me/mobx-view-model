import { action } from 'mobx';
import type { ChangeEventHandler, KeyboardEventHandler } from 'react';
import * as annotation from 'yummies/mobx';
import { applyObservable, type ObservableAnnotationsArray } from 'yummies/mobx';
import type { Maybe } from 'yummies/types';
import type { DevtoolsInspector } from '../devtools-inspector';
import {
  type CollectionKind,
  getCollectionKind,
  getMapEntryAt,
  isMobxObservableMap,
  isMobxObservableSet,
} from '../inspection/collection-like';
import { isInaccessible } from '../inspection/safe-access';
import { PropertyListItem } from '../list-item/property-list-item';
import { VMListItem } from '../list-item/vm-list-item';
import { formatSearchSegmentKey } from '../search/format-search-key';
import { PropertyEditPropagation } from './property-edit-propagation';
import { resolveComputedProducerForEdit } from './resolve-computed-producer';
import {
  setMapEntryValue,
  setSetEntryValue,
} from './set-collection-entry-value';
import { propertyWriteMode, setPropertyValue } from './set-property-value';

export interface PropertyEditorHost {
  readonly property: Maybe<string>;
  readonly type: string;
  readonly dataType: string;
  readonly data: any;
  readonly isInaccessible: boolean;
  readonly nestedValueType: string;
  readonly collectionEntryKind?: CollectionKind;
  readonly collectionEntryIndex?: number;
  readonly getPreview?: () => unknown;
  readonly mapEntryKey: unknown;
  readonly stringifiedData: string;
  readonly parentListItem: any;
  readonly inspector: Pick<DevtoolsInspector, 'notifications' | 'allVms'>;
  reportDataChanged(): void;
}

function formatEditError(error: unknown) {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

const annotations: ObservableAnnotationsArray<PropertyEditor> = [
  [annotation.observableRef, 'editContent'],
  [annotation.observable, 'isEditMode', 'isFunctionCall'],
  [annotation.computed, 'isEditable', 'isReadOnlyGetter', 'editableContent'],
  [action, 'handleChangeEditContent', 'handleEditKeyDown', 'confirmEdit'],
  [
    annotation.actionBound,
    'startEdit',
    'startFunctionCall',
    'cancelEdit',
    'applyEdit',
    'toggleBoolean',
    'callFunction',
  ],
];

export class PropertyEditor {
  private readonly propagation: PropertyEditPropagation;
  private mapEditTargets: Array<{
    item: PropertyEditorHost;
    collection: object;
    key: unknown;
  }> = [];
  private functionTarget?: { fn: Function; receiver: unknown };
  editContent = '';
  isEditMode = false;
  isFunctionCall = false;

  constructor(private readonly host: PropertyEditorHost) {
    this.propagation = new PropertyEditPropagation(host);
    applyObservable(this, annotations);
  }

  get isReadOnlyGetter() {
    const h = this.host;
    if (h.property == null || h.collectionEntryKind || h.getPreview)
      return false;
    try {
      return (
        propertyWriteMode(
          h.parentListItem.data,
          h.property,
          h.parentListItem instanceof VMListItem,
        ) === 'readonly'
      );
    } catch {
      return true;
    }
  }

  get isEditable() {
    const host = this.host;
    if (host.isInaccessible || isInaccessible(host.parentListItem.data)) {
      return false;
    }

    if (host.getPreview || this.isReadOnlyGetter) {
      return false;
    }

    if (
      host.collectionEntryKind === 'map' ||
      host.collectionEntryKind === 'set'
    ) {
      return (
        host.property !== undefined &&
        host.nestedValueType !== 'instance' &&
        host.nestedValueType !== 'function'
      );
    }

    return (
      host.property !== undefined &&
      host.collectionEntryKind == null &&
      host.type !== 'instance' &&
      !host.isInaccessible &&
      !isInaccessible(host.parentListItem.data)
    );
  }

  get editableContent() {
    const host = this.host;
    if (host.isInaccessible) {
      return '';
    }

    switch (host.collectionEntryKind ? host.nestedValueType : host.type) {
      case 'object':
      case 'array': {
        try {
          return JSON.stringify(host.data, null, 2);
        } catch {
          return host.stringifiedData;
        }
      }
      default: {
        switch (host.dataType) {
          case 'bigint':
            return `${String(host.data)}n`;
          case 'symbol': {
            const symbol = host.data as symbol;
            const key = Symbol.keyFor(symbol);
            return key === undefined
              ? `Symbol(${symbol.description === undefined ? '' : JSON.stringify(symbol.description)})`
              : `Symbol.for(${JSON.stringify(key)})`;
          }
          case 'string':
            return JSON.stringify(host.data);
        }

        return String(host.data);
      }
    }
  }

  handleChangeEditContent: ChangeEventHandler<HTMLInputElement> = (e) => {
    this.editContent = e.target.value;
  };

  handleEditKeyDown: KeyboardEventHandler<HTMLInputElement> = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      this.confirmEdit();
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.cancelEdit();
    }
  };

  confirmEdit() {
    if (this.isFunctionCall) {
      this.callFunction();
      return;
    }

    this.applyEdit();
  }

  startFunctionCall = () => {
    this.isFunctionCall = true;
    this.captureMapEditTargets();
    this.functionTarget = {
      fn: this.host.data,
      receiver: this.host.parentListItem.data,
    };
    this.editContent = '';
    this.isEditMode = true;
  };

  callFunction() {
    try {
      this.validateMapEditTargets();
      const target = this.functionTarget;
      if (
        !target ||
        this.host.data !== target.fn ||
        this.host.parentListItem.data !== target.receiver
      )
        throw new Error('Function changed while editing; reopen the editor');
      const input = `[${this.editContent.trim()}]`;
      let args: unknown[];
      try {
        args = JSON.parse(input);
      } catch {
        // biome-ignore lint/security/noGlobalEval: inspector function call args on pages allowing expressions
        args = eval(input);
      }
      target.fn.apply(target.receiver, args);
      this.cancelEdit();
    } catch (error) {
      this.host.inspector.notifications.push({
        title: `Failed to call "${this.getEditTargetLabel()}": ${formatEditError(error)}`,
      });
    }
  }

  startEdit() {
    if (!this.isEditable) return;
    this.isFunctionCall = false;
    this.functionTarget = undefined;
    this.captureMapEditTargets();
    this.editContent = this.editableContent;
    this.isEditMode = true;
  }

  cancelEdit() {
    this.isFunctionCall = false;
    this.mapEditTargets = [];
    this.functionTarget = undefined;
    this.editContent = '';
    this.isEditMode = false;
  }

  applyEdit() {
    if (!this.isEditable || this.host.property === undefined) {
      return;
    }

    let parsed: unknown;

    try {
      parsed = this.parseEditContent();
    } catch (error) {
      this.host.inspector.notifications.push({
        title: `Failed to parse value for "${this.getEditTargetLabel()}": ${formatEditError(error)}`,
      });
      return;
    }

    if (!this.commitParsedEdit(parsed)) {
      return;
    }

    this.cancelEdit();
  }

  toggleBoolean() {
    if (
      !this.isEditable ||
      this.host.dataType !== 'boolean' ||
      this.host.property === undefined
    ) {
      return;
    }

    const nextValue = !this.host.data;
    this.commitParsedEdit(nextValue, true);
  }

  private commitParsedEdit(parsed: unknown, toggle = false): boolean {
    let result: ReturnType<PropertyEditor['applyParsedEdit']>;
    try {
      result = this.applyParsedEdit(parsed, toggle);
    } catch (error) {
      result = { ok: false, error: formatEditError(error) };
    }

    if (!result.ok) {
      this.host.inspector.notifications.push({
        title: `Failed to update "${this.getEditTargetLabel()}": ${result.error}`,
      });
      return false;
    }

    if (!result.notifies) this.propagation.notify();
    this.propagation.reportDataChanged();
    return true;
  }

  private getEditTargetLabel() {
    const host = this.host;
    if (host.collectionEntryKind === 'map' && host.mapEntryKey != null) {
      return formatSearchSegmentKey(host.mapEntryKey);
    }

    return String(host.property);
  }

  private captureMapEditTargets() {
    this.mapEditTargets = [];
    let item = this.host;
    while (true) {
      if (item.collectionEntryKind === 'map') {
        const collection = item.parentListItem.data;
        const entry =
          item.collectionEntryIndex != null &&
          getCollectionKind(collection) === 'map'
            ? getMapEntryAt(collection, item.collectionEntryIndex)
            : undefined;
        if (entry)
          this.mapEditTargets.push({ item, collection, key: entry[0] });
      }
      if (!(item.parentListItem instanceof PropertyListItem)) break;
      item = item.parentListItem;
    }
  }

  private validateMapEditTargets() {
    for (const { item, collection, key } of this.mapEditTargets) {
      const current = item.parentListItem.data;
      const entry =
        getCollectionKind(current) === 'map' &&
        item.collectionEntryIndex != null
          ? getMapEntryAt(current, item.collectionEntryIndex)
          : undefined;
      if (!entry) throw new Error('Map entry was not found');
      if (
        current !== collection ||
        !(Object.is(entry[0], key) || entry[0] === key)
      )
        throw new Error('Map entry changed while editing; reopen the editor');
    }
  }

  private applyParsedEdit(
    parsed: unknown,
    toggle: boolean,
  ): {
    ok: boolean;
    error?: string;
    notifies?: boolean;
  } {
    const h = this.host;

    if (
      h.collectionEntryKind === 'map' &&
      (getCollectionKind(h.parentListItem.data) !== 'map' ||
        h.collectionEntryIndex == null ||
        !getMapEntryAt(h.parentListItem.data, h.collectionEntryIndex))
    )
      return { ok: false, error: 'Map entry was not found' };

    this.validateMapEditTargets();

    const producerTarget = resolveComputedProducerForEdit(
      h as PropertyListItem,
      parsed,
    );

    if (producerTarget && 'notifyOwner' in producerTarget) {
      const result = this.applyDirectEdit(parsed, toggle);
      if (result.ok) producerTarget.notifyOwner();
      return result;
    }
    if (!producerTarget) return this.applyDirectEdit(parsed, toggle);

    const { host, key, value, setGetter } = producerTarget;
    if (setGetter) setGetter(value);
    else {
      const result = setPropertyValue(host, key, value);
      if (!result.ok) return result;
    }
    for (const { entry, value } of producerTarget.identityUpdates ?? [])
      entry.rebind(value);
    return { ok: true, notifies: true };
  }

  private applyDirectEdit(parsed: unknown, toggle: boolean) {
    const h = this.host;
    if (h.collectionEntryKind === 'map') {
      const key = h.mapEntryKey;

      return {
        ...setMapEntryValue(h.parentListItem.data, key, parsed),
        notifies: isMobxObservableMap(h.parentListItem.data),
      };
    }

    if (h.collectionEntryKind === 'set') {
      const oldValue =
        h instanceof PropertyListItem && h.setEntryIdentity
          ? h.setEntryIdentity.value
          : h.data;
      const result = setSetEntryValue(h.parentListItem.data, oldValue, parsed);
      if (result.ok && h instanceof PropertyListItem)
        h.setEntryIdentity?.rebind(result.value);
      return {
        ...result,
        notifies: isMobxObservableSet(h.parentListItem.data),
      };
    }

    if (h.property == null) {
      return { ok: false, error: 'Property key is missing' };
    }

    const result = setPropertyValue(
      h.parentListItem.data,
      h.property,
      parsed,
      h.parentListItem instanceof VMListItem,
      toggle,
    );

    return result;
  }

  private parseEditContent(): unknown {
    const host = this.host;
    const content = this.editContent.trim();

    // Applying the initial representation of a local symbol must retain its
    // identity; JavaScript cannot recreate that symbol from its description.
    if (host.dataType === 'symbol' && content === this.editableContent)
      return host.data;

    // Normal edits must also work on host pages that disallow unsafe-eval.
    try {
      return JSON.parse(content);
    } catch (error) {
      const type = host.collectionEntryKind ? host.nestedValueType : host.type;
      if (type === 'object' || type === 'array') throw error;
    }

    switch (content) {
      case 'undefined':
        return undefined;
      case 'NaN':
        return Number.NaN;
      case 'Infinity':
        return Number.POSITIVE_INFINITY;
      case '-Infinity':
        return Number.NEGATIVE_INFINITY;
    }
    if (/^-?(0|[1-9]\d*)n$/.test(content)) return BigInt(content.slice(0, -1));

    // biome-ignore lint/security/noGlobalEval: preserve JavaScript expressions where the host allows them
    return eval(`(${content})`);
  }
}
