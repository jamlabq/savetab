# OneTab `file://` Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 让 SaveTab 的 OneTab 文本导入接受 `file://` 地址，在没有显式标题时显示解码后的本地文件名，并继续使用现有的保存、去重、同步和导出流程。

**Architecture:** 扩展数据模型的 URL 规范化规则，使 `file://` 记录能够通过状态校验和合并；给 `captureTabs()` 增加仅供导入链路使用的 `allowFile` 选项，保持浏览器实时采集仍只接受 HTTP(S)。导入模块负责解析 `file://` 文件名，显式标题优先，解析失败回退为规范化 URL。

**Tech Stack:** Manifest V3 extension, vanilla ES modules, Node.js `node:test`, npm scripts.

---

### Task 1: Add failing regression tests for file URL normalization and import

**Files:**
- Modify: `tests/model.test.js`
- Test: `extension/lib/model.js`, `extension/lib/import.js`

- [x] **Step 1: Add the normalization and direct-capture boundary assertions**

Extend the existing URL normalization test so a file URL is accepted and canonicalized, while an ordinary capture still skips it unless the importer opts in:

```js
test('file URLs normalize for stored data but ordinary browser capture still skips them', () => {
  const fileUrl = 'file:///C:/Docs/%E6%8A%A5%E5%91%8A.pdf';
  assert.equal(normalizeUrl(fileUrl), fileUrl);
  assert.equal(captureTabs(emptyState(), [{ url: fileUrl, title: '报告.pdf' }], { at: earlier }).saved, 0);
});
```

Update the protocol rejection list so it continues to reject `chrome://`, `javascript:`, and malformed values but no longer treats `file:///tmp/a` as invalid.

- [x] **Step 2: Add the OneTab `file://` title and validation tests**

Add one focused test that covers the supported behavior and one focused test for unsupported protocols:

```js
test('OneTab file URL import displays decoded filenames and preserves explicit titles', () => {
  const imported = importData([
    'file:///C:/Docs/%E6%8A%A5%E5%91%8A%20A.pdf',
    'file:///home/user/notes/%E6%B5%8B%E8%AF%95.md | 我的笔记',
    'file:///C:/Docs/%E6%8A%A5%E5%91%8A%20A.pdf'
  ].join('\n'), { at: earlier, deviceName: '导入设备' });

  assert.equal(imported.tabs.length, 2);
  const report = imported.tabs.find(tab => tab.url.endsWith('/%E6%8A%A5%E5%91%8A%20A.pdf'));
  const notes = imported.tabs.find(tab => tab.url.endsWith('/%E6%B5%8B%E8%AF%95.md'));
  assert.equal(report.title, '报告 A.pdf');
  assert.equal(notes.title, '我的笔记');
  assert.equal(report.saves.length, 1);

  const laterImport = importData('file:///C:/Docs/%E6%8A%A5%E5%91%8A%20A.pdf', { at: later, deviceName: '另一台设备' });
  const merged = mergeStates(imported, laterImport);
  assert.equal(merged.tabs.find(tab => tab.id === report.id).saves.length, 2);
});

test('OneTab import still rejects executable and unsupported protocols', () => {
  for (const line of [
    'chrome://settings',
    'javascript:alert(1)',
    'data:text/plain,hello',
    'ftp://example.com/file.txt'
  ]) assert.throws(() => importData(line), /无法识别导入行/);
});
```

Also add cases for a trailing Windows separator and malformed percent encoding. A trailing separator must produce the last non-empty path segment; malformed encoding must fall back to the complete normalized file URL instead of throwing:

```js
test('file URL title extraction has deterministic fallbacks', () => {
  const imported = importData([
    'file:///C:/Docs/Archive/',
    'file:///C:/Docs/%ZZ.txt'
  ].join('\n'), { at: earlier });
  const archive = imported.tabs.find(tab => tab.url.endsWith('/Archive/'));
  const malformed = imported.tabs.find(tab => tab.url.endsWith('/%ZZ.txt'));
  assert.equal(archive.title, 'Archive');
  assert.equal(malformed.title, malformed.url);
});
```

- [x] **Step 3: Run the focused tests and confirm the failure is caused by the missing feature**

Run:

```bash
node --test tests/model.test.js
```

Expected: the new tests fail because `normalizeUrl()` rejects `file:`, the importer only matches HTTP(S), and `captureTabs()` has no importer opt-in. Existing HTTP(S) tests should continue to pass.

