import { captureTabs, isActive, normalizeUrl } from './model.js';

export function createQueue() {
  let pending = Promise.resolve();
  return operation => {
    const result = pending.then(operation);
    pending = result.catch(() => {});
    return result;
  };
}

export async function saveBrowserTabs({ browser, state, scope = 'window', close = false, settings = {}, persist, openManager = async () => {}, windowId, tabId }) {
  if (!['current', 'window', 'all'].includes(scope)) throw new Error('保存范围无效');
  let rawTabs;
  if (tabId !== undefined && scope === 'current') {
    rawTabs = [await browser.tabs.get(tabId)];
  } else {
    const query = scope === 'all' ? {} : windowId !== undefined ? { windowId } : { lastFocusedWindow: true };
    if (scope === 'current') query.active = true;
    rawTabs = await browser.tabs.query(query);
  }
  const eligible = rawTabs.filter(tab => /^https?:\/\//i.test(tab.url || '') && !tab.incognito && (settings.includePinned || !tab.pinned));
  // Keep an immutable snapshot: pages can navigate while storage is being written.
  const snapshots = eligible.map(tab => ({ ...tab }));
  const result = captureTabs(state, snapshots, { deviceId: settings.deviceId, deviceName: settings.deviceName });
  if (!result.saved) throw new Error('没有可保存的网页。默认跳过固定标签、无痕窗口和浏览器内部页面。');
  const savedRecords = new Map(result.state.tabs.map(tab => [tab.id, tab]));
  if (snapshots.some(tab => !isActive(savedRecords.get(normalizeUrl(tab.url))))) {
    throw new Error('设备时间可能不同步，重新保存的记录仍处于删除状态。已保留所有标签，请校准设备时间后重试。');
  }
  await persist(result.state);
  let closed = 0;
  let failedToClose = 0;
  if (close) {
    // Keep the window alive before removing its final web page.
    await openManager(snapshots[0]?.windowId);
    for (const snapshot of snapshots) {
      let current;
      try { current = await browser.tabs.get(snapshot.id); } catch { continue; }
      if (current.url !== snapshot.url || (current.pendingUrl && current.pendingUrl !== snapshot.url) || current.incognito || (!settings.includePinned && current.pinned)) continue;
      try {
        await browser.tabs.remove(snapshot.id);
        closed++;
      } catch { failedToClose++; }
    }
  }
  return { ...result, closed, failedToClose, skipped: rawTabs.length - snapshots.length };
}

export async function restoreTabs(browser, state, { ids, groupId } = {}) {
  if (!groupId && !Array.isArray(ids)) throw new Error('请选择要恢复的页面');
  const chosen = ids ? new Set(ids) : null;
  const tabs = state.tabs.filter(tab => isActive(tab) && (chosen ? chosen.has(tab.id) : tab.groupId === groupId));
  let restored = 0;
  let failed = 0;
  for (const tab of tabs) {
    try { await browser.tabs.create({ url: tab.url, active: false }); restored++; } catch { failed++; }
  }
  return { restored, failed };
}
