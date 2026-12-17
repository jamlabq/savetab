import { api } from './lib/ui.js';
import { isActive } from './lib/model.js';

const $ = id => document.getElementById(id);
async function refresh() {
  const data = await api('get-state');
  $('popup-total').textContent = data.state.tabs.filter(isActive).length;
  $('popup-sync').textContent = data.syncStatus.phase === 'error' ? '同步需重试' : data.syncStatus.lastSyncedAt ? 'WebDAV 已同步' : data.settings.webdav.url ? 'WebDAV 已配置' : '本地保存 · 可配置同步';
}
for (const scope of ['current','window','all']) $('popup-capture-' + scope).addEventListener('click', async event => {
  const button = event.currentTarget;
  const buttons = document.querySelectorAll('button');
  for (const item of buttons) item.disabled = true;
  $('popup-message').textContent = '正在保存…';
  $('popup-message').classList.remove('error');
  try {
    const result = await api('capture', { scope, close: $('popup-close').checked });
    $('popup-message').textContent = `已保存 ${result.saved} 个页面${result.duplicates ? `，合并 ${result.duplicates} 条重复记录` : ''}`;
    await refresh();
  } catch (error) { $('popup-message').textContent = error.message; $('popup-message').classList.add('error'); }
  finally { for (const item of buttons) item.disabled = false; button.blur(); }
});
for (const id of ['popup-manage','popup-settings']) $(id).addEventListener('click', async () => {
  try { await api('open-manager', { settings: id === 'popup-settings' }); window.close(); }
  catch (error) { $('popup-message').textContent = error.message; }
});
document.querySelector('.popup-shell').inert = true;
try {
  await refresh();
  document.querySelector('.popup-shell').inert = false;
} catch (error) { $('popup-message').textContent = error.message; }
