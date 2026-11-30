async function configureSidePanelBehavior(): Promise<void> {
  try {
    if (chrome.sidePanel && typeof chrome.sidePanel.setPanelBehavior === 'function') {
      await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
    }
  } catch (err) {
    console.warn('sidePanel.setPanelBehavior is unavailable:', err);
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void configureSidePanelBehavior();
});

chrome.runtime.onStartup.addListener(() => {
  void configureSidePanelBehavior();
});

// Fallback for Chromium derivatives if setPanelBehavior is unsupported or disabled
chrome.action.onClicked.addListener((tab) => {
  void (async () => {
    try {
      if (chrome.sidePanel && typeof chrome.sidePanel.open === 'function' && tab.windowId != null) {
        await chrome.sidePanel.open({ windowId: tab.windowId });
        return;
      }
    } catch {
      // Fall through to opening as an extension tab
    }
    await chrome.tabs.create({ url: chrome.runtime.getURL('sidepanel.html') });
  })();
});
