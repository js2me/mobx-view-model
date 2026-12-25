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
  function dispose() {
    chrome.devtools.network.onNavigated.removeListener(navigate);
    window.removeEventListener('view-models-shown', show);
    window.removeEventListener('view-models-hidden', hide);
  }
  return { dispose, retry: navigate };
}

const limitedAccess =
  'In Chrome’s Extensions menu, change Site access for MobX View Models to allow this site.';
const restrictedPage =
  'Chrome blocks extensions on this page. Switch to a web application to resume inspection.';

function describeError(reason: unknown) {
  const message = reason instanceof Error ? reason.message : String(reason);
  if (/must request permission/i.test(message)) return limitedAccess;
  if (/cannot access|cannot be scripted/i.test(message)) return restrictedPage;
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
      // Chrome hides the URL without site access and can leave executeScript
      // pending indefinitely when the user has selected "On click".
      if (!tab.url && !tab.pendingUrl) {
        const allSites = await chrome.permissions.contains({
          origins: chrome.runtime.getManifest().host_permissions,
        });
        if (current !== revision) return;
        documentId = undefined;
        select(undefined, allSites ? restrictedPage : limitedAccess);
        return;
      }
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
  const accessChanged = (permissions: chrome.permissions.Permissions) => {
    if (permissions.origins?.length) void update();
  };
  chrome.tabs.onActivated.addListener(activate);
  chrome.tabs.onUpdated.addListener(navigate);
  chrome.tabs.onReplaced.addListener(replace);
  chrome.action.onClicked.addListener(grant);
  chrome.permissions.onAdded.addListener(accessChanged);
  chrome.permissions.onRemoved.addListener(accessChanged);
  document.addEventListener('visibilitychange', switchTab);
  void update();
  function dispose() {
    ++revision;
    chrome.tabs.onActivated.removeListener(activate);
    chrome.tabs.onUpdated.removeListener(navigate);
    chrome.tabs.onReplaced.removeListener(replace);
    chrome.action.onClicked.removeListener(grant);
    chrome.permissions.onAdded.removeListener(accessChanged);
    chrome.permissions.onRemoved.removeListener(accessChanged);
    document.removeEventListener('visibilitychange', switchTab);
  }
  return { dispose, retry: update };
}
