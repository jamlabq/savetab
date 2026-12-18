import { emptyState, validateState, mergeStates, deleteTabs, deleteGroup, renameGroup, isActive, migrateDeviceState } from './lib/model.js';
import { createQueue, saveBrowserTabs, restoreTabs } from './lib/browser.js';
import { importData } from './lib/import.js';
import { resolveWebDavUrl, syncWebDav } from './lib/webdav.js';

const queue = createQueue();
const defaults = { deviceName: '我的设备', deviceId: '', webdav: { url: '', username: '', password: '' }, autoSync: false, includePinned: false };

function newDeviceId() {
  return `device-${crypto.randomUUID()}`;
}

async function load() {
  const stored = await chrome.storage.local.get(['state', 'settings', 'syncStatus']);
  let state = stored.state ? validateState(stored.state) : emptyState();
  let settings = { ...defaults, ...stored.settings, webdav: { ...defaults.webdav, ...stored.settings?.webdav } };
  if (!settings.deviceId) {
    settings = { ...settings, deviceId: newDeviceId() };
    state = migrateDeviceState(state, { deviceId: settings.deviceId, deviceName: settings.deviceName, legacyDeviceNames: [settings.deviceName] });
    await chrome.storage.local.set({ state, settings });
  } else if (!state.devices.some(device => device.id === settings.deviceId)) {
    state = migrateDeviceState(state, { deviceId: settings.deviceId, deviceName: settings.deviceName, legacyDeviceNames: [] });
    await chrome.storage.local.set({ state });
  }
  return {
    state,
    settings,
    syncStatus: stored.syncStatus || { phase: 'idle', lastSyncedAt: null, error: '' }
  };
}

async function updateBadge(state) {
  const count = state.tabs.filter(isActive).length;
  await chrome.action.setBadgeText({ text: count ? String(count > 999 ? '999+' : count) : '' });
  await chrome.action.setBadgeBackgroundColor({ color: '#147d70' });
}

async function persist(state) {
  await chrome.storage.local.set({ state: validateState(state) });
  await updateBadge(state).catch(() => {});
}

async function openManager(windowId, hash = '') {
  const url = chrome.runtime.getURL('manage.html');
  const tabs = await chrome.tabs.query({});
  const existing = tabs.find(tab => tab.url?.split('#')[0] === url && (windowId === undefined || tab.windowId === windowId));
  if (existing) {
    await chrome.tabs.update(existing.id, { active: true, ...(hash ? { url: `${url}${hash}` } : {}) });
    await chrome.windows.update(existing.windowId, { focused: true });
    return;
  }
  const properties = { url: `${url}${hash}` };
  if (windowId !== undefined) properties.windowId = windowId;
  await chrome.tabs.create(properties);
}

async function scheduleSync(settings) {
  await chrome.alarms.clear('savetab-periodic');
  if (settings.autoSync && settings.webdav.url) await chrome.alarms.create('savetab-periodic', { periodInMinutes: 5 });
  if (!settings.autoSync || !settings.webdav.url) await chrome.alarms.clear('savetab-pending');
}

async function markChanged(settings) {
  if (settings.autoSync && settings.webdav.url) await chrome.alarms.create('savetab-pending', { delayInMinutes: 0.5 });
}

async function synchronize(data) {
  await chrome.storage.local.set({ syncStatus: { ...data.syncStatus, phase: 'syncing', error: '' } });
  try {
    if (!data.settings.webdav.url) throw new Error('请先在设置中配置 WebDAV');
    const target = new URL(resolveWebDavUrl(data.settings.webdav.url));
    if (!await chrome.permissions.contains({ origins: [`${target.origin}/*`] })) throw new Error('尚未授权 WebDAV 站点，请在设置中重新保存并授权');
    const result = await syncWebDav(data.settings.webdav, data.state, { merge: mergeStates, validate: validateState });
    await persist(result.state);
    const syncStatus = { phase: 'success', lastSyncedAt: new Date().toISOString(), error: '' };
    await chrome.storage.local.set({ syncStatus });
    return { state: result.state, syncStatus };
  } catch (error) {
    await chrome.storage.local.set({ syncStatus: { ...data.syncStatus, phase: 'error', error: error.message || '同步失败' } });
    throw error;
  }
}

async function saveSettings(input, previous) {
  if (typeof input?.deviceName !== 'string' || !input.deviceName.trim()) throw new Error('请输入设备名称');
  const webdav = { url: String(input.webdav?.url || '').trim(), username: String(input.webdav?.username || ''), password: String(input.webdav?.password || '') };
  if (webdav.url) resolveWebDavUrl(webdav.url);
  const deviceName = input.deviceName.trim().slice(0, 80);
  const deviceId = previous.settings.deviceId || newDeviceId();
  const state = migrateDeviceState(previous.state, {
    deviceId,
    deviceName,
    legacyDeviceNames: Array.isArray(input.legacyDeviceNames) ? input.legacyDeviceNames : [],
  });
  const settings = { deviceName, deviceId, webdav, autoSync: Boolean(input.autoSync), includePinned: Boolean(input.includePinned) };
  const changedEndpoint = JSON.stringify(webdav) !== JSON.stringify(previous.settings.webdav);
  const syncStatus = changedEndpoint ? { phase: 'idle', lastSyncedAt: null, error: '' } : previous.syncStatus;
  await chrome.storage.local.set({ state, settings, syncStatus });
  await scheduleSync(settings);
  await markChanged(settings);
  return { state, settings, syncStatus };
}

