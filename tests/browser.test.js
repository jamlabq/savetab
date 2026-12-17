import test from 'node:test';
import assert from 'node:assert/strict';
import { saveBrowserTabs, createQueue, restoreTabs } from '../extension/lib/browser.js';
import { emptyState, captureTabs } from '../extension/lib/model.js';

function fixture() {
  const tabs = [
    {id:1,windowId:1,url:'https://example.com/a',title:'A'},
    {id:2,windowId:1,url:'https://example.com/b',title:'B',pinned:true},
    {id:3,windowId:1,url:'chrome://settings',title:'设置'},
    {id:4,windowId:1,url:'https://private.example/',incognito:true}
  ];
  const events=[];
  const browser={tabs:{query:async()=>tabs,get:async id=>tabs.find(t=>t.id===id),remove:async id=>events.push(`close:${id}`),create:async info=>events.push(`open:${info.url}`)}};
  return {tabs,events,browser};
}

test('save-and-close persists before closing and skips fixed, private and internal pages',async()=>{
  const {browser,events}=fixture();
  const result=await saveBrowserTabs({browser,state:emptyState(),close:true,settings:{deviceName:'A'},persist:async state=>{assert.equal(state.tabs.length,1);events.push('persist');},openManager:async()=>events.push('manager')});
  assert.deepEqual(events,['persist','manager','close:1']);
  assert.equal(result.saved,1);
  assert.equal(result.closed,1);
});

test('browser capture forwards the stable device identity with the display name', async () => {
  const { browser } = fixture();
  let saved;
  await saveBrowserTabs({
    browser,
    state: emptyState(),
    settings: { deviceId: 'device-work', deviceName: '工作电脑' },
    persist: async state => { saved = state; },
  });
  assert.equal(saved.groups[0].deviceId, 'device-work');
  assert.equal(saved.tabs[0].saves[0].deviceId, 'device-work');
});

test('a storage failure never closes any browser tab',async()=>{
  const {browser,events}=fixture();
  await assert.rejects(saveBrowserTabs({browser,state:emptyState(),close:true,persist:async()=>{throw new Error('disk full');},openManager:async()=>events.push('manager')}),/disk full/);
  assert.deepEqual(events,[]);
});

test('a page navigating during save is left open',async()=>{
  const {browser,tabs,events}=fixture();
  const result=await saveBrowserTabs({browser,state:emptyState(),close:true,persist:async()=>{tabs[0]={...tabs[0],url:'https://example.com/new'};},openManager:async()=>{}});
  assert.equal(result.closed,0);
  assert.deepEqual(events,[]);
});

test('a pending navigation is kept open even before the committed URL changes',async()=>{
  const {browser,tabs,events}=fixture();
  const result=await saveBrowserTabs({browser,state:emptyState(),close:true,persist:async()=>{tabs[0]={...tabs[0],pendingUrl:'https://example.com/new'};},openManager:async()=>{}});
  assert.equal(result.closed,0);
  assert.deepEqual(events,[]);
});

test('a future deletion timestamp cannot cause a re-saved page to be closed while still hidden',async()=>{
  const {browser,events}=fixture();
  const state=captureTabs(emptyState(),[{url:'https://example.com/a'}]).state;
  state.tabs[0].deletedAt=new Date(Date.now()+60_000).toISOString();
  await assert.rejects(saveBrowserTabs({browser,state,close:true,persist:async()=>events.push('persist'),openManager:async()=>events.push('manager')}),/时间/);
  assert.deepEqual(events,[]);
});

test('queue serializes concurrent changes and recovers after a rejection',async()=>{
  const queue=createQueue();
  const events=[];
  const first=queue(async()=>{await new Promise(r=>setTimeout(r,15));events.push('a');throw new Error('expected');});
  const second=queue(async()=>{events.push('b');return 42;});
  await assert.rejects(first,/expected/);
  assert.equal(await second,42);
  assert.deepEqual(events,['a','b']);
});

test('restoring a group leaves the saved records intact',async()=>{
  const {browser,events}=fixture();
  const state=captureTabs(emptyState(),[{url:'https://example.com/a'}],{groupId:'g'}).state;
  assert.equal((await restoreTabs(browser,state,{groupId:'g'})).restored,1);
  assert.equal(state.tabs.length,1);
  assert.deepEqual(events,['open:https://example.com/a']);
});
