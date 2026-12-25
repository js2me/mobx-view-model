import type {
  InspectorCommand,
  InspectorDisplay,
  InspectorSnapshot,
} from 'mobx-view-model-devtools/inspector';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Connection } from './connection';
import { watchTarget } from './target';

export const ROW_HEIGHT = 24;
export type Send = (command?: InspectorCommand, sourceId?: number) => void;

function visibleRange(element: HTMLDivElement | null) {
  return {
    start: Math.floor((element?.scrollTop ?? 0) / ROW_HEIGHT),
    count: Math.ceil((element?.clientHeight || 600) / ROW_HEIGHT) + 1,
  };
}

export function useInspector(display: InspectorDisplay) {
  const viewport = useRef<HTMLDivElement>(null);
  const settings = useRef(display);
  const dispatch = useRef<Send | undefined>(undefined);
  const send: Send = useCallback(
    (command, sourceId) => dispatch.current?.(command, sourceId),
    [],
  );
  const [snapshot, setSnapshot] = useState<InspectorSnapshot | null>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(''), 4500);
    return () => clearTimeout(timeout);
  }, [notice]);

  useEffect(() => {
    let connection: Connection | undefined;
    let activeSource: number | undefined;
    let timer: number | undefined;
    let pending = false;
    let dirty = false;
    const queue: InspectorCommand[] = [];

    function accept(
      result: InspectorSnapshot | null,
      command?: InspectorCommand,
    ) {
      setError('');
      setSnapshot(result);
      activeSource = result?.sourceId;
      const message = result?.notifications.at(-1);
      if (message) setNotice(message);
      if (
        command?.type === 'row' &&
        command.action === 'copy' &&
        result?.copyText != null
      ) {
        const client = connection;
        void client?.copy(result.copyText).then(
          () => client === connection && setNotice('Copied to clipboard'),
          () =>
            client === connection &&
            setNotice('Could not write to the clipboard'),
        );
      }
    }

    function schedule(delay: number) {
      pending = false;
      if (dirty || queue.length) void read();
      else timer = window.setTimeout(read, delay);
    }

    // Serialize mutations and coalesce scroll, resize and polling requests.
    async function read() {
      const client = connection;
      if (!client || pending) return;
      clearTimeout(timer);
      pending = true;
      dirty = false;
      const command = queue.shift();
      const sourceId = activeSource;
      let delay = 800;
      try {
        const result = await client.read({
          command,
          sourceId,
          ...visibleRange(viewport.current),
          display: settings.current,
        });
        if (client !== connection || sourceId !== activeSource) return;
        if (result) delay = command?.type === 'search' ? 170 : 300;
        accept(result, command);
      } catch (reason) {
        if (client !== connection) return;
        queue.length = 0;
        setSnapshot(null);
        setError(reason instanceof Error ? reason.message : String(reason));
      } finally {
        if (client === connection) schedule(delay);
      }
    }

    dispatch.current = (command, sourceId) => {
      if (!connection) {
        if (command?.type === 'refresh') void watcher.retry();
        return;
      }
      if (sourceId !== undefined && sourceId !== activeSource) {
        queue.length = 0;
        activeSource = sourceId;
      }
      if (command && activeSource !== undefined) {
        if (command.type === 'search' && queue.at(-1)?.type === 'search')
          queue.pop();
        queue.push(command);
      }
      dirty = true;
      void read();
    };
    function stop() {
      clearTimeout(timer);
      queue.length = 0;
      pending = false;
      connection?.close();
      connection = undefined;
    }
    const watcher = watchTarget((target, message) => {
      stop();
      activeSource = undefined;
      setSnapshot(undefined);
      setNotice('');
      setError(message ?? '');
      if (target === undefined) return;
      connection = new Connection(target);
      void read();
    });
    const resize = new ResizeObserver(() => send());
    if (viewport.current) resize.observe(viewport.current);
    window.addEventListener('pagehide', stop);
    return () => {
      watcher.dispose();
      stop();
      resize.disconnect();
      window.removeEventListener('pagehide', stop);
      dispatch.current = undefined;
    };
  }, [send]);

  useEffect(() => {
    if (settings.current === display) return;
    settings.current = display;
    send();
  }, [display, send]);

  useLayoutEffect(() => {
    if (viewport.current && snapshot?.scrollTo != null)
      viewport.current.scrollTop = snapshot.scrollTo * ROW_HEIGHT;
  }, [snapshot]);

  return { viewport, snapshot, error, send, notice };
}
