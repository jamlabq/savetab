function sourceId(source) {
  if (typeof source?.deviceId === 'string' && source.deviceId.trim()) return source.deviceId.trim();
  if (typeof source?.key === 'string' && source.key.startsWith('device:')) return source.key.slice('device:'.length);
  if (typeof source?.id === 'string' && source.id.trim() && typeof source?.name === 'string') return source.id.trim();
  return '';
}

function sourceSnapshotName(source) {
  if (typeof source === 'string') {
    if (source.startsWith('legacy:')) return source.slice('legacy:'.length) || '未知设备';
    return source.trim() || '未知设备';
  }
  if (typeof source?.key === 'string' && source.key.startsWith('legacy:')) return source.key.slice('legacy:'.length) || '未知设备';
  const value = source?.deviceName ?? source?.name;
  return typeof value === 'string' && value.trim() ? value.trim() : '未知设备';
}

function updatedAtValue(value) {
  const time = Date.parse(value || '');
  return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
}

function registryById(state) {
  const registry = new Map();
  for (const device of Array.isArray(state?.devices) ? state.devices : []) {
    if (!device || typeof device.id !== 'string' || !device.id.trim()) continue;
    const id = device.id.trim();
    const name = typeof device.name === 'string' && device.name.trim() ? device.name.trim() : '';
    if (!name) continue;
    const previous = registry.get(id);
    if (!previous || updatedAtValue(device.updatedAt) > updatedAtValue(previous.updatedAt) || (
      updatedAtValue(device.updatedAt) === updatedAtValue(previous.updatedAt) && name > previous.name
    )) registry.set(id, { name, updatedAt: device.updatedAt || '' });
  }
  return registry;
}

function isActiveTab(tab) {
  if (!tab || !Array.isArray(tab.saves) || tab.saves.length === 0) return false;
  if (!tab.deletedAt) return true;
  const deletedAt = Date.parse(tab.deletedAt);
  return tab.saves.some(save => Date.parse(save.at) > deletedAt);
}

export function deviceKey(source) {
  if (typeof source === 'string' && /^(?:device|legacy):/.test(source)) return source;
  if (typeof source?.key === 'string' && /^(?:device|legacy):/.test(source.key)) return source.key;
  const id = sourceId(source);
  return id ? `device:${id}` : `legacy:${sourceSnapshotName(source)}`;
}

export function deviceName(state, source) {
  const id = sourceId(source) || (typeof source === 'string' && source.startsWith('device:') ? source.slice('device:'.length) : '');
  if (id) return registryById(state).get(id)?.name || sourceSnapshotName(source);
  return sourceSnapshotName(source);
}

export function deviceSources(state) {
  const byKey = new Map();
  for (const tab of Array.isArray(state?.tabs) ? state.tabs : []) {
    if (!isActiveTab(tab)) continue;
    for (const save of tab.saves) {
      const key = deviceKey(save);
      if (!byKey.has(key)) byKey.set(key, { key, name: deviceName(state, save) });
    }
  }

  const sources = [...byKey.values()].sort((left, right) => left.name.localeCompare(right.name, 'zh-CN') || left.key.localeCompare(right.key));
  const sameNameCount = new Map();
  for (const source of sources) sameNameCount.set(source.name, (sameNameCount.get(source.name) || 0) + 1);
  const sameNameIndex = new Map();
  return sources.map(source => {
    const count = sameNameCount.get(source.name);
    if (count === 1) return { ...source, label: source.name };
    const index = (sameNameIndex.get(source.name) || 0) + 1;
    sameNameIndex.set(source.name, index);
    return { ...source, label: `${source.name}（${index}）` };
  });
}

export function legacyDeviceNames(state) {
  const names = new Set();
  for (const group of Array.isArray(state?.groups) ? state.groups : []) if (!sourceId(group)) names.add(sourceSnapshotName(group));
  for (const tab of Array.isArray(state?.tabs) ? state.tabs : []) {
    for (const save of Array.isArray(tab.saves) ? tab.saves : []) if (!sourceId(save)) names.add(sourceSnapshotName(save));
  }
  return [...names].sort((left, right) => left.localeCompare(right, 'zh-CN'));
}
