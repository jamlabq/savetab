import { isActive, validateState } from './model.js';
import { deviceKey, deviceName, deviceSources } from './devices.js';

function escapeText(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\\/g, '\\\\')
    .replace(/([\[\]_*`~])/g, '\\$1')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

function formatDate(value) {
  return new Date(value).toISOString();
}

function preserveDeviceMetadata(inputState, state) {
  const rawGroups = new Map(Array.isArray(inputState?.groups) ? inputState.groups.map(group => [group.id, group]) : []);
  const rawTabs = new Map(Array.isArray(inputState?.tabs) ? inputState.tabs.map(tab => [tab.id, tab]) : []);
  const copyDeviceId = (raw, normalized) => {
    const result = { ...normalized };
    if (!raw || !Object.prototype.hasOwnProperty.call(raw, 'deviceId')) return result;
    if (typeof raw.deviceId === 'string' && raw.deviceId.trim()) result.deviceId = raw.deviceId.trim();
    else delete result.deviceId;
    return result;
  };
  return {
    ...state,
    ...(Array.isArray(state.devices) ? { devices: state.devices } : Array.isArray(inputState?.devices) ? { devices: inputState.devices } : {}),
    groups: state.groups.map(group => copyDeviceId(rawGroups.get(group.id), group)),
    tabs: state.tabs.map(tab => {
      const rawTab = rawTabs.get(tab.id);
      const rawSaves = new Map(Array.isArray(rawTab?.saves) ? rawTab.saves.map(save => [save.id, save]) : []);
      return {
        ...tab,
        saves: tab.saves.map(save => copyDeviceId(rawSaves.get(save.id), save))
      };
    })
  };
}

export function exportMarkdown(inputState, options = {}) {
  const state = preserveDeviceMetadata(inputState, validateState(inputState));
  const groups = new Map(state.groups.map(group => [group.id, group]));
  const sourceLabels = new Map(deviceSources(state).map(source => [source.key, source.label]));
  const displayDevice = source => sourceLabels.get(deviceKey(source)) || deviceName(state, source);
  const tabs = state.tabs.filter(isActive).filter(tab => !options.groupId || tab.groupId === options.groupId).sort((a, b) => {
    const groupA = groups.get(a.groupId)?.title || '';
    const groupB = groups.get(b.groupId)?.title || '';
    return groupA.localeCompare(groupB, 'zh-CN') || a.title.localeCompare(b.title, 'zh-CN') || a.url.localeCompare(b.url);
  });
  const lines = ['# SaveTab 导出', '', `导出时间：${formatDate(options.at || new Date().toISOString())}`, ''];
  let currentGroup = null;
  for (const tab of tabs) {
    const group = groups.get(tab.groupId);
    const groupTitle = group?.title || '未命名分组';
    if (groupTitle !== currentGroup) {
      if (currentGroup !== null) lines.push('');
      lines.push(`## ${escapeText(groupTitle)}`, '');
      currentGroup = groupTitle;
    }
    const first = tab.saves[0];
    const last = tab.saves[tab.saves.length - 1];
    const devices = [...new Map(tab.saves.map(event => [deviceKey(event), displayDevice(event)])).values()].sort((a, b) => a.localeCompare(b, 'zh-CN'));
    // Angle-bracket destinations allow literal parentheses without changing URLs.
    lines.push(`- [${escapeText(tab.title)}](<${tab.url}>)`);
    lines.push(`  - 首次保存：${formatDate(first.at)}`);
    lines.push(`  - 最近保存：${formatDate(last.at)}`);
    lines.push(`  - 保存次数：${tab.saves.length}`);
    lines.push(`  - 保存设备：${devices.map(escapeText).join('、')}`);
    lines.push('  - 保存记录：');
    for (const event of tab.saves) lines.push(`    - ${formatDate(event.at)}（${escapeText(displayDevice(event))}）`);
  }
  if (tabs.length === 0) lines.push('暂无保存的页面。');
  return `${lines.join('\n')}\n`;
}
