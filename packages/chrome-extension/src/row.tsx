import {
  ArrowsRotateRight,
  BroomMotion,
  CaretDown,
  CaretRight,
  Check,
  Copy,
  Cube,
  CurlyBrackets,
  Database,
  Eye,
  EyeSlash,
  FileArrowRightOut,
  Gear,
  Pencil,
  Play,
  ToggleOn,
  Xmark,
} from '@gravity-ui/icons';
import type {
  InspectorOperation,
  InspectorRow,
} from 'mobx-view-model-devtools/inspector';
import { useLayoutEffect, useRef } from 'react';
import { ROW_HEIGHT, type Send } from './use-inspector';

const icons = {
  save: FileArrowRightOut,
  refresh: ArrowsRotateRight,
  forceUpdate: ArrowsRotateRight,
  edit: Pencil,
  toggle: ToggleOn,
  call: Play,
  apply: Check,
  submitCall: Play,
  cancel: Xmark,
  watch: Eye,
  copy: Copy,
  clearHistory: BroomMotion,
};

interface RowProps {
  row: InspectorRow;
  send: Send;
  highlight: boolean;
  sticky?: boolean;
}

export function Row({ row, send, highlight, sticky }: RowProps) {
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const previous = useRef(row);
  const { editor, kind, expanded, expandable } = row;
  const group = kind === 'vm' || kind === 'extras' || kind === 'store';
  const Arrow = expanded ? CaretDown : CaretRight;
  const act = (action: InspectorOperation['id'] | 'expand') => {
    send({
      type: 'row',
      id: row.id,
      index: row.index,
      action,
      content: input.current?.value,
    });
  };
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = row;
    if (
      highlight &&
      kind === 'property' &&
      before.value !== row.value &&
      before.expanded === expanded &&
      !editor &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      root.current?.animate(
        [
          { backgroundColor: 'var(--flash)' },
          { backgroundColor: 'transparent' },
        ],
        900,
      );
  }, [row, editor, expanded, highlight, kind]);

  return (
    <div
      ref={root}
      className="row"
      data-kind={kind}
      data-label={row.label}
      data-match={row.matches}
      data-editing={!!editor}
      style={{
        height: ROW_HEIGHT,
        top: sticky ? 0 : row.index * ROW_HEIGHT,
        paddingLeft: sticky ? 6 : `min(30%, ${6 + row.depth * 16}px)`,
      }}
    >
      <button
        type="button"
        className="row-content"
        aria-expanded={expandable ? expanded : undefined}
        title={[row.label, row.value].filter(Boolean).join(' ')}
        onClick={() => {
          if (expandable) act('expand');
        }}
        onDoubleClick={() => {
          if (!expandable && row.operations.some(({ id }) => id === 'edit'))
            act('edit');
        }}
      >
        <span className="arrow">{expandable && <Arrow />}</span>
        {kind === 'vm' && <Cube />}
        {kind === 'store' && <Database />}
        {kind === 'extras' && <CurlyBrackets />}
        {kind === 'group' && <Gear />}
        <span className="label">{row.label}</span>
        {!group && row.value !== undefined && !row.label.endsWith('⇒') && (
          <span className="colon">:</span>
        )}
        {!editor && row.value !== undefined && (
          <span className="value" data-type={row.valueType}>
            {row.value}
          </span>
        )}
        {!editor && row.overrideDescription && (
          <span className="override-label" title={row.overrideDescription}>
            (overridden)
          </span>
        )}
      </button>
      {editor && (
        <input
          className="editor"
          ref={input}
          autoFocus
          aria-label={
            editor.isFunctionCall ? 'Function arguments' : 'Edit value'
          }
          defaultValue={editor.content}
          placeholder={
            editor.isFunctionCall ? 'Arguments separated by commas' : 'Value'
          }
          onFocus={(event) => event.target.select()}
          onKeyDown={(event) => {
            if (event.key === 'Enter')
              act(editor.isFunctionCall ? 'submitCall' : 'apply');
            if (event.key === 'Escape') act('cancel');
            event.stopPropagation();
          }}
        />
      )}
      <div className="row-actions">
        {row.operations.map(({ id, title, active }) => {
          const Icon = id === 'watch' && active ? EyeSlash : icons[id];
          return (
            <button
              type="button"
              key={id}
              className="icon-button"
              title={title}
              aria-label={title}
              data-active={active}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => act(id)}
            >
              <Icon />
            </button>
          );
        })}
      </div>
    </div>
  );
}
