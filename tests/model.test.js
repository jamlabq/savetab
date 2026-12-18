import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { emptyState, normalizeUrl, captureTabs, mergeStates, deleteTabs, deleteGroup, renameGroup, isActive, validateState, migrateDeviceState } from '../extension/lib/model.js';
import { importData } from '../extension/lib/import.js';

const earlier = '2026-12-17T01:00:00.000Z';
const later = '2026-12-17T02:00:00.000Z';
function save(state, url = 'https://example.com/a', at = earlier, deviceName = '电脑 A', groupId = 'group-a') {
  return captureTabs(state, [{ url, title: '阅读资料' }], { at, deviceName, groupId, groupTitle: '资料' }).state;
}

test('URL normalization strips only known tracking and preserves business parameters, order and fragments', () => {
  assert.equal(normalizeUrl('https://EXAMPLE.com:443/a?b=2&utm_source=x&a=1&FBCLID=t#chapter'), 'https://example.com/a?b=2&a=1#chapter');
  assert.notEqual(normalizeUrl('https://example.com/a?p=1'), normalizeUrl('https://example.com/a?p=2'));
  assert.notEqual(normalizeUrl('https://example.com/a#one'), normalizeUrl('https://example.com/a#two'));
  for (const url of ['chrome://settings', 'javascript:alert(1)', 'ftp://example.com/file', 'not a url']) assert.throws(() => normalizeUrl(url));
});

test('file URLs normalize for stored data but ordinary browser capture still skips them', () => {
  const fileUrl = 'file:///C:/Docs/%E6%8A%A5%E5%91%8A.pdf';
  assert.equal(normalizeUrl(fileUrl), fileUrl);
  assert.equal(captureTabs(emptyState(), [{ url: fileUrl, title: '报告.pdf' }], { at: earlier }).saved, 0);
});

test('browser capture keeps a safe favicon URL for later management-page rendering', () => {
  const state = captureTabs(emptyState(), [{
    url: 'https://example.com/with-icon',
    title: '有图标的页面',
    favIconUrl: 'https://example.com/favicon.svg'
  }], { at: earlier, deviceName: '电脑 A' }).state;
  assert.equal(state.tabs[0].faviconUrl, 'https://example.com/favicon.svg');
  assert.throws(() => validateState({ ...state, tabs: [{ ...state.tabs[0], faviconUrl: 'javascript:alert(1)' }] }));
});

test('a repeated URL is one record with full save history and the new group', () => {
  const first = save(emptyState());
  const result = captureTabs(first, [{ url: 'https://example.com/a?utm_source=x', title: '新标题' }], { at: later, deviceName: '电脑 B', groupId: 'group-b' });
  assert.equal(result.added, 0);
  assert.equal(result.duplicates, 1);
  assert.equal(result.saved, 1);
  assert.equal(result.state.tabs.length, 1);
  assert.equal(result.state.tabs[0].saves.length, 2);
  assert.equal(result.state.tabs[0].title, '新标题');
  assert.equal(result.state.tabs[0].groupId, 'group-b');
  assert.equal(first.tabs[0].saves.length, 1, 'input stays immutable');
});

test('duplicate URLs in a single capture create one event and invalid pages are skipped', () => {
  const result = captureTabs(emptyState(), [{url:'https://example.com'}, {url:'https://example.com/?utm_medium=x'}, {url:'chrome://newtab'}], {at:earlier,deviceName:'A'});
  assert.equal(result.saved, 1);
  assert.equal(result.state.tabs[0].saves.length, 1);
  assert.equal(captureTabs(emptyState(), [], {at:earlier}).state.groups.length, 0);
});

test('offline merges are commutative, associative, idempotent and preserve both devices', () => {
  const a = save(emptyState());
  const b = save(emptyState(), 'https://example.com/a', later, '电脑 B', 'group-b');
  const c = save(emptyState(), 'https://another.example/', later, '电脑 C', 'group-c');
  assert.deepEqual(mergeStates(a, b), mergeStates(b, a));
  assert.deepEqual(mergeStates(a, a), a);
  assert.deepEqual(mergeStates(mergeStates(a,b),c), mergeStates(a,mergeStates(b,c)));
  assert.equal(mergeStates(a,b).tabs[0].saves.length, 2);
});

test('deletion propagates to an old offline device, while a deliberate later save revives the URL', () => {
  const old = save(emptyState());
  const deleted = deleteTabs(old, [old.tabs[0].id], later);
  assert.equal(isActive(mergeStates(deleted, old).tabs[0]), false);
  const revived = save(deleted, 'https://example.com/a', '2026-12-17T03:00:00.000Z', '电脑 B', 'group-b');
  assert.equal(isActive(mergeStates(old, revived).tabs[0]), true);
  assert.equal(revived.tabs[0].saves.length, 2);
  assert.equal(isActive(deleteTabs(old, [old.tabs[0].id], earlier).tabs[0]), false);
});

