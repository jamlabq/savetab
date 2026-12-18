import { isActive } from './lib/model.js';
import { exportMarkdown } from './lib/markdown.js';
import { deviceKey, deviceName, deviceSources, legacyDeviceNames } from './lib/devices.js';
import { resolveWebDavUrl } from './lib/webdav.js';
import { api, formatTime, download, element } from './lib/ui.js';

const $ = id => document.getElementById(id);
let data;
let toastTimer;
let renameId;
let confirmAction;
let pending = 0;
let uiState = { collapsedGroups: [] };

function toast(message, error = false) {
  const dialog = document.querySelector('dialog[open]');
  if (error && dialog) {
    let inline = dialog.querySelector('.dialog-error');
    if (!inline) {
      inline = element('p', 'form-error dialog-error');
      inline.setAttribute('role', 'status');
      (dialog.querySelector('.dialog-body') || dialog).append(inline);
    }
    inline.textContent = message;
  }
  $('toast').textContent = message;
  $('toast').classList.toggle('error', error);
  $('toast').classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('visible'), error ? 8000 : 4000);
}

async function action(button, operation) {
  if (button?.disabled) return;
  if (button) button.disabled = true;
  pending++;
  document.documentElement.classList.add('busy');
  try { return await operation(); }
  catch (error) { toast(error.message || '操作失败', true); }
  finally {
    if (button) button.disabled = false;
    if (!--pending) document.documentElement.classList.remove('busy');
  }
}

async function refresh() {
  data = await api('get-state');
  if (!data.uiStateLoaded) await loadUiState();
  render();
}

function normalizeUiState(value) {
  return {
    collapsedGroups: [...new Set(Array.isArray(value?.collapsedGroups) ? value.collapsedGroups.filter(id => typeof id === 'string' && id) : [])]
  };
}

async function loadUiState() {
  const stored = await chrome.storage.local.get('uiState');
  uiState = normalizeUiState(stored.uiState);
  data.uiStateLoaded = true;
}

async function setGroupCollapsed(groupId, collapsed) {
  const collapsedGroups = new Set(uiState.collapsedGroups);
  if (collapsed) collapsedGroups.add(groupId);
  else collapsedGroups.delete(groupId);
  uiState = { collapsedGroups: [...collapsedGroups] };
  await chrome.storage.local.set({ uiState });
  renderGroups();
}

function deviceLabels(state) {
  return new Map(deviceSources(state).map(source => [source.key, source.label]));
}

function displayDevice(state, source, labels = deviceLabels(state)) {
  return labels.get(deviceKey(source)) || deviceName(state, source);
}

function renderSync() {
  const status = data.syncStatus;
  const configured = Boolean(data.settings.webdav.url);
  $('sync-label').textContent = status.phase === 'syncing' ? '正在同步…' : status.phase === 'error' ? '同步未完成' : status.lastSyncedAt ? '已同步' : configured ? '准备同步' : '连接你的设备';
  $('sync-detail').textContent = status.error || (status.lastSyncedAt ? `上次同步 ${formatTime(status.lastSyncedAt, true)}` : configured ? '通过 WebDAV 合并各设备的收藏' : '配置 WebDAV，让收藏随你同行');
  $('sync-detail').title = status.error || '';
  $('sync-button').textContent = status.phase === 'syncing' ? '同步中…' : configured ? '立即同步' : '配置同步';
  $('sync-button').disabled = status.phase === 'syncing';
  $('sync-label').classList.toggle('danger', status.phase === 'error');
}

function render() {
  const tabs = data.state.tabs.filter(isActive);
  const groupIds = new Set(tabs.map(tab => tab.groupId));
  const devices = deviceSources(data.state);
  $('sidebar-count').textContent = tabs.length;
  $('stat-tabs').textContent = tabs.length;
  $('stat-groups').textContent = groupIds.size;
  $('stat-devices').textContent = devices.length;
  $('stat-duplicates').textContent = tabs.reduce((total, tab) => total + tab.saves.length - 1, 0);
  const selected = $('device-filter').value;
  $('device-filter').replaceChildren(new Option('全部设备', 'all'));
  for (const source of devices) $('device-filter').add(new Option(source.label, source.key));
  if (devices.some(source => source.key === selected)) $('device-filter').value = selected;
  renderSync();
  renderGroups();
}

