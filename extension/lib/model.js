const TRACKING_PARAMETERS = /^(utm_[^=]+|fbclid|gclid|dclid|msclkid|_ga|_gl)$/i;

export const SCHEMA_VERSION = 1;

function clone(value) {
  return structuredClone(value);
}

function makeId(prefix = 'id') {
  if (globalThis.crypto?.randomUUID) return `${prefix}-${globalThis.crypto.randomUUID()}`;
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function assertIso(value, label) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) || Number.isNaN(Date.parse(value))) throw new Error(`${label}不是有效时间`);
}

function assertNonEmptyString(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label}不能为空`);
}

function validateFaviconUrl(value) {
  assertNonEmptyString(value, 'favicon URL');
  const raw = value.trim();
  if (raw.length > 2_000_000) throw new Error('favicon URL过长');
  if (/^data:image\//i.test(raw)) return raw;
  let url;
  try { url = new URL(raw); } catch { throw new Error('favicon URL 无效'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('favicon URL 协议无效');
  return url.href;
}

function safeFaviconUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  try { return validateFaviconUrl(value); } catch { return undefined; }
}

export function normalizeUrl(raw) {
  assertNonEmptyString(raw, 'URL');
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error('URL 无效');
  }
  if (!['http:', 'https:', 'file:'].includes(url.protocol)) throw new Error('只支持 HTTP(S) 或 file:// 页面');
  url.username = '';
  url.password = '';
  url.hostname = url.hostname.toLowerCase();
  if ((url.protocol === 'https:' && url.port === '443') || (url.protocol === 'http:' && url.port === '80')) url.port = '';
  const query = url.search.slice(1).split('&').filter(part => {
    let key;
    try { key = decodeURIComponent(part.split('=')[0].replace(/\+/g, ' ')); } catch { return true; }
    return !TRACKING_PARAMETERS.test(key);
  }).join('&');
  url.search = query ? `?${query}` : '';
  return url.href;
}

export function emptyState() {
  return { schemaVersion: SCHEMA_VERSION, groups: [], tabs: [], devices: [] };
}

function validateSaveEvent(event) {
  if (!event || typeof event !== 'object') throw new Error('保存记录格式无效');
  assertNonEmptyString(event.id, '保存记录 ID');
  assertIso(event.at, '保存时间');
  assertNonEmptyString(event.deviceName, '设备名');
  const result = { id: event.id, at: new Date(event.at).toISOString(), deviceName: event.deviceName };
  if (event.deviceId !== undefined) {
    assertNonEmptyString(event.deviceId, '设备 ID');
    result.deviceId = event.deviceId.trim();
  }
  return result;
}

function validateGroup(group) {
  if (!group || typeof group !== 'object') throw new Error('分组格式无效');
  assertNonEmptyString(group.id, '分组 ID');
  assertNonEmptyString(group.title, '分组名称');
  assertIso(group.createdAt, '分组创建时间');
  assertIso(group.updatedAt, '分组更新时间');
  if (group.deletedAt !== null) assertIso(group.deletedAt, '分组删除时间');
  const result = {
    id: group.id,
    title: group.title,
    createdAt: new Date(group.createdAt).toISOString(),
    updatedAt: new Date(group.updatedAt).toISOString(),
    deviceName: typeof group.deviceName === 'string' && group.deviceName.trim() ? group.deviceName : '未知设备',
    deletedAt: group.deletedAt ? new Date(group.deletedAt).toISOString() : null
  };
  if (group.deviceId !== undefined) {
    assertNonEmptyString(group.deviceId, '设备 ID');
    result.deviceId = group.deviceId.trim();
  }
  return result;
}

function validateDevice(device) {
  if (!device || typeof device !== 'object') throw new Error('设备格式无效');
  assertNonEmptyString(device.id, '设备 ID');
  assertNonEmptyString(device.name, '设备名');
  assertIso(device.updatedAt, '设备更新时间');
  return {
    id: device.id.trim(),
    name: device.name.trim().slice(0, 80),
    updatedAt: new Date(device.updatedAt).toISOString()
  };
}

function validateTab(tab, groupIds) {
  if (!tab || typeof tab !== 'object') throw new Error('标签格式无效');
  assertNonEmptyString(tab.id, '标签 ID');
  const url = normalizeUrl(tab.url);
  if (tab.id !== url) throw new Error('标签 ID 必须是规范化 URL');
  if (typeof tab.title !== 'string') throw new Error('标题必须是文本');
  assertNonEmptyString(tab.groupId, '标签分组');
  if (!groupIds.has(tab.groupId)) throw new Error('标签引用了不存在的分组');
  assertIso(tab.createdAt, '标签创建时间');
  assertIso(tab.updatedAt, '标签更新时间');
  if (tab.deletedAt !== null) assertIso(tab.deletedAt, '标签删除时间');
  if (!Array.isArray(tab.saves) || tab.saves.length === 0) throw new Error('标签必须至少有一次保存记录');
  const saves = tab.saves.map(validateSaveEvent).sort((a,b) => compareTime(a.at,b.at) || compareId(a.id,b.id));
  const ids = new Set();
  for (const event of saves) {
    if (ids.has(event.id)) throw new Error('保存记录 ID 重复');
    ids.add(event.id);
  }
  return {
    id: url,
    url,
    title: String(tab.title || url).trim(),
    ...(tab.faviconUrl !== undefined ? { faviconUrl: validateFaviconUrl(tab.faviconUrl) } : {}),
    groupId: tab.groupId,
    createdAt: new Date(tab.createdAt).toISOString(),
    updatedAt: new Date(tab.updatedAt).toISOString(),
    saves,
    deletedAt: tab.deletedAt ? new Date(tab.deletedAt).toISOString() : null
  };
}

export function validateState(value) {
  if (!value || typeof value !== 'object') throw new Error('数据格式无效');
  if (value.schemaVersion !== SCHEMA_VERSION) throw new Error(`不支持的数据版本：${value.schemaVersion}`);
  if (!Array.isArray(value.groups) || !Array.isArray(value.tabs)) throw new Error('数据缺少分组或标签列表');
  if (value.devices !== undefined && !Array.isArray(value.devices)) throw new Error('设备列表格式无效');
  const devices = (value.devices || []).map(validateDevice);
  if (new Set(devices.map(device => device.id)).size !== devices.length) throw new Error('设备 ID 重复');
  const groups = value.groups.map(validateGroup);
  const groupIds = new Set(groups.map(group => group.id));
  if (groupIds.size !== groups.length) throw new Error('分组 ID 重复');
  const tabs = value.tabs.map(tab => validateTab(tab, groupIds));
  const tabIds = new Set(tabs.map(tab => tab.id));
  if (tabIds.size !== tabs.length) throw new Error('标签 URL 重复');
  groups.sort((a,b)=>compareTime(a.createdAt,b.createdAt)||compareId(a.id,b.id));
  tabs.sort((a,b)=>compareTime(b.updatedAt,a.updatedAt)||compareId(a.id,b.id));
  devices.sort((a, b) => compareId(a.id, b.id));
  return { schemaVersion: SCHEMA_VERSION, groups, tabs, devices };
}

function compareTime(a, b) {
  return Date.parse(a) - Date.parse(b);
}

// Canonical state must use the same ordering on every device/OS locale.
function compareId(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function maxDate(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return compareTime(a, b) >= 0 ? a : b;
}

function chooseLatest(a, b) {
  const byTime = compareTime(a.updatedAt, b.updatedAt);
  if (byTime !== 0) return byTime > 0 ? a : b;
  const fields = value => JSON.stringify([value.title, value.groupId || '', value.deviceName || '']);
  return fields(a) >= fields(b) ? a : b;
}

function mergeGroup(a, b) {
  const latest = chooseLatest(a, b);
  const result = { ...latest, createdAt: compareTime(a.createdAt, b.createdAt) <= 0 ? a.createdAt : b.createdAt, deletedAt: maxDate(a.deletedAt, b.deletedAt) };
  if (!result.deviceId && (a.deviceId || b.deviceId)) result.deviceId = a.deviceId || b.deviceId;
  return result;
}

function mergeTab(a, b) {
  const latest = chooseLatest(a, b);
  const events = new Map();
  for (const event of [...a.saves, ...b.saves]) {
    const existing = events.get(event.id);
    if (!existing || (!existing.deviceId && event.deviceId) || (
      existing.deviceId === event.deviceId && JSON.stringify(event) > JSON.stringify(existing)
    )) events.set(event.id, event);
  }
  const result = {
    ...latest,
    id: a.id,
    url: a.url,
    createdAt: compareTime(a.createdAt, b.createdAt) <= 0 ? a.createdAt : b.createdAt,
    saves: [...events.values()].sort((left, right) => compareTime(left.at, right.at) || compareId(left.id, right.id)),
    deletedAt: maxDate(a.deletedAt, b.deletedAt)
  };
  if (!result.faviconUrl && (a.faviconUrl || b.faviconUrl)) result.faviconUrl = a.faviconUrl || b.faviconUrl;
  return result;
}

export function isActive(tab) {
  if (!tab || !Array.isArray(tab.saves) || tab.saves.length === 0) return false;
  if (!tab.deletedAt) return true;
  return tab.saves.some(event => compareTime(event.at, tab.deletedAt) > 0);
}

export function mergeStates(left, right) {
  const a = validateState(left);
  const b = validateState(right);
  const groups = new Map(a.groups.map(group => [group.id, group]));
  for (const group of b.groups) groups.set(group.id, groups.has(group.id) ? mergeGroup(groups.get(group.id), group) : clone(group));
  const tabs = new Map(a.tabs.map(tab => [tab.id, tab]));
  for (const tab of b.tabs) tabs.set(tab.id, tabs.has(tab.id) ? mergeTab(tabs.get(tab.id), tab) : clone(tab));
  const state = {
    schemaVersion: SCHEMA_VERSION,
    groups: [...groups.values()].sort((x, y) => compareTime(x.createdAt, y.createdAt) || compareId(x.id, y.id)),
    tabs: [...tabs.values()].sort((x, y) => compareTime(y.updatedAt, x.updatedAt) || compareId(x.id, y.id)),
    devices: mergeDevices(a.devices, b.devices)
  };
  for (const group of state.groups) ensureDevice(state.devices, group.deviceId, group.deviceName, group.updatedAt);
  for (const tab of state.tabs) for (const event of tab.saves) ensureDevice(state.devices, event.deviceId, event.deviceName, event.at);
  return validateState(state);
}

function compareDevice(a, b) {
  return compareTime(a.updatedAt, b.updatedAt) || compareId(a.name, b.name);
}

function mergeDevices(left = [], right = []) {
  const devices = new Map();
  for (const device of [...left, ...right]) {
    const existing = devices.get(device.id);
    if (!existing || compareDevice(device, existing) > 0) devices.set(device.id, device);
  }
  return [...devices.values()];
}

function addDeviceFromSource(devices, id, name, updatedAt) {
  if (!id || !name) return;
  const existing = devices.find(device => device.id === id);
  if (!existing) {
    devices.push({ id, name, updatedAt });
    return;
  }
  if (existing.name !== name && (compareTime(updatedAt, existing.updatedAt) > 0 || (updatedAt === existing.updatedAt && name > existing.name))) {
    existing.name = name;
    existing.updatedAt = updatedAt;
  }
}

function ensureDevice(devices, id, name, updatedAt) {
  if (!id || !name || devices.some(device => device.id === id)) return;
  devices.push({ id, name, updatedAt });
}

function normalizeAt(at) {
  const value = at || new Date().toISOString();
  assertIso(value, '操作时间');
  return new Date(value).toISOString();
}

function defaultGroupTitle(at) {
  return `保存于 ${new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at))}`;
}

function addGroup(state, options, at) {
  const id = options.groupId || makeId('group');
  const existing = state.groups.find(group => group.id === id);
  if (existing) return { state, group: existing };
  const group = {
    id,
    title: String(options.groupTitle || defaultGroupTitle(at)).trim().slice(0, 120),
    createdAt: at,
    updatedAt: at,
    deviceName: String(options.deviceName || '未知设备').trim().slice(0, 80) || '未知设备',
    deletedAt: null
  };
  if (options.deviceId) group.deviceId = options.deviceId;
  return { state: { ...state, groups: [...state.groups, group] }, group };
}

function isCapturable(rawTab, options) {
  if (!rawTab || typeof rawTab.url !== 'string') return false;
  const isHttp = /^https?:\/\//i.test(rawTab.url);
  const isFile = options.allowFile === true && /^file:\/\//i.test(rawTab.url);
  if (!isHttp && !isFile) return false;
  if (options.skipPinned && rawTab.pinned) return false;
  if (options.skipIncognito && rawTab.incognito) return false;
  return true;
}

export function captureTabs(inputState, rawTabs, options = {}) {
  let state = validateState(inputState);
  const at = normalizeAt(options.at);
  const deviceName = String(options.deviceName || '未知设备').trim().slice(0, 80) || '未知设备';
  const deviceId = typeof options.deviceId === 'string' && options.deviceId.trim() ? options.deviceId.trim() : undefined;
  const candidates = [];
  const seen = new Set();
  for (const rawTab of rawTabs || []) {
    if (!isCapturable(rawTab, options)) continue;
    let url;
    try { url = normalizeUrl(rawTab.url); } catch { continue; }
    if (seen.has(url)) continue;
    seen.add(url);
    const faviconUrl = safeFaviconUrl(rawTab.favIconUrl);
    candidates.push({ url, title: String(rawTab.title || url).trim() || url, ...(faviconUrl ? { faviconUrl } : {}) });
  }
  if (candidates.length === 0) return { state, added: 0, duplicates: 0, saved: 0, groupId: null };
  const groupResult = addGroup(state, { ...options, deviceName }, at);
  state = groupResult.state;
  const tabs = [...state.tabs];
  let added = 0;
  let duplicates = 0;
  for (const candidate of candidates) {
    const existingIndex = tabs.findIndex(tab => tab.id === candidate.url);
    const event = { id: makeId('save'), at, deviceName };
    if (deviceId) event.deviceId = deviceId;
    if (existingIndex < 0) {
      tabs.push({ id: candidate.url, url: candidate.url, title: candidate.title, ...(candidate.faviconUrl ? { faviconUrl: candidate.faviconUrl } : {}), groupId: groupResult.group.id, createdAt: at, updatedAt: at, saves: [event], deletedAt: null });
      added++;
      continue;
    }
    const current = tabs[existingIndex];
    tabs[existingIndex] = { ...current, title: candidate.title, ...(candidate.faviconUrl ? { faviconUrl: candidate.faviconUrl } : {}), groupId: groupResult.group.id, updatedAt: at, saves: [...current.saves, event], deletedAt: current.deletedAt };
    duplicates++;
  }
  const groups = state.groups.map(group => group.id === groupResult.group.id ? {
    ...group,
    updatedAt: at,
    deletedAt: null,
    ...(deviceId ? { deviceId } : {})
  } : group);
  const devices = [...state.devices];
  if (deviceId) addDeviceFromSource(devices, deviceId, deviceName, at);
  return { state: validateState({ ...state, groups, tabs, devices }), added, duplicates, saved: candidates.length, groupId: groupResult.group.id };
}

/** Associate selected legacy display names with this browser's stable device ID. */
export function migrateDeviceState(inputState, { deviceId, deviceName, legacyDeviceNames = [], at } = {}) {
  const state = validateState(inputState);
  assertNonEmptyString(deviceId, '设备 ID');
  assertNonEmptyString(deviceName, '设备名');
  const updatedAt = normalizeAt(at);
  const names = new Set((Array.isArray(legacyDeviceNames) ? legacyDeviceNames : [])
    .filter(name => typeof name === 'string' && name.trim())
    .map(name => name.trim()));
  const groups = state.groups.map(group => (
    !group.deviceId && names.has(group.deviceName) ? { ...group, deviceId: deviceId.trim() } : group
  ));
  const tabs = state.tabs.map(tab => ({
    ...tab,
    saves: tab.saves.map(event => (
      !event.deviceId && names.has(event.deviceName) ? { ...event, deviceId: deviceId.trim() } : event
    ))
  }));
  const devices = [...state.devices];
  addDeviceFromSource(devices, deviceId.trim(), deviceName.trim().slice(0, 80), updatedAt);
  return validateState({ ...state, groups, tabs, devices });
}

export function deleteTabs(inputState, ids, at) {
  const state = validateState(inputState);
  const deletedAt = normalizeAt(at);
  const idSet = new Set(ids || []);
  return validateState({ ...state, tabs: state.tabs.map(tab => idSet.has(tab.id) ? { ...tab, deletedAt: maxDate(tab.deletedAt, deletedAt) } : tab) });
}

export function deleteGroup(inputState, groupId, at) {
  const state = validateState(inputState);
  const deletedAt = normalizeAt(at);
  return validateState({
    ...state,
    groups: state.groups.map(group => group.id === groupId ? { ...group, deletedAt: maxDate(group.deletedAt, deletedAt) } : group),
    tabs: state.tabs.map(tab => tab.groupId === groupId ? { ...tab, deletedAt: maxDate(tab.deletedAt, deletedAt) } : tab)
  });
}

export function renameGroup(inputState, groupId, title, at) {
  const state = validateState(inputState);
  const updatedAt = normalizeAt(at);
  assertNonEmptyString(title, '分组名称');
  if (!state.groups.some(group => group.id === groupId)) throw new Error('分组不存在');
  return validateState({ ...state, groups: state.groups.map(group => group.id === groupId ? { ...group, title: title.trim().slice(0, 120), updatedAt, deletedAt: null } : group) });
}
