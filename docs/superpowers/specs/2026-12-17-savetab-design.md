# SaveTab 首版设计

用户已确认直接实现浏览器扩展，提交到 jamlabq/savetab，并在 Release 提供安装压缩包。首发为 Chrome/Edge 桌面版 Manifest V3，不包含油猴脚本。界面为中文。

## 功能边界

- 工具栏弹窗、右键菜单和快捷键保存当前页面、当前窗口或全部窗口。默认跳过固定标签、无痕标签及非 HTTP(S) 页面。
- 收起操作在本地持久化成功后才关闭页面，并复查页面地址，避免关闭保存期间已导航的页面。
- 管理页按批次分组，支持搜索、重命名分组、恢复、删除、设备筛选、Markdown/JSON 导出和 JSON/OneTab 文本导入。
- 全局按规范化 URL 去重，过滤 utm_*、fbclid、gclid、msclkid，保留片段、业务参数及其顺序。再次保存移入新分组，保留每次保存时间和设备。
- WebDAV 手动同步和可选每五分钟自动同步；离线优先，本地修改不依赖服务器。

## 数据合同

`state = { schemaVersion: 1, devices: Device[], groups: Group[], tabs: SavedTab[] }`。

`Device = { id, name, updatedAt }`。设备 ID 在当前浏览器安装中保持稳定，设备名称可以修改；界面和导出通过 ID 归并同一设备的历史名称。

`Group = { id, title, createdAt, updatedAt, deviceName, deletedAt: string|null }`。

`SavedTab = { id: canonicalUrl, url: canonicalUrl, title, groupId, createdAt, updatedAt, saves: SaveEvent[], deletedAt: string|null }`。

`SaveEvent = { id: UUID, at: ISO-8601-UTC, deviceName, deviceId? }`。`deviceId` 为空时表示旧版本数据，只能按历史名称识别；导出时从 saves 计算首次、最近保存和保存次数，并列出全部保存时间及设备。

核心导出 `emptyState()`, `validateState(value) -> normalized state or throw`, `mergeStates(a,b)`, `normalizeUrl(raw)`, `isActive(tab)`, `captureTabs(state, rawTabs, options) -> {state, added, duplicates, saved}`, `deleteTabs(state, ids, at)`, `renameGroup(state,id,title,at)`, `deleteGroup(state,id,at)`, `exportMarkdown(state, options)`, `importData(text, options)`。

同 URL 的保存事件按事件 ID 取并集。元数据按 updatedAt 和稳定排序选定，删除时间取最大值。最近保存晚于删除才可见；旧离线设备不会复活已删除的记录。数组稳定排序保证合并满足交换、结合和幂等。所有本地写入和同步经 service worker 队列串行执行。时间戳依赖各设备时钟。

## WebDAV 合同

`syncWebDav(config, localState, { merge, validate, fetchImpl, maxRetries, timeoutMs }) -> { state, etag }`。

config 包含 url（服务商提供的完整 WebDAV 地址、自定义目录或 .json 文件）、username、password。目录自动追加 savetab.json。自 v0.1.2 起，坚果云官方根地址 /dav/ 默认使用 /dav/SaveTab/savetab.json；已有自定义目录和显式文件地址保持原同步位置。使用 GET 下载、合并后条件 PUT。首次创建使用 If-None-Match: *，已有文件使用强 ETag 的 If-Match，412 时重新读取并重试最多三次。首次 GET 404 后 PUT 404/409 时，使用 MKCOL 自动准备目录及缺失父目录，再从 GET 重新读取、校验并合并；不要求用户手动建文件夹。目录创建只尝试一次，父目录遍历有限且不创建服务器根目录，不占用并发冲突重试次数。缺少强 ETag、无效数据、未知 schemaVersion、认证失败、网络错误及权限失败均保留本地数据并显示错误，不能静默覆盖。

凭据只保存在本设备 chrome.storage.local，不参与同步或导出。可选站点权限只向配置站点申请。默认不发送任何数据，不分析网页正文，不使用第三方图标服务。

## 界面与消息

管理页：左侧导航、设备筛选及同步状态；主区显示统计、搜索和分组列表；设置对话框配置 WebDAV、设备名、自动同步和固定标签策略。空状态包含保存操作引导。原生 dialog 提供键盘和焦点管理，按钮具有可访问名称。

UI 到后台消息为 `{ type, ...payload }`，响应 `{ ok: true, data }` 或 `{ ok: false, error }`。消息类型：get-state、capture（scope: current/window/all, close）、rename-group、delete-group、delete-tabs、restore（groupId 或 ids）、settings-save、sync、import。导出在管理页本地生成 Blob 下载。

## 验证与发布

Node 原生测试覆盖 URL 规则、全局去重、事件合并、删除传播、导入校验、Markdown 安全转义及 WebDAV HTTP 冲突/损坏/认证场景。Playwright 在真实 Chromium 中加载扩展，验证保存后关闭、恢复、设置、搜索、导入导出和多设备 WebDAV 同步。ZIP 仅包含运行文件，根目录有 manifest.json，构建生成 SHA-256。

GitHub Actions 对 main / PR 测试；v* 标签测试通过后构建并创建 Release，附 ZIP 和校验文件。README 说明解压后通过开发者模式加载文件夹，未上架商店不能把 ZIP 当商店安装包直接点击安装。