function button(text, label, handler, className = 'button button-quiet') {
  const node = element('button', className, text);
  node.type = 'button';
  node.title = label;
  node.setAttribute('aria-label', label);
  node.addEventListener('click', () => action(node, handler));
  return node;
}

function icon(node, iconId) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const shapes = {
    'chevron-down': [['path', { d: 'm6 9 6 6 6-6' }]],
    folder: [['path', { d: 'M3 7a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z' }]],
    restore: [['path', { d: 'M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l3 2' }]],
    download: [['path', { d: 'M12 3v13m-4-4 4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2' }]],
    trash: [['path', { d: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7' }]],
    more: [['circle', { cx: '5', cy: '12', r: '1', fill: 'currentColor' }], ['circle', { cx: '12', cy: '12', r: '1', fill: 'currentColor' }], ['circle', { cx: '19', cy: '12', r: '1', fill: 'currentColor' }]]
  };
  for (const [tag, attributes] of shapes[iconId] || []) {
    const shape = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attributes)) shape.setAttribute(name, value);
    svg.append(shape);
  }
  node.append(svg);
  return node;
}

function iconButton(iconId, label, handler, className = 'icon-button') {
  const node = icon(element('button', className), iconId);
  node.type = 'button';
  node.title = label;
  node.setAttribute('aria-label', label);
  node.addEventListener('click', () => action(node, handler));
  return node;
}

function askDelete(title, description, operation) {
  $('confirm-title').textContent = title;
  $('confirm-description').textContent = description;
  confirmAction = operation;
  $('confirm-dialog').showModal();
}

function renderTab(tab, labels) {
  const row = element('li', 'tab-row');
  let parsedUrl;
  try { parsedUrl = new URL(tab.url); } catch { parsedUrl = null; }
  const hostname = parsedUrl?.hostname || '';
  const siteName = hostname ? hostname.replace(/^www\./, '') : '本地文件';
  const iconSource = String(parsedUrl?.protocol === 'file:' ? tab.title || siteName : hostname || tab.title || siteName).trim();
  const siteIcon = element('span', 'site-icon');
  siteIcon.append(element('span', 'site-icon-fallback', iconSource[0]?.toUpperCase() || '文'));
  siteIcon.setAttribute('aria-hidden', 'true');
  if (tab.faviconUrl && ['http:', 'https:'].includes(parsedUrl?.protocol)) {
    const favicon = document.createElement('img');
    favicon.alt = '';
    favicon.loading = 'lazy';
    favicon.src = tab.faviconUrl;
    favicon.addEventListener('load', () => siteIcon.classList.add('has-favicon'), { once: true });
    favicon.addEventListener('error', () => favicon.remove(), { once: true });
    siteIcon.prepend(favicon);
  }
  const content = element('div', 'tab-content');
  const title = element('a', 'tab-title', tab.title);
  title.href = tab.url;
  title.target = '_blank';
  title.rel = 'noopener noreferrer';
  title.title = `${tab.title}\n${tab.url}`;
  const last = tab.saves.at(-1);
  const meta = element('div', 'tab-meta');
  meta.append(
    element('span', 'tab-source', siteName),
    element('span', '', `保存于 ${formatTime(last.at, true)}`),
    element('span', '', displayDevice(data.state, last, labels)),
    ...(tab.saves.length > 1 ? [element('span', '', `保存 ${tab.saves.length} 次`)] : [])
  );
  meta.title = tab.saves.map(save => `${formatTime(save.at)} · ${displayDevice(data.state, save, labels)}`).join('\n');
  content.append(title, meta);
  const actions = element('div', 'tab-actions');
  actions.append(
    iconButton('restore', `恢复 ${tab.title}`, async () => {
      const result = await api('restore', { ids: [tab.id] });
      toast(result.failed ? '页面未能打开，请重试' : '已在新标签页打开，收藏会保留', Boolean(result.failed));
    }, 'icon-button'),
    iconButton('trash', `删除 ${tab.title}`, async () => {
      askDelete('删除这条收藏？', `“${tab.title}”的删除会在下一次同步时传到其他设备。`, async () => {
        await api('delete-tabs', { ids: [tab.id] }); await refresh(); toast('已删除收藏');
      });
    }, 'icon-button danger')
  );
  row.append(siteIcon, content, actions);
  return row;
}

