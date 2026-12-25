import {
  bridgeKey,
  inspectPage,
  type SidePanelSession,
  sidePanelPort,
} from './bridge';

// Keep the panel open if the user grants access to a restricted site by clicking.
chrome.action.onClicked.addListener(({ windowId }) => {
  void chrome.sidePanel.open({ windowId });
});

// Chrome can destroy the side panel before its pagehide handler can send
// a final request. A port disconnect also reaches us in that case.
chrome.runtime.onConnect.addListener((port) => {
  if (
    port.name !== sidePanelPort ||
    port.sender?.url !== chrome.runtime.getURL('panel.html')
  )
    return;

  let session: SidePanelSession | undefined;
  port.onMessage.addListener((message: SidePanelSession) => {
    session ??= message;
  });
  port.onDisconnect.addListener(() => {
    if (!session) return;
    const { tabId, documentId, token } = session;
    // A late disconnect must not suspend the new panel or a new document.
    void chrome.scripting
      .executeScript({
        target: { tabId, documentIds: [documentId] },
        world: 'MAIN',
        func: inspectPage,
        args: [bridgeKey, 'side', token, null],
      })
      .catch(() => {
        // The tab may already have navigated or closed.
      });
  });
});
