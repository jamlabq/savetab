import test from 'node:test';
import assert from 'node:assert/strict';
import { deviceKey, deviceName, deviceSources, legacyDeviceNames } from '../extension/lib/devices.js';

const earlier = '2026-12-17T01:00:00.000Z';
const later = '2026-12-17T02:00:00.000Z';

function stateWithDevices() {
  return {
    devices: [
      { id: 'device-b', name: '工作电脑', updatedAt: later },
      { id: 'device-a', name: '工作电脑', updatedAt: later },
      { id: 'device-c', name: '家用电脑', updatedAt: later }
    ],
    groups: [
      { id: 'group-legacy', deviceName: '已删除设备' },
      { id: 'group-device', deviceId: 'device-c', deviceName: '家用电脑' }
    ],
    tabs: [
      {
        id: 'https://example.com/a',
        deletedAt: null,
        saves: [
          { id: 'save-b', at: later, deviceId: 'device-b', deviceName: '旧电脑名' },
          { id: 'save-legacy', at: later, deviceName: '旧名称' }
        ]
      },
      {
        id: 'https://example.com/deleted',
        deletedAt: later,
        deviceName: '已删除设备',
        saves: [{ id: 'save-deleted', at: earlier, deviceName: '已删除记录' }]
      },
      {
        id: 'https://example.com/b',
        deletedAt: null,
        saves: [{ id: 'save-a', at: earlier, deviceId: 'device-a', deviceName: '旧电脑名' }]
      }
    ]
  };
}

test('device keys identify stable devices separately and legacy records by name', () => {
  assert.equal(deviceKey({ deviceId: 'device-a', deviceName: '旧名称' }), 'device:device-a');
  assert.equal(deviceKey({ deviceId: 'device-b', deviceName: '旧名称' }), 'device:device-b');
  assert.equal(deviceKey({ deviceName: '旧名称' }), 'legacy:旧名称');
  assert.equal(deviceKey({ id: 'device-c', name: '家用电脑' }), 'device:device-c');
  assert.equal(deviceKey({ key: 'device:device-a', name: '工作电脑' }), 'device:device-a');
});

test('device names resolve the registry name while preserving legacy snapshots', () => {
  const state = stateWithDevices();
  assert.equal(deviceName(state, state.tabs[0].saves[0]), '工作电脑');
  assert.equal(deviceName(state, state.tabs[0].saves[1]), '旧名称');
});

test('device sources keep same-name identities separate with stable labels and order', () => {
  const state = stateWithDevices();
  const sources = deviceSources(state);
  assert.deepEqual(sources, [
    { key: 'device:device-a', name: '工作电脑', label: '工作电脑（1）' },
    { key: 'device:device-b', name: '工作电脑', label: '工作电脑（2）' },
    { key: 'legacy:旧名称', name: '旧名称', label: '旧名称' }
  ]);

  const reversed = structuredClone(state);
  reversed.tabs.reverse();
  reversed.tabs[0].saves.reverse();
  assert.deepEqual(deviceSources(reversed), sources);
});

test('legacy names include unassigned names from records retained in the state', () => {
  assert.deepEqual(legacyDeviceNames(stateWithDevices()), ['旧名称', '已删除记录', '已删除设备']);
});
