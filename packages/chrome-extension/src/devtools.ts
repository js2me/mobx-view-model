chrome.devtools.panels.create(
  'View Models',
  'icon.png',
  'panel.html?devtools',
  (panel) => {
    let content: Window | undefined;
    panel.onShown.addListener((win) => {
      content = win;
      content.dispatchEvent(new Event('view-models-shown'));
    });
    panel.onHidden.addListener(() => {
      content?.dispatchEvent(new Event('view-models-hidden'));
    });
  },
);
