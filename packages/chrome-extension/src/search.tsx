import { Magnifier, Xmark } from '@gravity-ui/icons';
import type { InspectorSnapshot } from 'mobx-view-model-devtools/inspector';
import { useEffect, useRef, useState } from 'react';
import type { Send } from './use-inspector';

export function Search({
  snapshot,
  send,
}: {
  snapshot?: InspectorSnapshot | null;
  send: Send;
}) {
  const [text, setText] = useState(snapshot?.searchText ?? '');
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef<string | undefined>(undefined);
  const suggestions = snapshot?.searchText === text ? snapshot.suggestions : [];
  const visible = open && suggestions.length > 0;
  const current = Math.min(selected, Math.max(0, suggestions.length - 1));
  const suffix = visible ? suggestions[current].suffix : '';

  useEffect(() => {
    if (visible)
      document
        .getElementById(`suggestion-${current}`)
        ?.scrollIntoView({ block: 'nearest' });
  }, [current, visible]);

  useEffect(() => {
    if (
      pending.current !== undefined &&
      snapshot?.searchText !== pending.current
    )
      return;
    pending.current = undefined;
    setText(snapshot?.searchText ?? '');
  }, [snapshot?.searchText]);

  const change = (value: string) => {
    pending.current = value;
    setText(value);
    setOpen(true);
    setSelected(0);
    send({ type: 'search', text: value });
  };
  const choose = (index: number, dismiss: boolean) => {
    pending.current = undefined;
    setSelected(0);
    setOpen(!dismiss);
    send({ type: 'suggest', index });
  };

  return (
    <div className="search">
      <Magnifier />
      <div className="query">
        {suffix && (
          <span className="completion" aria-hidden="true">
            <span>{text}</span>
            {suffix}
          </span>
        )}
        <input
          type="text"
          ref={input}
          placeholder="Search by name, ID or property path"
          aria-label="Search ViewModels and properties"
          role="combobox"
          aria-expanded={visible}
          aria-controls="suggestions"
          aria-activedescendant={visible ? `suggestion-${current}` : undefined}
          value={text}
          onChange={(event) => change(event.target.value)}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              if (visible) setOpen(false);
              else change('');
            } else if (
              visible &&
              (event.key === 'ArrowUp' || event.key === 'ArrowDown') &&
              !event.ctrlKey
            ) {
              const step = event.key === 'ArrowUp' ? -1 : 1;
              setSelected(
                (current + step + suggestions.length) % suggestions.length,
              );
            } else if (
              visible &&
              (event.key === 'Enter' || event.key === 'Tab')
            ) {
              choose(current, event.key === 'Enter');
            } else return;
            event.stopPropagation();
            event.preventDefault();
          }}
        />
      </div>
      {text && (
        <button
          type="button"
          className="icon-button"
          aria-label="Clear search"
          onClick={() => {
            change('');
            input.current?.focus();
          }}
        >
          <Xmark />
        </button>
      )}
      {visible && (
        <div
          id="suggestions"
          role="listbox"
          aria-label="Search suggestions"
          className="floating suggestions"
        >
          {suggestions.map(({ value, owner }, index) => (
            <button
              type="button"
              role="option"
              aria-selected={current === index}
              id={`suggestion-${index}`}
              key={`${owner.key}/${value}`}
              onMouseEnter={() => setSelected(index)}
              onMouseDown={(event) => {
                event.preventDefault();
                choose(index, false);
              }}
            >
              <span>{value}</span>
              <small>{owner.name}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
