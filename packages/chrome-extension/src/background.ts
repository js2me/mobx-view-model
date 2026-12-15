// Keep the panel open if the user grants access to a restricted site by clicking.
chrome.action.onClicked.addListener(({ windowId }) => {
  void chrome.sidePanel.open({ windowId });
});