function renderGroups() {
  if (!data) return;
  const query = $('search').value.trim().toLocaleLowerCase();
  const device = $('device-filter').value;
  const active = data.state.tabs.filter(isActive);
  const labels = deviceLabels(data.state);
  const titles = new Map(data.state.groups.map(group => [group.id, group.title]));
  const filtered = active.filter(tab => ((device === 'all' || !device) || tab.saves.some(save => deviceKey(save) === device)) && (!query || `${tab.title} ${tab.url} ${titles.get(tab.groupId) || ''}`.toLocaleLowerCase().includes(query)));
  const direction = $('sort-order').value === 'oldest' ? 1 : -1;
  const groups = data.state.groups.filter(group => filtered.some(tab => tab.groupId === group.id)).sort((a,b) => direction * (Date.parse(a.createdAt)-Date.parse(b.createdAt)) || a.id.localeCompare(b.id));
  const fragment = document.createDocumentFragment();
  for (const [groupIndex, group] of groups.entries()) {
    const tabs = filtered.filter(tab => tab.groupId === group.id).sort((a,b)=> Date.parse(b.saves.at(-1).at) - Date.parse(a.saves.at(-1).at) || a.title.localeCompare(b.title, 'zh-CN'));
    const card = element('section', 'group-card');
    card.dataset.groupId = group.id;
    const header = element('div', 'group-header');
    const collapsed = !query && uiState.collapsedGroups.includes(group.id);
    card.classList.toggle('is-collapsed', collapsed);
    const listId = `group-tabs-${groupIndex}`;
    const collapse = iconButton('chevron-down', collapsed ? `展开分组 ${group.title}` : `折叠分组 ${group.title}`, async () => {
      await setGroupCollapsed(group.id, !uiState.collapsedGroups.includes(group.id));
    }, 'icon-button group-collapse');
    collapse.dataset.groupCollapse = 'true';
    collapse.setAttribute('aria-expanded', String(!collapsed));
    collapse.setAttribute('aria-controls', listId);
    const folder = icon(element('span', 'group-folder'), 'folder');
    const heading = element('div', 'group-heading');
    const titleLine = element('div', 'group-title-line');
    titleLine.append(element('h2', 'group-title', group.title), element('span', 'group-count', `${tabs.length} 个页面`));
    const meta = element('p', 'group-meta');
    meta.append(
      element('span', '', `创建于 ${formatTime(group.createdAt, true)}`),
      element('span', '', `最近保存 ${formatTime(group.updatedAt, true)}`),
      element('span', '', `来源：${displayDevice(data.state, group, labels)}`)
    );
    heading.append(titleLine, meta);
    const actions = element('div', 'group-actions');
    actions.append(
      iconButton('restore', `恢复分组 ${group.title} 的全部页面`, async () => {
        const ids = tabs.map(tab=>tab.id);
        const restore = async () => {
          const result = await api('restore', { ids });
          toast(`已恢复 ${result.restored} 个页面${result.failed ? `，${result.failed} 个未能打开` : '，收藏会保留'}`, Boolean(result.failed));
        };
        if (ids.length > 20) askDelete('恢复这个分组？', `将打开 ${ids.length} 个新标签页，保存的记录会继续保留。`, restore);
        else await restore();
      }),
      iconButton('download', `导出分组 ${group.title} 为 Markdown`, async () => exportMd(group.id)),
    );
    const menu = element('details', 'group-menu');
    const summary = icon(element('summary', 'icon-button'), 'more');
    summary.title = `更多操作：${group.title}`;
    summary.setAttribute('aria-label', `更多操作：${group.title}`);
    const menuList = element('div', 'group-menu-list');
    menuList.append(
      button('重命名', `重命名分组 ${group.title}`, async () => {
        menu.open = false;
        renameId = group.id; $('rename-input').value = group.title; $('rename-dialog').showModal(); $('rename-input').select();
      }),
      button('删除分组', `删除分组 ${group.title}`, async () => {
        menu.open = false;
        askDelete('删除整个分组？', `将删除“${group.title}”中的所有收藏，包含被筛选隐藏的页面。删除会在同步时传到其他设备。`, async () => {
          await api('delete-group', { groupId: group.id }); await refresh(); toast('已删除分组');
        });
      }, 'button button-quiet danger')
    );
    menu.append(summary, menuList);
    actions.append(menu);
    header.append(collapse, folder, heading, actions);
    const list = element('ul', 'tab-list');
    list.id = listId;
    list.hidden = collapsed;
    for (const tab of tabs) list.append(renderTab(tab, labels));
    card.append(header, list); fragment.append(card);
  }
  $('groups').replaceChildren(fragment);
  $('empty-state').hidden = groups.length > 0;
  $('empty-state').classList.toggle('filtered', active.length > 0);
  $('result-summary').textContent = active.length === filtered.length ? `共 ${groups.length} 个分组 · ${filtered.length} 个页面` : `找到 ${filtered.length} 个页面 · ${groups.length} 个分组`;
  const emptyTitle = $('empty-state').querySelector('h2, h3');
  const emptyText = $('empty-state').querySelector('p');
  if (emptyTitle) emptyTitle.textContent = active.length ? '没有找到匹配的页面' : '下一次阅读，从这里继续';
  if (emptyText) emptyText.textContent = active.length ? '试试其他关键词，或切换到全部设备。' : '打开想保留的网页，点击「保存当前窗口」，把标签收进一个清爽的分组。';
}

