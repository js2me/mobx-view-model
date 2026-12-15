import {
  ArrowsRotateRight,
  ChevronsCollapseVertical,
  ChevronsExpandVertical,
  Database,
  DatabaseMagnifier,
  FolderTree,
  ListUl,
} from '@gravity-ui/icons';
import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { Row } from './row';
import { Search } from './search';
import { Settings, usePreferences } from './settings';
import { ROW_HEIGHT, useInspector } from './use-inspector';
import './panel.css';

function Panel() {
  const { preferences, update } = usePreferences();
  const { snapshot, send, viewport, error, notice } = useInspector(preferences);
  const sources = snapshot?.sources ?? [];
  const selected = sources.find((source) => source.id === snapshot?.sourceId);
  const theme =
    preferences.theme === 'auto'
      ? chrome.devtools.panels.themeName
      : preferences.theme;

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key === 'f') {
        const field = document.querySelector<HTMLInputElement>('.search input');
        field?.focus();
        field?.select();
      } else if (event.ctrlKey && event.key === 'ArrowLeft')
        send({ type: 'collapseAll' });
      else if (event.ctrlKey && event.key === 'ArrowRight')
        send({ type: 'expandAll' });
      else if (
        event.key === 'PageUp' ||
        (event.ctrlKey && event.key === 'ArrowUp')
      )
        viewport.current?.scrollBy(0, -400);
      else if (
        event.key === 'PageDown' ||
        (event.ctrlKey && event.key === 'ArrowDown')
      )
        viewport.current?.scrollBy(0, 400);
      else return;
      event.preventDefault();
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [send, viewport]);

  return (
    <main data-theme={theme}>
      <aside aria-label="ViewModel stores">
        <header>
          <img src="icon.png" alt="" />
          <strong>Stores</strong>
          <span className="count">{sources.length}</span>
          <select
            aria-label="Select store"
            value={selected?.id ?? ''}
            onChange={(event) => send(undefined, Number(event.target.value))}
          >
            {!sources.length && <option value="">No stores</option>}
            {sources.map((source) => (
              <option key={source.id} value={source.id}>
                {source.name} #{source.id} ({source.count})
              </option>
            ))}
          </select>
          <button
            type="button"
            className="icon-button refresh"
            title="Refresh"
            aria-label="Refresh"
            onClick={() => send({ type: 'refresh' })}
          >
            <ArrowsRotateRight />
          </button>
        </header>
        <nav>
          {sources.map(({ id, name, count }) => (
            <button
              type="button"
              className="store"
              key={id}
              title={`${name} #${id}`}
              aria-pressed={selected?.id === id}
              onClick={() => send(undefined, id)}
            >
              <Database />
              <span>{name}</span>
              <small>#{id}</small>
              <span className="count">{count}</span>
            </button>
          ))}
        </nav>
        <footer data-live={!!selected}>
          <span className="dot" />
          {selected
            ? selected.count +
              (selected.count === 1 ? ' live ViewModel' : ' live ViewModels')
            : 'Disconnected'}
        </footer>
      </aside>
      <section>
        <header>
          <Search key={snapshot?.sourceId} snapshot={snapshot} send={send} />
          <div className="tools">
            <button
              type="button"
              className="icon-button"
              aria-label="Tree view"
              title="Tree view"
              aria-pressed={preferences.presentationMode === 'tree'}
              onClick={() => update({ presentationMode: 'tree' })}
            >
              <FolderTree />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="List view"
              title="List view"
              aria-pressed={preferences.presentationMode === 'list'}
              onClick={() => update({ presentationMode: 'list' })}
            >
              <ListUl />
            </button>
          </div>
          <div className="tools">
            <button
              type="button"
              className="icon-button"
              aria-label="Expand all"
              title="Expand all (Ctrl+Right)"
              onClick={() => send({ type: 'expandAll' })}
            >
              <ChevronsExpandVertical />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="Collapse all"
              title="Collapse all (Ctrl+Left)"
              onClick={() => send({ type: 'collapseAll' })}
            >
              <ChevronsCollapseVertical />
            </button>
          </div>
          <Settings preferences={preferences} update={update} />
        </header>
        <div className="viewport" ref={viewport} onScroll={() => send()}>
          {snapshot?.total ? (
            <div
              className="rows"
              style={{ height: snapshot.total * ROW_HEIGHT }}
            >
              {snapshot.sticky && (
                <div className="sticky">
                  <Row
                    row={snapshot.sticky}
                    send={send}
                    highlight={false}
                    sticky
                  />
                </div>
              )}
              {snapshot.rows.map((row) => (
                <Row
                  key={row.id}
                  row={row}
                  send={send}
                  highlight={preferences.highlightUpdates}
                />
              ))}
            </div>
          ) : (
            <div className="empty" role="status">
              <DatabaseMagnifier />
              <strong>
                {error
                  ? 'Cannot inspect this page'
                  : snapshot === undefined
                    ? 'Connecting…'
                    : !selected
                      ? 'No ViewModel stores detected'
                      : snapshot?.searchText
                        ? 'No matching ViewModels or properties'
                        : 'This store is empty'}
              </strong>
              {error ? (
                <span>{error}</span>
              ) : (
                snapshot !== undefined &&
                !selected && (
                  <span>
                    Open a page using mobx-view-model. Stores appear here as
                    soon as they connect.
                  </span>
                )
              )}
            </div>
          )}
        </div>
        {notice && (
          <div className="notice" role="status">
            {notice}
          </div>
        )}
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Panel />);
