import { captureTabs, emptyState, normalizeUrl, validateState } from './model.js';

const URI_SCHEME = /^[a-z][a-z\d+.-]*:/i;

function importedTitle(url, explicitTitle, fallbackTitle = url) {
  const title = typeof explicitTitle === 'string' ? explicitTitle.trim() : '';
  if (title) return title;
  if (!/^file:/i.test(url)) return fallbackTitle;
  try {
    const path = new URL(url).pathname.replaceAll('\\', '/').replace(/\/+$/, '');
    const filename = path.split('/').filter(Boolean).at(-1);
    if (!filename) return url;
    return decodeURIComponent(filename) || url;
  } catch {
    return url;
  }
}

export function importData(text, options = {}) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('导入内容为空');
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) return validateState(JSON.parse(trimmed));
  const tabs = [];
  for (const rawLine of trimmed.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(/^((?:https?|file):\/\/\S+?)(?:\s+\|\s*(.*))?$/i);
    if (!match) {
      if (URI_SCHEME.test(line)) continue;
      throw new Error(`无法识别导入行：${line}`);
    }
    const rawUrl = match[1];
    const url = normalizeUrl(rawUrl);
    const title = importedTitle(url, match[2], rawUrl);
    tabs.push({ url, title });
  }
  if (tabs.length === 0) throw new Error('没有可导入的页面');
  return captureTabs(emptyState(), tabs, {
    at: options.at,
    deviceId: options.deviceId,
    deviceName: options.deviceName || '导入设备',
    groupId: options.groupId,
    groupTitle: options.groupTitle || '导入内容',
    allowFile: true
  }).state;
}
