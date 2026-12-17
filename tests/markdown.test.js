import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, captureTabs, deleteTabs } from '../extension/lib/model.js';
import { exportMarkdown } from '../extension/lib/markdown.js';

test('Markdown includes title, URL, every save date and devices with safe escaping', () => {
  let state = captureTabs(emptyState(), [{url:'https://example.com/a(x)',title:'[标题]\n# 伪标题'}], {at:'2026-12-17T01:00:00.000Z',deviceName:'电脑 A',groupId:'g',groupTitle:'阅读'}).state;
  state = captureTabs(state, [{url:'https://example.com/a(x)',title:'[标题]\n# 伪标题'}], {at:'2026-12-18T01:00:00.000Z',deviceName:'电脑 B',groupId:'g2',groupTitle:'阅读 B'}).state;
  const md = exportMarkdown(state, {at:'2026-12-19T01:00:00.000Z'});
  assert.match(md, /\\\[标题\\\]/);
  assert.match(md, /<https:\/\/example.com\/a\(x\)>/);
  assert.match(md, /2026-12-17T01:00:00.000Z/);
  assert.match(md, /2026-12-18T01:00:00.000Z/);
  assert.match(md, /电脑 A/);
  assert.match(md, /电脑 B/);
  assert.match(md, /保存次数：2/);
  assert.doesNotMatch(md, /^# 伪标题/m);
});

test('Markdown excludes deleted entries and can export only selected groups', () => {
  let state = captureTabs(emptyState(), [{url:'https://example.com',title:'A'}], {at:'2026-12-17T01:00:00.000Z',groupId:'a'}).state;
  state = captureTabs(state, [{url:'https://another.example',title:'B'}], {at:'2026-12-17T01:00:00.000Z',groupId:'b'}).state;
  const selected = exportMarkdown(state,{groupId:'b'});
  assert.doesNotMatch(selected,/https:\/\/example.com/);
  assert.match(selected,/another.example/);
  state = deleteTabs(state,state.tabs.map(t=>t.id),'2026-12-18T01:00:00.000Z');
  assert.doesNotMatch(exportMarkdown(state),/example/);
});

test('page titles containing raw HTML and Markdown formatting stay plain text', () => {
  const state = captureTabs(emptyState(),[{url:'https://example.com',title:'<img src=x> **bold** `code`'}],{groupTitle:'<b>阅读</b>'}).state;
  const md = exportMarkdown(state);
  assert.doesNotMatch(md,/<img|<b>/);
  assert.match(md,/&lt;img/);
  assert.match(md,/\\\*\\\*bold/);
});

test('Markdown resolves renamed stable devices without changing dates or save counts', () => {
  const state = captureTabs(emptyState(), [{url:'https://example.com', title:'文章'}], {
    at: '2026-12-17T01:00:00.000Z',
    deviceName: '旧名称',
    groupTitle: '阅读'
  }).state;
  state.devices = [{id:'device-a', name:'工作电脑', updatedAt:'2026-12-18T01:00:00.000Z'}];
  state.tabs[0].saves[0].deviceId = 'device-a';
  const md = exportMarkdown(state, {at:'2026-12-19T01:00:00.000Z'});
  assert.match(md, /工作电脑/);
  assert.doesNotMatch(md, /旧名称/);
  assert.match(md, /2026-12-17T01:00:00.000Z/);
  assert.match(md, /保存次数：1/);
});

test('Markdown deduplicates by stable identity and labels same-name devices separately', () => {
  let state = captureTabs(emptyState(), [{url:'https://example.com', title:'文章'}], {
    at: '2026-12-17T01:00:00.000Z',
    deviceName: '工作电脑',
    groupTitle: '阅读'
  }).state;
  state = captureTabs(state, [{url:'https://example.com', title:'文章'}], {
    at: '2026-12-17T02:00:00.000Z',
    deviceName: '工作电脑',
    groupId: state.groups[0].id
  }).state;
  state.devices = [
    {id:'device-a', name:'工作电脑', updatedAt:'2026-12-17T01:00:00.000Z'},
    {id:'device-b', name:'工作电脑', updatedAt:'2026-12-17T02:00:00.000Z'}
  ];
  state.tabs[0].saves[0].deviceId = 'device-a';
  state.tabs[0].saves[1].deviceId = 'device-b';
  const md = exportMarkdown(state, {at:'2026-12-19T01:00:00.000Z'});
  assert.match(md, /保存设备：工作电脑（1）、工作电脑（2）/);
  assert.match(md, /2026-12-17T01:00:00.000Z（工作电脑（1））/);
  assert.match(md, /2026-12-17T02:00:00.000Z（工作电脑（2））/);
  assert.match(md, /保存次数：2/);
});
