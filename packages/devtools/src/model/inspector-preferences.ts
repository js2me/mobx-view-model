import type {
  ViewModelDevtoolsPresentationMode,
  ViewModelDevtoolsSortPropertiesBy,
} from './devtools-config';

/** The popup persists these settings. Embedded inspectors can own them in memory. */
export class InspectorPreferences {
  presentationMode: ViewModelDevtoolsPresentationMode = 'tree';
  sortPropertiesBy: ViewModelDevtoolsSortPropertiesBy = 'none';
  groupViewModelBaseMembers = true;
  private showInternals = true;

  get hideViewModelBaseMembers() {
    return !this.showInternals;
  }
  get highlightUpdates() {
    return true;
  }
  shouldHideBaseProperties(isSearching: boolean) {
    return this.groupViewModelBaseMembers
      ? isSearching
      : this.hideViewModelBaseMembers;
  }
  setPresentationMode(mode: string) {
    this.presentationMode = mode === 'list' ? 'list' : 'tree';
  }
  setSortPropertiesBy(sort: string) {
    this.sortPropertiesBy = sort === 'asc' || sort === 'desc' ? sort : 'none';
  }
  setShowInternals(show: boolean) {
    this.showInternals = show;
  }
  setGroupViewModelBaseMembers(group: boolean) {
    this.groupViewModelBaseMembers = group;
  }
}