async function handle(message) {
  const data = await load();
  switch (message.type) {
    case 'get-state': return data;
    case 'open-manager': await openManager(undefined, message.settings ? '#settings' : ''); return {};
    case 'capture': {
      const result = await saveBrowserTabs({ browser: chrome, state: data.state, scope: message.scope, close: Boolean(message.close), settings: data.settings, persist, openManager, windowId: message.windowId, tabId: message.tabId });
      await markChanged(data.settings);
      return { saved: result.saved, added: result.added, duplicates: result.duplicates, closed: result.closed, skipped: result.skipped, failedToClose: result.failedToClose };
    }
    case 'settings-save': return saveSettings(message.settings, data);
    case 'sync': return synchronize(data);
    case 'restore': return restoreTabs(chrome, data.state, { ids: message.ids, groupId: message.groupId });
    case 'delete-tabs': {
      if (!Array.isArray(message.ids)) throw new Error('标签选择无效');
      const state = deleteTabs(data.state, message.ids);
      await persist(state); await markChanged(data.settings); return { state };
    }
    case 'delete-group': {
      const state = deleteGroup(data.state, message.groupId);
      await persist(state); await markChanged(data.settings); return { state };
    }
    case 'rename-group': {
      const state = renameGroup(data.state, message.groupId, message.title);
      await persist(state); await markChanged(data.settings); return { state };
    }
    case 'import': {
      if (typeof message.text !== 'string' || message.text.length > 20_000_000) throw new Error('导入文件为空或超过 20 MB');
      const trimmed = message.text.trim();
      const isJson = trimmed.startsWith('{');
      const importGroupId = `import:${data.settings.deviceId}`;
      const existingImportGroup = data.state.groups.find(group => group.id === importGroupId);
      const imported = importData(message.text, {
        deviceId: data.settings.deviceId,
        deviceName: data.settings.deviceName,
        ...(isJson ? {} : {
          groupId: importGroupId,
          groupTitle: existingImportGroup?.title || `导入内容 · ${data.settings.deviceName}`
        })
      });
      const state = mergeStates(data.state, imported);
      await persist(state); await markChanged(data.settings);
      return { state, imported: imported.tabs.filter(isActive).length };
    }
    default: throw new Error('未知操作');
  }
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !message || typeof message.type !== 'string') return false;
  queue(() => handle(message)).then(data => reply({ ok: true, data }), error => reply({ ok: false, error: error.message || '操作失败' }));
  return true;
});

async function reportTask(task) {
  try { await queue(task); }
  catch (error) {
    await chrome.action.setBadgeText({ text: '!' });
    await chrome.action.setBadgeBackgroundColor({ color: '#c24b3a' });
    await chrome.action.setTitle({ title: `SaveTab：${error.message || '操作失败'}` });
  }
}

chrome.runtime.onInstalled.addListener(details => {
  void reportTask(async () => {
    await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
    await chrome.contextMenus.removeAll();
    for (const [id, title] of [['current', '保存当前页面到 SaveTab'], ['window', '保存并收起当前窗口'], ['manager', '打开 SaveTab']]) chrome.contextMenus.create({ id, title, contexts: ['page', 'action'] });
    const data = await load();
    if (!data.settings.deviceName || data.settings.deviceName === defaults.deviceName) {
      data.settings.deviceName = `我的设备 ${crypto.randomUUID().slice(0, 4)}`;
      data.state = migrateDeviceState(data.state, { deviceId: data.settings.deviceId, deviceName: data.settings.deviceName, legacyDeviceNames: [] });
      await chrome.storage.local.set({ state: data.state, settings: data.settings });
    }
    await scheduleSync(data.settings); await updateBadge(data.state);
    if (details.reason === 'install') await openManager();
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  void reportTask(() => info.menuItemId === 'manager' ? openManager(tab?.windowId) : handle({ type: 'capture', scope: info.menuItemId, close: info.menuItemId === 'window', windowId: tab?.windowId, tabId: tab?.id }));
});
chrome.commands.onCommand.addListener(command => {
  void reportTask(() => command === 'open-manager' ? openManager() : handle({ type: 'capture', scope: 'window', close: true }));
});
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name.startsWith('savetab-')) void reportTask(async () => {
    const data = await load();
    if (data.settings.autoSync && data.settings.webdav.url) await synchronize(data);
  });
});
chrome.runtime.onStartup.addListener(() => {
  void reportTask(async () => {
    const data = await load();
    await scheduleSync(data.settings); await updateBadge(data.state); await markChanged(data.settings);
  });
});
