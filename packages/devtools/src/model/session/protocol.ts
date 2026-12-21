import type { ViewModelDevtoolsDisplayConfig } from '../devtools-config';
import type { InspectorOperationId } from '../list-item/list-item';
import type { SearchSuggestion } from '../search/suggestions';

export type InspectorDisplay = Pick<
  ViewModelDevtoolsDisplayConfig,
  | 'presentationMode'
  | 'sortPropertiesBy'
  | 'showInternals'
  | 'groupViewModelBaseMembers'
>;

export interface InspectorOperation {
  id: InspectorOperationId | 'clearHistory';
  title: string;
  active?: boolean;
}

export interface InspectorRow {
  /** Opaque identity, distinct even for replacement VMs with the same class and id. */
  id: number;
  index: number;
  kind:
    | 'store'
    | 'vm'
    | 'property'
    | 'extras'
    | 'group'
    | 'history'
    | 'historyHeader'
    | 'closing';
  depth: number;
  label: string;
  value?: string;
  valueType?: string;
  overrideDescription?: string;
  expanded: boolean;
  expandable: boolean;
  matches: boolean;
  operations: InspectorOperation[];
  editor?: { content: string; isFunctionCall: boolean };
}

export type InspectorCommand =
  | { type: 'search'; text: string }
  | { type: 'suggest'; index: number }
  | { type: 'expandAll' | 'collapseAll' | 'refresh' }
  | {
      type: 'row';
      index: number;
      id: number;
      action: InspectorOperation['id'] | 'expand';
      content?: string;
    };

export interface InspectorRequest {
  sourceId?: number;
  /** First visible row and viewport capacity, in rows. */
  start?: number;
  count?: number;
  display?: InspectorDisplay;
  command?: InspectorCommand;
}

export interface InspectorSourceInfo {
  id: number;
  name: string;
  count: number;
}

export interface InspectorSnapshot {
  sources: InspectorSourceInfo[];
  sourceId?: number;
  total: number;
  rows: InspectorRow[];
  sticky?: InspectorRow;
  scrollTo?: number;
  searchText: string;
  suggestions: SearchSuggestion[];
  notifications: string[];
  copyText?: string;
}