### Task 2: Implement file URL support only for the import path

**Files:**
- Modify: `extension/lib/model.js:22-43, 273-279`
- Modify: `extension/lib/import.js:1-22`

- [x] **Step 1: Allow `file:` in URL normalization without changing browser capture defaults**

Change the protocol guard in `normalizeUrl()` to accept exactly `http:`, `https:`, and `file:`:

```js
if (!['http:', 'https:', 'file:'].includes(url.protocol)) throw new Error('只支持 HTTP(S) 或 file:// 页面');
```

Keep the existing credential removal, hostname normalization, default-port removal, tracking-parameter filtering, and fragment preservation. This makes file records valid for `validateState()`, `mergeStates()`, and export while leaving other executable protocols rejected.

- [x] **Step 2: Add an explicit `allowFile` capture option**

Keep the default capture filter HTTP(S)-only and opt into file URLs only when the importer passes `allowFile: true`:

```js
function isCapturable(rawTab, options) {
  if (!rawTab || typeof rawTab.url !== 'string') return false;
  const isHttp = /^https?:\/\//i.test(rawTab.url);
  const isFile = options.allowFile === true && /^file:\/\//i.test(rawTab.url);
  if (!isHttp && !isFile) return false;
  if (options.skipPinned && rawTab.pinned) return false;
  if (options.skipIncognito && rawTab.incognito) return false;
  return true;
}
```

Do not change `extension/lib/browser.js`; its existing HTTP(S) filter remains an additional guard for live browser saves.

- [x] **Step 3: Add file-name extraction to the importer**

Add a private helper in `extension/lib/import.js` that receives the normalized URL and returns the display title:

```js
function importedTitle(url, explicitTitle) {
  const title = typeof explicitTitle === 'string' ? explicitTitle.trim() : '';
  if (title) return title;
  if (!/^file:/i.test(url)) return url;

  try {
    const path = new URL(url).pathname.replaceAll('\\', '/').replace(/\/+$/, '');
    const filename = path.split('/').filter(Boolean).at(-1);
    if (!filename) return url;
    return decodeURIComponent(filename) || url;
  } catch {
    return url;
  }
}
```

Update the line matcher to accept `file://` in addition to HTTP(S), normalize each URL before storing it, use `importedTitle()` when no explicit title is present, and pass `allowFile: true` to `captureTabs()`:

```js
const match = line.match(/^((?:https?|file):\/\/\S+?)(?:\s+\|\s*(.*))?$/i);
if (!match) throw new Error(`无法识别导入行：${line}`);
const url = normalizeUrl(match[1]);
const title = importedTitle(url, match[2]);
tabs.push({ url, title });
```

The JSON import branch remains unchanged and now accepts file records through the expanded `normalizeUrl()` validation.

- [x] **Step 4: Run the focused tests and confirm they pass**

Run:

```bash
node --test tests/model.test.js
```

Expected: all model and import tests pass, including the new file URL cases, while the direct-capture boundary assertion confirms `file://` is still skipped without `allowFile`.

### Task 3: Update user-facing documentation and run the full verification suite

**Files:**
- Modify: `README.md:67`
- Modify: `CHANGELOG.md`

- [x] **Step 1: Document the supported OneTab import syntax**

Update the import description to state that OneTab text accepts HTTP(S) and `file://`, that file names are inferred when no title is supplied, and that live browser capture remains HTTP(S)-only. Keep the wording consistent with the design spec and avoid promising local file transfer or restoration.

- [x] **Step 2: Add an unreleased changelog entry**

Add a top entry under the existing changelog heading describing support for importing `file://` records from OneTab and filename fallback for missing titles. Do not change the package version, create a tag, or create a GitHub Release.

- [x] **Step 3: Run all automated checks**

Run:

```bash
npm test
npm run check
npm run build
```

Expected: all Node tests pass, the manifest/reference/CSP check exits successfully, and the build creates a valid ZIP with the current version. Inspect the build output and `git status` to ensure only intended source, documentation, and generated ignored artifacts changed.

- [x] **Step 4: Review the final diff and commit the implementation**

Run:

```bash
git diff --check
git diff -- extension/lib/model.js extension/lib/import.js tests/model.test.js README.md CHANGELOG.md
git status --short
```

Then commit the implementation without tagging or releasing:

```bash
git add extension/lib/model.js extension/lib/import.js tests/model.test.js README.md CHANGELOG.md
git commit -m "feat: import OneTab file URLs"
```

