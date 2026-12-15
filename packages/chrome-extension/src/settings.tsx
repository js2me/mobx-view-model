import { Gear } from '@gravity-ui/icons';
import type { InspectorDisplay } from 'mobx-view-model-devtools/inspector';
import { useEffect, useRef, useState } from 'react';
import { inDevTools } from './target';

export interface Preferences extends Required<InspectorDisplay> {
  theme: 'auto' | 'light' | 'dark';
  highlightUpdates: boolean;
}

const defaults: Preferences = {
  presentationMode: 'tree',
  sortPropertiesBy: 'none',
  groupViewModelBaseMembers: true,
  showInternals: true,
  highlightUpdates: true,
  theme: 'auto',
};

export function useTheme(preference: Preferences['theme']) {
  const [dark, setDark] = useState(
    () => matchMedia('(prefers-color-scheme: dark)').matches,
  );
  useEffect(() => {
    if (inDevTools) return;
    const media = matchMedia('(prefers-color-scheme: dark)');
    const update = () => setDark(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  if (preference !== 'auto') return preference;
  if (inDevTools) return chrome.devtools.panels.themeName;
  return dark ? 'dark' : 'light';
}

export function usePreferences() {
  const [preferences, setPreferences] = useState<Preferences>(() => {
    try {
      return {
        ...defaults,
        ...JSON.parse(localStorage.getItem('preferences') ?? '{}'),
      };
    } catch {
      return defaults;
    }
  });
  const update = (patch: Partial<Preferences>) =>
    setPreferences((value) => ({ ...value, ...patch }));
  useEffect(() => {
    localStorage.setItem('preferences', JSON.stringify(preferences));
  }, [preferences]);
  return { preferences, update };
}

export function Settings({
  preferences,
  update,
}: ReturnType<typeof usePreferences>) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function outside(event: MouseEvent) {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  return (
    <div className="settings" ref={container}>
      <button
        type="button"
        className="icon-button"
        title="Settings"
        aria-label="Settings"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Gear />
      </button>
      {open && (
        <div
          className="settings-menu floating"
          role="dialog"
          aria-label="Settings"
        >
          <label>
            Appearance
            <select
              value={preferences.theme}
              onChange={(event) =>
                update({ theme: event.target.value as Preferences['theme'] })
              }
            >
              <option value="auto">{inDevTools ? 'DevTools' : 'System'}</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
          <label>
            Sort properties
            <select
              value={preferences.sortPropertiesBy}
              onChange={(event) =>
                update({
                  sortPropertiesBy: event.target
                    .value as Preferences['sortPropertiesBy'],
                })
              }
            >
              <option value="none">Original</option>
              <option value="asc">Ascending</option>
              <option value="desc">Descending</option>
            </select>
          </label>
          {(
            [
              ['groupViewModelBaseMembers', 'Group VM properties'],
              ['showInternals', 'Show internals'],
              ['highlightUpdates', 'Highlight updates'],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                type="checkbox"
                checked={preferences[key]}
                onChange={(event) => update({ [key]: event.target.checked })}
              />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