test('group renaming and deletion survive merges without removing unrelated groups', () => {
  let state = save(emptyState());
  state = save(state, 'https://another.example/', earlier, 'B', 'group-b');
  state = renameGroup(state, 'group-a', '新的名称', later);
  assert.equal(state.groups.find(g=>g.id==='group-a').title, '新的名称');
  const result = deleteGroup(state, 'group-a', later);
  assert.equal(result.tabs.filter(isActive).length, 1);
  assert.equal(result.tabs.filter(isActive)[0].groupId, 'group-b');
});

test('schema validation rejects unknown versions, executable URLs and malformed histories', () => {
  const good = save(emptyState());
  assert.deepEqual(validateState(JSON.parse(JSON.stringify(good))), good);
  assert.throws(()=>validateState({...good,schemaVersion:2}), /版本/);
  assert.throws(()=>validateState({...good,tabs:[{...good.tabs[0],url:'javascript:alert(1)'}]}));
  assert.throws(()=>validateState({...good,tabs:[{...good.tabs[0],saves:[]}]}));
  assert.throws(()=>validateState({...good,tabs:[{...good.tabs[0],groupId:'missing'}]}));
  assert.throws(()=>validateState({...good,groups:[{...good.groups[0],createdAt:'bad-date'}]}));
});

test('JSON and OneTab text import preserve dates and reject an invalid document atomically', () => {
  const good = save(emptyState());
  assert.deepEqual(importData(JSON.stringify(good)), good);
  const imported = importData('https://example.com/a | 文章 A\n\nhttps://example.com/b | 文章 B', {at:earlier,deviceName:'A'});
  assert.equal(imported.tabs.length, 2);
  assert.equal(imported.tabs[0].title, '文章 A');
  assert.throws(()=>importData('{"schemaVersion":999}'), /版本/);
  assert.throws(()=>importData('https://example.com\nnot a link'));
});

test('URL cleaning preserves business parameter encoding and bare URLs import correctly', () => {
  assert.equal(normalizeUrl('https://example.com/a?q=a%20b&token=a~b&utm_source=x'), 'https://example.com/a?q=a%20b&token=a~b');
  assert.equal(importData('https://example.com/').tabs.length,1);
  assert.throws(()=>importData('https://[broken | bad'));
});

test('OneTab file URL import displays decoded filenames and preserves explicit titles', () => {
  const imported = importData([
    'file:///C:/Docs/%E6%8A%A5%E5%91%8A%20A.pdf',
    'file:///home/user/notes/%E6%B5%8B%E8%AF%95.md | 我的笔记',
    'file:///C:/Docs/%E6%8A%A5%E5%91%8A%20A.pdf'
  ].join('\n'), { at: earlier, deviceName: '导入设备' });

  assert.equal(imported.tabs.length, 2);
  const report = imported.tabs.find(tab => tab.url.endsWith('/%E6%8A%A5%E5%91%8A%20A.pdf'));
  const notes = imported.tabs.find(tab => tab.url.endsWith('/%E6%B5%8B%E8%AF%95.md'));
  assert.equal(report.title, '报告 A.pdf');
  assert.equal(notes.title, '我的笔记');
  assert.equal(report.saves.length, 1);

  const laterImport = importData('file:///C:/Docs/%E6%8A%A5%E5%91%8A%20A.pdf', { at: later, deviceName: '另一台设备' });
  const merged = mergeStates(imported, laterImport);
  assert.equal(merged.tabs.find(tab => tab.id === report.id).saves.length, 2);
});

test('OneTab import skips unsupported protocols without affecting supported lines', () => {
  const imported = importData([
    'chrome://settings',
    'javascript:alert(1)',
    'data:text/plain,hello',
    'ftp://example.com/file.txt',
    'read://https://example.com/article | 阅读器副本',
    'https://example.com/kept | 保留的网页',
    'file:///C:/Docs/%E6%8A%A5%E5%91%8A.pdf'
  ].join('\n'), { at: earlier });

  assert.equal(imported.tabs.length, 2);
  assert.equal(imported.tabs.some(tab => tab.title === '保留的网页'), true);
  assert.equal(imported.tabs.some(tab => tab.title === '报告.pdf'), true);
});

test('OneTab text import can reuse a stable per-device group', () => {
  const imported = importData('https://example.com/kept | 保留的网页', {
    at: earlier,
    deviceId: 'device-work',
    deviceName: '工作电脑',
    groupId: 'import:device-work',
    groupTitle: '导入内容 · 工作电脑'
  });

  assert.equal(imported.groups.length, 1);
  assert.equal(imported.groups[0].id, 'import:device-work');
  assert.equal(imported.groups[0].title, '导入内容 · 工作电脑');
  assert.equal(imported.groups[0].deviceId, 'device-work');
});

