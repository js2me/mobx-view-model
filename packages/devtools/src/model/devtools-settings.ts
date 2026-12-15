import { Storage } from 'mobx-swiss-knife';
import { colorScheme } from 'mobx-web-api';
import * as annotation from 'yummies/mobx';
import { applyObservable, type ObservableAnnotationsArray } from 'yummies/mobx';
import type {
  DevtoolsPosition,
  ViewModelDevtoolsConfig,
} from './devtools-config';
import {
  type DevtoolsTheme,
  devtoolsHideViewModelBaseKey,
  devtoolsHighlightUpdatesKey,
  devtoolsThemeKey,
  hasPersistedDevtoolsSetting,
  type ResolvedDevtoolsTheme,
} from './devtools-settings-storage';
import { InspectorPreferences } from './inspector-preferences';
import type { InspectorSearch } from './search/search-model';

const annotations: ObservableAnnotationsArray<DevtoolsSettings> = [
  [
    annotation.observableRef,
    'presentationMode',
    'sortPropertiesBy',
    'position',
    'groupViewModelBaseMembers',
  ],
  [
    annotation.computed,
    'theme',
    'resolvedTheme',
    'hideViewModelBaseMembers',
    'highlightUpdates',
  ],
  [
    annotation.actionBound,
    'setPresentationMode',
    'setSortPropertiesBy',
    'setTheme',
    'setShowInternals',
    'setGroupViewModelBaseMembers',
    'setHighlightUpdates',
    'setPosition',
  ],
];

export class DevtoolsSettings extends InspectorPreferences {
  private readonly lifetime = new AbortController();
  private readonly storage = new Storage({
    namespace: 'mobx-view-model-devtools',
    type: 'local',
    abortSignal: this.lifetime.signal,
  });
  position: DevtoolsPosition;

  constructor(config: ViewModelDevtoolsConfig) {
    super();
    this.presentationMode =
      this.storage.get({ key: 'presentationMode' }) ??
      config.display?.presentationMode ??
      'tree';
    this.sortPropertiesBy =
      this.storage.get({ key: 'sortPropertiesBy' }) ??
      config.display?.sortPropertiesBy ??
      'none';
    this.groupViewModelBaseMembers =
      this.storage.get({ key: 'groupViewModelBaseMembers' }) ??
      config.display?.groupViewModelBaseMembers ??
      true;
    this.position =
      this.storage.get({ key: 'position' }) ?? config.position ?? 'top-right';
    const display = config.display;
    if (display?.theme !== undefined && !hasPersistedDevtoolsSetting('theme'))
      devtoolsThemeKey.value = display.theme;
    if (
      display?.showInternals !== undefined &&
      !hasPersistedDevtoolsSetting('hideViewModelBaseMembers')
    )
      devtoolsHideViewModelBaseKey.value = !display.showInternals;
    if (
      display?.highlightUpdates !== undefined &&
      !hasPersistedDevtoolsSetting('highlightUpdates')
    )
      devtoolsHighlightUpdatesKey.value = display.highlightUpdates;
    applyObservable(this, annotations);
    this.storage.syncProperty(this, 'presentationMode');
    this.storage.syncProperty(this, 'sortPropertiesBy');
    this.storage.syncProperty(this, 'position');
    this.storage.syncProperty(this, 'groupViewModelBaseMembers');
  }

  get theme(): DevtoolsTheme {
    return devtoolsThemeKey.value;
  }
  get resolvedTheme(): ResolvedDevtoolsTheme {
    return this.theme === 'auto'
      ? colorScheme.isLight
        ? 'light'
        : 'dark'
      : this.theme;
  }
  get hideViewModelBaseMembers() {
    return devtoolsHideViewModelBaseKey.value;
  }
  get highlightUpdates() {
    return devtoolsHighlightUpdatesKey.value;
  }
  get savedSearchText(): string {
    return this.storage.get({ key: 'searchText' }) ?? '';
  }
  createSessionStorage(abortSignal: AbortSignal) {
    return new Storage({
      namespace: 'mobx-view-model-devtools',
      type: 'session',
      abortSignal,
    });
  }

  setPosition(position: DevtoolsPosition) {
    this.position = position;
  }
  setTheme(theme: string) {
    devtoolsThemeKey.value =
      theme === 'light' || theme === 'dark' ? theme : 'auto';
  }
  setShowInternals(show: boolean) {
    devtoolsHideViewModelBaseKey.value = !show;
  }
  setHighlightUpdates(highlight: boolean) {
    devtoolsHighlightUpdatesKey.value = highlight;
  }
  persistSearch(search: InspectorSearch) {
    this.storage.syncProperty(search, 'searchText');
  }
  destroy() {
    this.lifetime.abort();
  }
}
