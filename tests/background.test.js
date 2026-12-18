import test from 'node:test';
import assert from 'node:assert/strict';
import { captureTabs, emptyState } from '../extension/lib/model.js';

test('a revoked WebDAV permission records an error instead of leaving a stale success status', async () => {
  let listener;
  const event = () => ({ addListener() {} });
  const store = {
    state: emptyState(),
    settings: { deviceName:'A', webdav:{url:'https://dav.example.com/SaveTab/',username:'user',password:'secret'},autoSync:false },
    syncStatus: { phase:'success',lastSyncedAt:'2026-12-17T01:00:00.000Z',error:'' }
  };
  const oldChrome=globalThis.chrome;
  globalThis.chrome={
    runtime:{id:'test-extension',onMessage:{addListener(callback){listener=callback;}},onInstalled:event(),onStartup:event()},
    storage:{local:{get:async()=>structuredClone(store),set:async value=>Object.assign(store,structuredClone(value))}},
    permissions:{contains:async()=>false},
    contextMenus:{onClicked:event()},commands:{onCommand:event()},alarms:{onAlarm:event()}
  };
  try {
    await import('../extension/background.js');
    const result=await new Promise(resolve=>listener({type:'sync'},{id:'test-extension'},resolve));
    assert.equal(result.ok,false);
    assert.match(result.error,/授权/);
    assert.equal(store.syncStatus.phase,'error');
    assert.match(store.syncStatus.error,/授权/);
    assert.equal(store.syncStatus.lastSyncedAt,'2026-12-17T01:00:00.000Z');
    assert.deepEqual(store.state.groups, []);
    assert.deepEqual(store.state.tabs, []);
    assert.equal(store.state.devices.length, 1);
    assert.equal(store.state.devices[0].name, 'A');
  } finally { globalThis.chrome=oldChrome; }
});

test('renaming this device keeps its previous saves under the same stable identity', async () => {
  let listener;
  const event = () => ({ addListener() {} });
  const oldState = captureTabs(emptyState(), [{ url: 'https://example.com/old' }], {
    at: '2026-12-17T01:00:00.000Z',
    deviceName: '旧工作电脑',
    groupId: 'old-group',
    groupTitle: '旧收藏'
  }).state;
  const store = {
    state: oldState,
    settings: { deviceName: '旧工作电脑', deviceId: 'device-work', webdav: { url: '', username: '', password: '' }, autoSync: false, includePinned: false },
    syncStatus: { phase: 'idle', lastSyncedAt: null, error: '' }
  };
  const oldChrome = globalThis.chrome;
  globalThis.chrome = {
    runtime: { id: 'rename-test-extension', onMessage: { addListener(callback) { listener = callback; } }, onInstalled: event(), onStartup: event() },
    storage: { local: { get: async () => structuredClone(store), set: async value => Object.assign(store, structuredClone(value)) } },
    alarms: { clear: async () => {}, create: async () => {}, onAlarm: event() },
    contextMenus: { onClicked: event(), removeAll: async () => {}, create: () => {} },
    commands: { onCommand: event() },
  };
  try {
    await import(`../extension/background.js?rename=${Date.now()}`);
    const result = await new Promise(resolve => listener({
      type: 'settings-save',
      settings: { deviceName: '新工作电脑', webdav: { url: '', username: '', password: '' }, autoSync: false, includePinned: false, legacyDeviceNames: ['旧工作电脑'] }
    }, { id: 'rename-test-extension' }, resolve));
    assert.equal(result.ok, true, result.error);
    assert.equal(store.settings.deviceId, 'device-work');
    assert.equal(store.settings.deviceName, '新工作电脑');
    assert.equal(store.state.tabs[0].saves[0].deviceId, 'device-work');
    assert.equal(store.state.groups[0].deviceId, 'device-work');
    assert.equal(store.state.tabs[0].saves[0].deviceName, '旧工作电脑');
  } finally { globalThis.chrome = oldChrome; }
});

test('repeated text imports reuse one stable group for the current device', async () => {
  let listener;
  const event = () => ({ addListener() {} });
  const store = {
    state: emptyState(),
    settings: { deviceName: '工作电脑', deviceId: 'device-work', webdav: { url: '', username: '', password: '' }, autoSync: false, includePinned: false },
    syncStatus: { phase: 'idle', lastSyncedAt: null, error: '' }
  };
  const oldChrome = globalThis.chrome;
  globalThis.chrome = {
    runtime: { id: 'import-test-extension', onMessage: { addListener(callback) { listener = callback; } }, onInstalled: event(), onStartup: event() },
    storage: { local: { get: async () => structuredClone(store), set: async value => Object.assign(store, structuredClone(value)) } },
    alarms: { clear: async () => {}, create: async () => {}, onAlarm: event() },
    contextMenus: { onClicked: event(), removeAll: async () => {}, create: () => {} },
    commands: { onCommand: event() }
  };

  try {
    await import(`../extension/background.js?stable-import=${Date.now()}`);
    const send = message => new Promise(resolve => listener(message, { id: 'import-test-extension' }, resolve));
    const first = await send({ type: 'import', text: 'https://example.com/one | 第一篇' });
    const second = await send({ type: 'import', text: 'https://example.com/two | 第二篇' });
    assert.equal(first.ok, true, first.error);
    assert.equal(second.ok, true, second.error);
    const importedGroups = store.state.groups.filter(group => group.id === 'import:device-work');
    assert.equal(importedGroups.length, 1);
    assert.equal(importedGroups[0].title, '导入内容 · 工作电脑');
    assert.equal(store.state.tabs.every(tab => tab.groupId === 'import:device-work'), true);
  } finally { globalThis.chrome = oldChrome; }
});
