import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState } from '../extension/lib/model.js';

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
    assert.deepEqual(store.state,emptyState());
  } finally { globalThis.chrome=oldChrome; }
});
