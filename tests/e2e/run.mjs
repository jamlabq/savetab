import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { chromium } from 'playwright';

const results = resolve('test-results');
await mkdir(results, { recursive: true });
const temporary = await mkdtemp(join(tmpdir(), 'savetab-e2e-'));
const contexts = [];
let remote = null;
let version = 0;
let putCount = 0;
let directoryExists = false;
let mkcolCount = 0;
const davRequests = [];
const errors = [];
const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (url.pathname.startsWith('/page/')) {
    const name = url.pathname.split('/').at(-1);
    response.writeHead(200, { 'Content-Type': 'text/html;charset=utf-8' });
    response.end(`<!doctype html><link rel="icon" href="/favicon.svg"><title>阅读资料 ${name}</title><h1>Local fixture ${name}</h1>`);
    return;
  }
  if (url.pathname === '/favicon.svg') {
    response.writeHead(200, { 'Content-Type': 'image/svg+xml' });
    response.end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="#23766a"/><path d="M4 8h8M8 4v8" stroke="white" stroke-width="2"/></svg>');
    return;
  }
  if (!['/dav/', '/dav/savetab.json'].includes(url.pathname)) { response.writeHead(404); response.end(); return; }
  if (request.headers.authorization !== `Basic ${Buffer.from('tester:secret-for-test').toString('base64')}`) { response.writeHead(401); response.end(); return; }
  davRequests.push({ method: request.method, path: url.pathname });
  if (url.pathname === '/dav/') {
    if (request.method !== 'MKCOL') { response.writeHead(405); response.end(); return; }
    mkcolCount++;
    const status = directoryExists ? 405 : 201;
    directoryExists = true;
    response.writeHead(status); response.end(); return;
  }
  const etag = `"${version}"`;
  if (request.method === 'GET') {
    response.writeHead(remote === null ? 404 : 200, { 'Content-Type': 'application/json', ETag: etag });
    response.end(remote ?? ''); return;
  }
  if (request.method === 'PUT') {
    let body = '';
    for await (const chunk of request) body += chunk;
    if (!directoryExists) { response.writeHead(409); response.end(); return; }
    if ((remote === null && request.headers['if-none-match'] !== '*') || (remote !== null && request.headers['if-match'] !== etag)) {
      response.writeHead(412); response.end(); return;
    }
    JSON.parse(body);
    remote = body; version++; putCount++;
    response.writeHead(201, { ETag: `"${version}"` }); response.end(); return;
  }
  response.writeHead(405); response.end();
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

async function step(name, operation) {
  await operation();
  console.log(`✓ ${name}`);
}

async function expectCount(page, count) {
  await page.waitForFunction(expected => document.getElementById('stat-tabs')?.textContent === String(expected), count);
}

async function send(page, type, payload = {}) {
  const result = await page.evaluate(message => chrome.runtime.sendMessage(message), { type, ...payload });
  assert.equal(result.ok, true, result.error);
  return result.data;
}

async function launch(name) {
  const extension = join(temporary, `extension-${name}`);
  await cp(resolve(process.env.SAVETAB_EXTENSION_DIR || 'extension'), extension, { recursive: true });
  const manifest = JSON.parse(await readFile(join(extension, 'manifest.json'), 'utf8'));
  // Test-only host grant keeps headless runs independent of native permission prompts.
  // The shipped manifest retains optional permissions and requests only configured origins.
  manifest.host_permissions = ['http://127.0.0.1/*'];
  await writeFile(join(extension, 'manifest.json'), JSON.stringify(manifest));
  const context = await chromium.launchPersistentContext(join(temporary, `profile-${name}`), {
    channel: 'chromium', headless: true, viewport: { width: 1440, height: 1000 }, acceptDownloads: true,
    ...(process.env.SAVETAB_BROWSER_PATH ? { executablePath: process.env.SAVETAB_BROWSER_PATH } : {}),
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, '--no-sandbox']
  });
  contexts.push(context);
  await context.tracing.start({ screenshots: true, snapshots: true });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const id = new URL(worker.url()).hostname;
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(`${name}: ${error.message}`));
  await page.goto(`chrome-extension://${id}/manage.html`);
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
  await expectCount(page, 0);
  // Remove the extra welcome page created by onInstalled, if already present.
  for (const other of context.pages()) if (other !== page && other.url().startsWith(`chrome-extension://${id}/manage.html`)) await other.close();
  return { context, page, id, name };
}

