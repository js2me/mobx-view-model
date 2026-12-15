export const inDevTools = !!chrome.devtools?.inspectedWindow;

export type Target = 'devtools' | { tabId: number; documentIds: [string] };
type Select = (target?: Target, error?: string) => void;

function watchDevTools(select: Select) {
  let visible = true;
  const show = () => {
    visible = true;
    select('devtools');
  };
  const hide = () => {
    visible = false;
    select();
  };
  const navigate = () => {
    if (visible) show();
  };
  chrome.devtools.network.onNavigated.addListener(navigate);
  window.addEventListener('view-models-shown', show);
  window.addEventListener('view-models-hidden', hide);
  show();
  return () => {
    chrome.devtools.network.onNavigated.removeListener(navigate);
    window.removeEventListener('view-models-shown', show);
    window.removeEventListener('view-models-hidden', hide);
  };
}

function describeError(reason: unknown) {
  const message = reason instanceof Error ? reason.message : String(reason);
  if (/must request permission/i.test(message))
    return 'Click the MobX View Models extension icon to inspect this tab.';
  if (/cannot access|cannot be scripted/i.test(message))
    return 'Chrome blocks extensions on this page. Open your application and click the MobX View Models icon.';
  return message;
}

export function watchTarget(select: Select) {
  if (inDevTools) return watchDevTools(select);

  let windowId: number | undefined;
  let tabId: number | undefined;
  let documentId: string | undefined;
  let revision = 0;

  async function update() {
    const current = ++revision;
    if (document.hidden) return;
    try {
      const [tab] = await chrome.tabs.query({
        active: true,
        ...(windowId == null ? { currentWindow: true } : { windowId }),
      });
      if (current !== revision || tab?.id == null) return;
      windowId = tab.windowId;
      tabId = tab.id;
      // Chrome also emits loading/complete for history.pushState. Identify the
      // document in the isolated world before starting or replacing a session.
      const [frame] = await chrome.scripting.executeScript({
        target: { tabId },
        injectImmediately: true,
        func: () => null,
      });
      if (current !== revision || frame.documentId === documentId) return;
      documentId = frame.documentId;
      select({ tabId, documentIds: [documentId] });
    } catch (reason) {
      if (current !== revision) return;
      documentId = undefined;
      select(undefined, describeError(reason));
    }
  }

  // Drop any visible rows and pending commands before resolving the new tab.
  function switchTab() {
    tabId = undefined;
    documentId = undefined;
    select();
    void update();
  }
  const activate = (info: chrome.tabs.OnActivatedInfo) => {
    if (windowId == null || info.windowId === windowId) switchTab();
  };
  const navigate = (id: number, change: chrome.tabs.OnUpdatedInfo) => {
    if (tabId === id && change.status) void update();
  };
  const replace = (_added: number, removed: number) => {
    if (removed === tabId) switchTab();
  };
  const grant = (tab: chrome.tabs.Tab) => {
    if (tab.id === tabId) void update();
  };
  chrome.tabs.onActivated.addListener(activate);
  chrome.tabs.onUpdated.addListener(navigate);
  chrome.tabs.onReplaced.addListener(replace);
  chrome.action.onClicked.addListener(grant);
  document.addEventListener('visibilitychange', switchTab);
  void update();
  return () => {
    ++revision;
    chrome.tabs.onActivated.removeListener(activate);
    chrome.tabs.onUpdated.removeListener(navigate);
    chrome.tabs.onReplaced.removeListener(replace);
    chrome.action.onClicked.removeListener(grant);
    document.removeEventListener('visibilitychange', switchTab);
  };
}
