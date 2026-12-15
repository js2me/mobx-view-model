// Open rather than toggle so a second click can grant activeTab on a new tab.
chrome.action.onClicked.addListener(({ windowId }) => {
  void chrome.sidePanel.open({ windowId });
});