async function importText(page, text) {
  await page.locator('#import-open').click();
  await page.locator('#import-text').fill(text);
  await page.locator('#import-submit').click();
  await page.locator('#import-dialog').waitFor({ state: 'hidden' });
}

async function configure(page, deviceName, password = 'secret-for-test', address = `${origin}/dav/`) {
  await page.locator('#settings-open').click();
  await page.locator('#device-name').fill(deviceName);
  await page.locator('#dav-url').fill(address);
  await page.locator('#dav-user').fill('tester');
  await page.locator('#dav-password').fill(password);
  await page.locator('#settings-save').click();
  await page.locator('#settings-dialog').waitFor({ state: 'hidden' });
}

async function sync(page) {
  const previous = (await send(page, 'get-state')).syncStatus.lastSyncedAt;
  await page.locator('#sync-button').click();
  await page.waitForFunction(async before => {
    const { syncStatus } = await chrome.storage.local.get('syncStatus');
    return syncStatus?.phase === 'success' && syncStatus.lastSyncedAt !== before;
  }, previous);
  await page.waitForFunction(() => document.getElementById('sync-label')?.textContent === '已同步');
}

try {
  const a = await launch('A');
  await step('the shipped management UI loads without errors and shows an empty state', async () => {
    assert.equal(await a.page.locator('#empty-state').isVisible(), true);
  });
  await step('capture persists two pages before closing, while keeping a pinned tab', async () => {
    const one = await a.context.newPage(); await one.goto(`${origin}/page/one?utm_source=test`);
    const two = await a.context.newPage(); await two.goto(`${origin}/page/two`);
    const pinned = await a.context.newPage(); await pinned.goto(`${origin}/page/pinned`);
    const tabId = await a.page.evaluate(async url => (await chrome.tabs.query({})).find(tab => tab.url === url).id, pinned.url());
    await a.page.evaluate(id => chrome.tabs.update(id, { pinned: true }), tabId);
    await a.page.bringToFront(); await a.page.locator('#save-window').click();
    await expectCount(a.page, 2);
    await a.page.waitForFunction(() => document.getElementById('toast').textContent.includes('收起 2 个标签'));
    assert.equal(one.isClosed(), true); assert.equal(two.isClosed(), true); assert.equal(pinned.isClosed(), false);
    assert.equal(await a.page.locator('.tab-row').count(), 2);
  });
  await step('repeated capture deduplicates URLs and retains both dates', async () => {
    const duplicate = await a.context.newPage(); await duplicate.goto(`${origin}/page/one?utm_campaign=repeat`);
    await a.page.bringToFront(); await a.page.locator('#save-window').click();
    await expectCount(a.page, 2);
    await a.page.waitForFunction(() => document.getElementById('stat-duplicates').textContent === '1');
    const snapshot = await send(a.page, 'get-state');
    assert.equal(snapshot.state.tabs.find(tab=>tab.url.endsWith('/page/one')).saves.length, 2);
  });
  await step('search, rename and restoring a page work through the real extension', async () => {
    await a.page.locator('#search').fill('two'); assert.equal(await a.page.locator('.tab-row').count(),1);
    await a.page.locator('#search').fill('');
    await a.page.locator('.group-menu summary').first().click();
    await a.page.locator('.group-menu').first().getByRole('button', { name: /重命名分组/ }).click();
    await a.page.locator('#rename-input').fill('研究资料'); await a.page.locator('#rename-submit').click();
    await a.page.getByRole('heading',{name:'研究资料',exact:true}).waitFor();
    const created = a.context.waitForEvent('page');
    await a.page.locator('.tab-actions button').first().click();
    const restored = await created; await restored.waitForLoadState();
    assert.match(restored.url(), /\/page\//); await restored.close();
    await expectCount(a.page, 2);
  });
  await step('groups collapse locally, search expands matching groups, and links render favicon fallbacks', async () => {
    await a.page.locator('#search').fill('');
    const group = a.page.locator('.group-card').first();
    const collapse = group.locator('[data-group-collapse]');
    await collapse.click();
    assert.equal(await collapse.getAttribute('aria-expanded'), 'false');
    assert.equal(await group.locator('.tab-list').isHidden(), true);
    await a.page.reload();
    await expectCount(a.page, 2);
    assert.equal(await a.page.locator('.group-card').first().locator('[data-group-collapse]').getAttribute('aria-expanded'), 'false');
    await a.page.locator('#search').fill('two');
    assert.equal(await a.page.locator('.group-card').first().locator('[data-group-collapse]').getAttribute('aria-expanded'), 'true');
    assert.equal(await a.page.locator('.tab-row').count(), 1);
    assert.equal(await a.page.locator('.site-icon img').count(), 1);
    assert.ok((await a.page.locator('.group-folder .icon').first().boundingBox()).width > 0);
    assert.ok((await a.page.locator('.group-actions .icon').first().boundingBox()).width > 0);
    await a.page.locator('#search').fill('');
  });
  await step('Markdown and JSON exports contain dates, titles and history', async () => {
    const downloadEvent=a.page.waitForEvent('download'); await a.page.locator('#export-md').click();
    const file=await downloadEvent; await file.saveAs(join(results,'export.md'));
    const md=await readFile(join(results,'export.md'),'utf8');
    assert.match(md,/阅读资料 one/); assert.match(md,/首次保存：\d{4}-\d{2}-\d{2}T/); assert.match(md,/保存次数：2/);
    const jsonEvent=a.page.waitForEvent('download'); await a.page.locator('#export-json').click();
    const jsonFile=await jsonEvent; await jsonFile.saveAs(join(results,'backup.json'));
    const json=JSON.parse(await readFile(join(results,'backup.json'),'utf8'));
    assert.equal(json.tabs.length,2); assert.equal(json.settings,undefined);
  });
  await step('popup capture and OneTab text import use the same storage and deduplication', async () => {
    const article=await a.context.newPage(); await article.goto(`${origin}/page/three`);
    const popup=await a.context.newPage(); await popup.goto(`chrome-extension://${a.id}/popup.html`);
    await popup.locator('#popup-close').uncheck(); await popup.locator('#popup-capture-window').click();
    await expectCount(a.page,3); await popup.close(); await article.close();
    await importText(a.page,`${origin}/page/four | OneTab 导入文章`); await expectCount(a.page,4);
    await importText(a.page,'file:///C:/Docs/%E6%8A%A5%E5%91%8A.pdf'); await expectCount(a.page,5);
    await a.page.getByRole('link', { name: '报告.pdf', exact: true }).waitFor();
    const importedState = await send(a.page, 'get-state');
    assert.equal(importedState.state.groups.filter(group => group.id.startsWith('import:')).length, 1);
  });
  await step('invalid import is atomic and reports a visible error', async () => {
    await a.page.locator('#import-open').click(); await a.page.locator('#import-text').fill('not a valid url');
    await a.page.locator('#import-submit').click();
    await a.page.locator('#toast.error.visible').waitFor(); await expectCount(a.page,5);
    await a.page.locator('#import-cancel').click();
  });
  const b=await launch('B');
  await step('first sync creates missing storage, then a second profile reuses the library via an explicit file address',async()=>{
    assert.equal(directoryExists,false);
    const oldDeviceLabel = await a.page.locator('#device-filter option').nth(1).textContent();
    await a.page.locator('#device-filter').selectOption({ label: oldDeviceLabel });
    const oldDeviceKey = await a.page.locator('#device-filter').inputValue();
    await configure(a.page,'工作电脑');
    assert.deepEqual(await a.page.locator('#device-filter option').allTextContents(), ['全部设备', '工作电脑'], 'Renaming the local device must not create a second source');
    assert.equal(await a.page.locator('#device-filter').inputValue(), oldDeviceKey, 'The source filter keeps the stable device key after a rename');
    await sync(a.page);
    assert.equal(directoryExists,true); assert.equal(mkcolCount,1);
    assert.deepEqual(davRequests.slice(0,5),[
      {method:'GET',path:'/dav/savetab.json'}, {method:'PUT',path:'/dav/savetab.json'},
      {method:'MKCOL',path:'/dav/'}, {method:'GET',path:'/dav/savetab.json'}, {method:'PUT',path:'/dav/savetab.json'},
    ]);
    assert.equal(JSON.parse(remote).tabs.length,5); assert.ok(!remote.includes('secret-for-test'));
    await configure(b.page,'家用电脑','secret-for-test',`${origin}/dav/savetab.json`); await sync(b.page); await expectCount(b.page,5);
    assert.equal(mkcolCount,1,'Reusing existing storage must not recreate the directory');
  });
  await step('concurrent offline additions are unioned across profiles without losing either change',async()=>{
    await importText(a.page,`${origin}/page/from-a | A 的离线收藏`);
    await importText(b.page,`${origin}/page/from-b | B 的离线收藏`);
    await Promise.all([sync(a.page),sync(b.page)]);
    await sync(a.page); await sync(b.page);
    await expectCount(a.page,7); await expectCount(b.page,7);
    const importedGroups = (await send(a.page, 'get-state')).state.groups.filter(group => group.id.startsWith('import:'));
    assert.equal(importedGroups.length, 2);
    assert.notEqual(importedGroups[0].id, importedGroups[1].id);
    await a.page.locator('#device-filter').selectOption({ label: '家用电脑' });
    assert.equal(await a.page.locator('.tab-row').count(),1);
    await a.page.locator('#device-filter').selectOption({ label: '全部设备' });
  });
  await step('a deletion propagates to a stale device and stays deleted after merging back',async()=>{
    await a.page.getByRole('button',{name:'删除 B 的离线收藏',exact:true}).click();
    await a.page.locator('#confirm-accept').click(); await expectCount(a.page,6);
    await sync(a.page); await sync(b.page); await expectCount(b.page,6); await sync(a.page); await expectCount(a.page,6);
  });
  await step('failed authentication and corrupted remote data leave the local library intact',async()=>{
    await configure(a.page,'工作电脑','wrong-password');
    const before=putCount; await a.page.locator('#sync-button').click();
    await a.page.waitForFunction(()=>document.getElementById('sync-label').textContent==='同步未完成');
    await expectCount(a.page,6); assert.equal(putCount,before);
    await configure(a.page,'工作电脑'); const backup=remote; remote='{ broken json';
    await a.page.locator('#sync-button').click();
    await a.page.waitForFunction(()=>document.getElementById('sync-label').textContent==='同步未完成');
    await expectCount(a.page,6); assert.equal(remote,'{ broken json'); remote=backup;
    await sync(a.page);
  });
  await step('saved data survives a management-page reload and the layout fits desktop and narrow windows',async()=>{
    await a.page.reload(); await expectCount(a.page,6);
    await a.page.screenshot({path:join(results,'savetab-desktop.png'),fullPage:true});
    await a.page.setViewportSize({width:760,height:900});
    assert.equal(await a.page.evaluate(()=>document.documentElement.scrollWidth > window.innerWidth),false);
    await a.page.screenshot({path:join(results,'savetab-narrow.png'),fullPage:true});
    const popup=await a.context.newPage(); await popup.goto(`chrome-extension://${a.id}/popup.html`);
    await popup.setViewportSize({width:380,height:650}); await popup.screenshot({path:join(results,'savetab-popup.png')});
    await popup.close();
  });
  assert.deepEqual(errors,[],'No page JavaScript errors');
  console.log('All real-browser flows passed. Screenshots and exports: test-results/');
} catch(error) {
  for(let i=0;i<contexts.length;i++) for(const [j,page] of contexts[i].pages().entries()) await page.screenshot({path:join(results,`failure-${i}-${j}.png`),fullPage:true}).catch(()=>{});
  throw error;
} finally {
  for(let i=0;i<contexts.length;i++) {
    await contexts[i].tracing.stop({path:join(results,`trace-${i}.zip`)}).catch(()=>{});
    await contexts[i].close();
  }
  await new Promise(resolve=>server.close(resolve));
  await rm(temporary,{recursive:true,force:true});
}
