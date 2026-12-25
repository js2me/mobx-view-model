import { getCollectionKind } from '../inspection/collection-like';
import {
  formatArrayInlineElement,
  formatArrayInlinePreviewFromElements,
  prepareArrayInlinePreview,
} from '../inspection/format-array-inline-preview';
import { formatCollectionKey } from '../inspection/format-collection-key';
import {
  formatObjectInlinePreviewFromElements,
  prepareObjectInlinePreview,
} from '../inspection/format-object-inline-preview';
import { getInspectorValueType } from '../inspection/get-inspector-value-type';
import {
  getInstanceToStringValue,
  isDefaultInstanceToString,
} from '../inspection/instance-to-string';
import { INACCESSIBLE_DISPLAY_LABEL } from '../inspection/safe-access';
import { ExtraListItem } from '../list-item/extra-list-item';
import type { ListItem } from '../list-item/list-item';
import { MetaListItem } from '../list-item/meta-list-item';
import { PropertyListItem } from '../list-item/property-list-item';
import { PropertyWatchHistoryHeaderListItem } from '../list-item/property-watch-history-header-item';
import { PropertyWatchHistoryListItem } from '../list-item/property-watch-history-item';
import { VMListItem } from '../list-item/vm-list-item';
import { VMPropertiesListItem } from '../list-item/vm-properties-list-item';
import type { InspectorOperation, InspectorRow } from './protocol';

function preview(
  item: PropertyListItem | PropertyWatchHistoryListItem,
): string {
  if (item.isInaccessibleDisplay) return INACCESSIBLE_DISPLAY_LABEL;
  const type =
    item instanceof PropertyListItem ? item.nestedValueType : item.type;
  const data = item.data;
  switch (type) {
    case 'array':
      if (item.isExpanded) return '[';
      return formatArrayInlinePreviewFromElements(
        prepareArrayInlinePreview(data).formattedElements,
        8,
      );
    case 'object':
      if (item.isExpanded) return '{';
      return formatObjectInlinePreviewFromElements(
        prepareObjectInlinePreview(data).formattedElements,
        6,
      );
    case 'instance': {
      const name = item.instanceClassName;
      if (item.isExpanded) return `${name} {`;
      if (getCollectionKind(data)) return `${name}(${data.size})`;
      const text = getInstanceToStringValue(data);
      return isDefaultInstanceToString(text) ? name : `${name} ${text}`;
    }
    case 'function':
      return (
        'ƒ (' +
        Array.from(
          { length: Math.min(data.length, 16) },
          (_, i) => `arg${i + 1}`,
        ).join(', ') +
        ')'
      );
    default:
      return formatArrayInlineElement(data);
  }
}

/** Only strings and UI metadata cross the boundary. Never walk a live object graph. */
export function serializeRow(
  item: ListItem<unknown>,
  index: number,
  id: number,
): InspectorRow {
  const base = {
    index,
    id,
    depth: item.depth,
    expanded: item.isExpanded,
    expandable: false,
    matches:
      !item.inspector.search.isActive ||
      item.inspector.search.isItemFitted(item),
    operations: [] as InspectorOperation[],
  };
  if (item instanceof MetaListItem)
    return { ...base, kind: 'closing', label: item.content };
  if (item instanceof VMPropertiesListItem)
    return { ...base, kind: 'group', label: 'vm properties', expandable: true };
  if (item instanceof PropertyWatchHistoryHeaderListItem)
    return {
      ...base,
      kind: 'historyHeader',
      label: item.label,
      operations: [{ id: 'clearHistory', title: 'Clear history' }],
    };

  base.operations = item.operations.flatMap((operation) => {
    if (!('title' in operation)) return [];
    const { id, title, active } = operation;
    return [{ id, title, active }];
  });
  if (item instanceof VMListItem)
    return {
      ...base,
      kind: 'vm',
      label: item.displayName,
      value: String(item.data.id),
      expandable: item.inspector.isExpandable(item),
    };
  if (item instanceof ExtraListItem)
    return {
      ...base,
      kind: item.kind,
      label: item.displayName,
      expandable: item.isExpandable,
    };

  const history = item instanceof PropertyWatchHistoryListItem;
  if (!history && !(item instanceof PropertyListItem))
    throw new Error('Unknown inspector row');
  const label = history
    ? `#${item.order + 1} ${item.formattedTime}`
    : item.collectionEntryKind === 'map'
      ? `${formatCollectionKey(item.mapEntryKey)} ⇒`
      : (item.property ?? '');
  let value: string;
  try {
    value = preview(item);
    if (value.length > 4096) value = `${value.slice(0, 4096)}…`;
    if (!history && item.editor.isReadOnlyGetter) value += ' (read-only)';
  } catch {
    value = INACCESSIBLE_DISPLAY_LABEL;
  }
  const editor = !history && item.editor.isEditMode ? item.editor : undefined;
  return {
    ...base,
    kind: history ? 'history' : 'property',
    label,
    value,
    valueType: getInspectorValueType(item.data),
    overrideDescription: history ? undefined : item.overrideDescription,
    expandable: item.isExpandable,
    editor: editor
      ? { content: editor.editContent, isFunctionCall: editor.isFunctionCall }
      : undefined,
  };
}