test('stable import groups remain separate when two devices import the same library', () => {
  const work = importData('https://example.com/work | 工作设备', {
    at: earlier,
    deviceId: 'device-work',
    deviceName: '工作电脑',
    groupId: 'import:device-work',
    groupTitle: '导入内容 · 工作电脑'
  });
  const home = importData('https://example.com/home | 家庭设备', {
    at: later,
    deviceId: 'device-home',
    deviceName: '家里电脑',
    groupId: 'import:device-home',
    groupTitle: '导入内容 · 家里电脑'
  });
  const merged = mergeStates(work, home);
  assert.deepEqual(merged.groups.map(group => group.id).sort(), ['import:device-home', 'import:device-work']);
  assert.equal(new Set(merged.tabs.map(tab => tab.groupId)).size, 2);
});

test('file URL title extraction has deterministic fallbacks', () => {
  const imported = importData([
    'file:///C:/Docs/Archive/',
    'file:///C:/Docs/%ZZ.txt'
  ].join('\n'), { at: earlier });
  const archive = imported.tabs.find(tab => tab.url.endsWith('/Archive/'));
  const malformed = imported.tabs.find(tab => tab.url.endsWith('/%ZZ.txt'));
  assert.equal(archive.title, 'Archive');
  assert.equal(malformed.title, malformed.url);
});

test('equal-time concurrent edits have an associative and commutative deterministic winner', () => {
  const base = save(emptyState());
  const a = renameGroup(base,'group-a','A',later);
  const b = renameGroup(base,'group-a','B',later);
  const c = deleteGroup(base,'group-a',later);
  assert.deepEqual(mergeStates(a,b),mergeStates(b,a));
  assert.deepEqual(mergeStates(mergeStates(a,b),c),mergeStates(a,mergeStates(b,c)));
});

test('canonical validation sorts save times and rejects malformed title and missing timestamps', () => {
  let state = save(emptyState());
  state = save(state,'https://example.com/a',later);
  const reversed = structuredClone(state);
  reversed.tabs[0].saves.reverse();
  assert.deepEqual(validateState(reversed),validateState(state));
  assert.throws(()=>validateState({...state,tabs:[{...state.tabs[0],title:{x:1}}]}));
  assert.throws(()=>validateState({...state,tabs:[{...state.tabs[0],createdAt:'tomorrow'}]}));
});

test('canonical merge order does not depend on the operating-system locale', () => {
  let state=save(emptyState(),'https://example.com/I');
  state=save(state,'https://example.com/i');
  const script='import {mergeStates} from "./extension/lib/model.js"; const state=JSON.parse(process.argv[1]); console.log(JSON.stringify(mergeStates(state,state)))';
  const run=locale=>execFileSync(process.execPath,['--input-type=module','-e',script,JSON.stringify(state)],{env:{...process.env,LANG:locale,LC_ALL:locale},encoding:'utf8'});
  assert.equal(run('en_US.UTF-8'),run('tr_TR.UTF-8'));
});

test('renaming a device keeps legacy saves under one stable source identity', () => {
  const legacy = captureTabs(emptyState(), [{ url: 'https://example.com/old' }], {
    at: earlier,
    deviceName: '旧工作电脑',
    groupId: 'old-group',
    groupTitle: '旧收藏'
  }).state;
  const renamed = migrateDeviceState(legacy, {
    deviceId: 'device-work',
    deviceName: '新工作电脑',
    legacyDeviceNames: ['旧工作电脑'],
    at: later
  });
  assert.equal(renamed.tabs[0].saves[0].deviceId, 'device-work');
  assert.equal(renamed.groups[0].deviceId, 'device-work');
  assert.deepEqual(renamed.devices, [{ id: 'device-work', name: '新工作电脑', updatedAt: later }]);
  assert.equal(renamed.tabs[0].saves[0].deviceName, '旧工作电脑', 'Historical names remain in the raw event');
});

test('legacy records from an unselected source remain separate during device migration', () => {
  const state = captureTabs(emptyState(), [{ url: 'https://example.com/other' }], {
    at: earlier,
    deviceName: '另一台电脑',
    groupId: 'other-group'
  }).state;
  const migrated = migrateDeviceState(state, {
    deviceId: 'device-work',
    deviceName: '工作电脑',
    legacyDeviceNames: [],
    at: later
  });
  assert.equal(migrated.tabs[0].saves[0].deviceId, undefined);
  assert.equal(migrated.groups[0].deviceId, undefined);
  assert.deepEqual(migrated.devices, [{ id: 'device-work', name: '工作电脑', updatedAt: later }]);
});

test('device registry merges a rename without splitting the source identity', () => {
  const old = captureTabs(emptyState(), [{ url: 'https://example.com/old-name' }], {
    at: earlier,
    deviceId: 'device-work',
    deviceName: '旧名称',
    groupId: 'old-name-group'
  }).state;
  const renamed = captureTabs(emptyState(), [{ url: 'https://example.com/new-name' }], {
    at: later,
    deviceId: 'device-work',
    deviceName: '新名称',
    groupId: 'new-name-group'
  }).state;
  const merged = mergeStates(old, renamed);
  assert.deepEqual(merged.devices, [{ id: 'device-work', name: '新名称', updatedAt: later }]);
  assert.equal(merged.tabs.filter(tab => isActive(tab)).length, 2);
});