function exportMd(groupId) {
  const md = exportMarkdown(data.state, { groupId });
  download(`savetab-${new Date().toISOString().slice(0,10)}${groupId ? '-group' : ''}.md`, md, 'text/markdown;charset=utf-8');
  toast('Markdown 已导出，包含标题、链接和全部保存日期');
}

function openSettings() {
  if (!data) return;
  $('device-name').value = data.settings.deviceName;
  $('dav-url').value = data.settings.webdav.url;
  $('dav-user').value = data.settings.webdav.username;
  $('dav-password').value = data.settings.webdav.password;
  $('auto-sync').checked = data.settings.autoSync;
  $('include-pinned').checked = data.settings.includePinned;
  renderLegacyDeviceNames();
  $('settings-error').textContent = '';
  if (!$('settings-dialog').open) $('settings-dialog').showModal();
}

function renderLegacyDeviceNames() {
  const section = $('legacy-device-section');
  const options = $('legacy-device-options');
  const names = legacyDeviceNames(data.state);
  section.hidden = names.length === 0;
  options.replaceChildren(...names.map((name, index) => {
    const id = `legacy-device-name-${index}`;
    const label = element('label', 'checkbox-label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = id;
    input.name = 'legacy-device-names';
    input.value = name;
    const text = element('span', '', name);
    label.htmlFor = id;
    label.append(input, text);
    return label;
  }));
}

for (const scope of ['window', 'all']) $('save-' + scope).addEventListener('click', event => action(event.currentTarget, async () => {
  const result = await api('capture', { scope, close: $('capture-close').checked });
  await refresh();
  toast(`已保存 ${result.saved} 个页面${result.duplicates ? `，合并 ${result.duplicates} 条已有收藏` : ''}${result.closed ? `，收起 ${result.closed} 个标签` : ''}`);
}));
$('search').addEventListener('input', renderGroups);
$('device-filter').addEventListener('change', renderGroups);
$('sort-order').addEventListener('change', renderGroups);
$('export-md').addEventListener('click', () => exportMd());
$('export-json').addEventListener('click', () => {
  download(`savetab-backup-${new Date().toISOString().slice(0,10)}.json`, JSON.stringify(data.state, null, 2), 'application/json'); toast('JSON 备份已导出，不包含 WebDAV 密码');
});
$('settings-open').addEventListener('click', openSettings);
for (const id of ['settings-close', 'settings-cancel']) $(id).addEventListener('click', () => $('settings-dialog').close());
$('settings-form').addEventListener('submit', async event => {
  event.preventDefault();
  const settings = {
    deviceName: $('device-name').value.trim(),
    webdav: { url: $('dav-url').value.trim(), username: $('dav-user').value, password: $('dav-password').value },
    autoSync: $('auto-sync').checked,
    includePinned: $('include-pinned').checked,
    legacyDeviceNames: [...document.querySelectorAll('#legacy-device-options input[name="legacy-device-names"]:checked')].map(input => input.value)
  };
  // Request within this user gesture; do not defer until a background message.
  let grant;
  try {
    if (settings.webdav.url) {
      const target = new URL(resolveWebDavUrl(settings.webdav.url));
      grant = chrome.permissions.request({ origins: [`${target.origin}/*`] });
    }
  } catch (error) { $('settings-error').textContent = error.message; return; }
  await action($('settings-save'), async () => {
    if (grant && !await grant) { $('settings-error').textContent = '站点权限未授权，设置尚未保存。'; return; }
    try {
      await api('settings-save', { settings });
      await refresh(); $('settings-dialog').close(); toast('设置已保存');
    } catch (error) { $('settings-error').textContent = error.message; }
  });
});
$('sync-button').addEventListener('click', event => {
  if (!data.settings.webdav.url) { openSettings(); return; }
  void action(event.currentTarget, async () => { await api('sync'); await refresh(); toast('各设备的收藏已合并同步'); });
});
$('rename-cancel').addEventListener('click', () => $('rename-dialog').close());
$('rename-form').addEventListener('submit', event => {
  event.preventDefault();
  void action($('rename-submit'), async () => {
    await api('rename-group', { groupId: renameId, title: $('rename-input').value });
    $('rename-dialog').close(); await refresh(); toast('分组名称已更新');
  });
});
$('confirm-cancel').addEventListener('click', () => { confirmAction = null; $('confirm-dialog').close(); });
$('confirm-accept').addEventListener('click', event => action(event.currentTarget, async () => {
  const operation = confirmAction; confirmAction = null;
  if (operation) await operation();
  $('confirm-dialog').close();
}));
$('import-open').addEventListener('click', () => {
  $('import-dialog').querySelector('.dialog-error')?.remove();
  $('import-dialog').showModal();
});
$('import-cancel').addEventListener('click', () => $('import-dialog').close());
$('import-file').addEventListener('change', event => action(null, async () => {
  const file = event.target.files[0];
  if (!file) return;
  if (file.size > 20_000_000) throw new Error('文件超过 20 MB，请拆分后导入');
  $('import-text').value = await file.text();
  event.target.value = '';
}));
$('import-submit').addEventListener('click', event => action(event.currentTarget, async () => {
  const result = await api('import', { text: $('import-text').value });
  $('import-dialog').close(); $('import-text').value = ''; await refresh(); toast(`已导入 ${result.imported} 条记录，并与现有收藏去重合并`);
}));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !(changes.state || changes.syncStatus || changes.settings || changes.uiState)) return;
  if (!data) { void refresh().catch(error => toast(error.message, true)); return; }
  if (changes.state?.newValue) data.state = changes.state.newValue;
  if (changes.syncStatus?.newValue) data.syncStatus = changes.syncStatus.newValue;
  if (changes.settings?.newValue) data.settings = changes.settings.newValue;
  if (changes.uiState?.newValue) uiState = normalizeUiState(changes.uiState.newValue);
  render();
});
window.addEventListener('hashchange', () => { if (location.hash === '#settings') openSettings(); });
window.addEventListener('keydown', event => {
  if (event.key === '/' && !document.querySelector('dialog[open]') && !['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)) { event.preventDefault(); $('search').focus(); }
});
const shell = document.querySelector('.app-shell');
shell.inert = true;
shell.setAttribute('aria-busy', 'true');
try {
  await refresh();
  shell.inert = false;
  shell.setAttribute('aria-busy', 'false');
  document.documentElement.dataset.ready = 'true';
  if (location.hash === '#settings') openSettings();
} catch (error) { toast(error.message, true); }
