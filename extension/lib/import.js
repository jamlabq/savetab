import { captureTabs, emptyState, normalizeUrl, validateState } from './model.js';

export function importData(text, options = {}) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('导入内容为空');
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) return validateState(JSON.parse(trimmed));
  const tabs = [];
  for (const rawLine of trimmed.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(/^(https?:\/\/\S+?)(?:\s+\|\s*(.*))?$/i);
    if (!match) throw new Error(`无法识别导入行：${line}`);
    const url = match[1];
    const title = (match[2] || url).trim();
    if (!/^https?:/i.test(url)) throw new Error(`导入行不是 HTTP(S) URL：${url}`);
    normalizeUrl(url);
    tabs.push({ url, title });
  }
  if (tabs.length === 0) throw new Error('没有可导入的页面');
  return captureTabs(emptyState(), tabs, { at: options.at, deviceId: options.deviceId, deviceName: options.deviceName || '导入设备', groupTitle: options.groupTitle || '导入内容' }).state;
}
