# SaveTab

把打开的标签收起来，在另一台设备继续阅读。

SaveTab 是一个类似 OneTab 的 **Chrome / Edge 桌面扩展**：本地保存优先，通过自己的 WebDAV 跨设备同步，自动去重，再把带标题、保存日期和链接的 Markdown 交给 AI 分析。无需账号，没有自建服务端，也不依赖浏览器账号同步。

![SaveTab 管理页，示例为自动化测试数据](docs/assets/savetab.png)

## 安装

1. 从 [Releases](https://github.com/jamlabq/savetab/releases/latest) 下载 `savetab-chrome-v0.1.1.zip`，解压到一个长期保留的文件夹。
2. Chrome 打开 `chrome://extensions`；Edge 打开 `edge://extensions`。
3. 开启右上角「开发者模式」，点击「加载已解压的扩展程序」，选择**直接包含 `manifest.json` 的文件夹**。
4. 将 SaveTab 固定到工具栏。

请下载命名为 `savetab-chrome-v*.zip` 的扩展包，GitHub 自动生成的 Source code 是源码。当前尚未上架扩展商店，不能直接双击 ZIP 安装。更新时解压新包到同一目录，在扩展页点击「重新加载」；更新前建议导出 JSON 备份。每台设备都需要安装。

## 使用

- 点击工具栏图标，保存当前页面、当前窗口或全部窗口。勾选「保存后关闭标签」即可收起；**写入本地成功后才关闭**。
- 快捷键 `Alt + Shift + S` 保存并收起当前窗口。可在浏览器的扩展快捷键设置中修改。
- 网页右键菜单也可以保存页面、收起窗口或打开管理页。
- 管理页支持按标题 / URL 搜索、设备筛选、分组重命名、恢复和删除；按 `/` 快速定位搜索框。
- 恢复会打开新标签并保留收藏记录。恢复超过 20 个页面前会确认。
- 默认保留固定标签，跳过无痕窗口及 `chrome://` 等内部页面。固定标签策略可在设置修改。

再次保存同一个 URL 会把它移入新分组，合并为一条收藏，同时保留每次保存的时间、设备和最新标题。去重会删除 `utm_*`、`fbclid`、`gclid`、`dclid`、`msclkid`、`_ga`、`_gl` 追踪参数；保留片段（`#...`）、其他查询参数及其顺序和编码。不同文章参数、不同片段不会合并。

## WebDAV 跨设备同步

1. 在自己的 WebDAV 服务器上创建一个目录，例如 `SaveTab`。
2. 各设备打开 SaveTab「设置」，填入**同一目录或 JSON 文件地址**、用户名和密码。示例：`https://dav.example.com/dav/SaveTab/`。
3. 保存设置时授权该 WebDAV 站点，点击「立即同步」。目录地址会自动使用其中的 `savetab.json`；以 `.json` 结尾的地址直接使用该文件。
4. 建议给设备取不同名称，便于筛选和追溯保存来源。可启用自动同步：修改后约 30 秒同步一次，同时每 5 分钟同步。

插件只使用 `GET` / `PUT`，**目录需事先存在**。服务器需支持强 ETag、`If-Match`、`If-None-Match` 和冲突时的 `412` 响应；反向代理需保留这些头。地址须为实际文件接口，不是登录页或重定向链接。用户名 / 应用专用密码在独立字段填写，不要嵌入 URL。HTTPS 为推荐方式；HTTP 会明文传输凭据和数据。

同步先下载并校验远端数据，合并收藏、保存记录和删除标记，再条件上传；并发修改会重新读取后重试。离线时可继续保存，恢复连接后再次同步。认证失败、格式损坏或版本不兼容时会保留本地数据、停止覆盖并显示原因。

各设备需要使用准确的系统时间。删除标记会保留在 JSON 中以防旧设备复活记录，因此 JSON 备份和 WebDAV 文件也含有已删除条目的元数据；Markdown 只包含当前收藏。此版本不提供自动清除删除标记。

自动同步仅在浏览器运行时可用。WebDAV 凭据只存当前浏览器的本地扩展存储，不会同步或导出；各设备分别配置。收藏在 WebDAV 中为**明文 JSON**，请使用自己的可信存储和 HTTPS。

## 导出给 AI

点击「导出 Markdown」导出全部当前收藏，也可以导出单个分组。内容包括分组、标题、URL、首次 / 最近保存时间、保存次数，以及每次保存的日期和设备。日期使用包含时区的 ISO 8601 UTC，避免跨设备歧义。

```markdown
## 研究资料

- [文章标题](<https://example.com/article>)
  - 首次保存：2026-12-17T06:30:00.000Z
  - 最近保存：2026-12-18T03:10:00.000Z
  - 保存次数：2
  - 保存设备：工作电脑、家用电脑
  - 保存记录：
    - 2026-12-17T06:30:00.000Z（工作电脑）
    - 2026-12-18T03:10:00.000Z（家用电脑）
```

Markdown 是链接索引，不包含网页正文。可把文件交给支持浏览链接的 AI 工具做主题归类、阅读计划和资料总结。插件本身不调用 AI 服务。

「JSON 备份」用于完整备份和恢复，保留日期、保存记录及删除标记；不包含 WebDAV 密码。导入支持 SaveTab JSON 或 OneTab 文本（每行 `URL | 标题`，也支持纯 URL），会与现有收藏合并。Markdown 不用于还原。

## 权限与数据

| 权限 | 用途 |
| --- | --- |
| `tabs` | 读取 URL / 标题，保存、关闭和恢复标签 |
| `storage` / `unlimitedStorage` | 本地收藏、保存历史、设置和凭据 |
| `contextMenus` | 网页及工具栏右键菜单 |
| `alarms` | 可选的周期同步和变更后同步 |
| 可选 HTTP(S) 站点权限 | 仅配置 WebDAV 时申请对应站点的网络访问 |

没有内容脚本，不读取网页正文，不发送遥测，不使用外部图标服务。卸载扩展会删除本机数据，请先导出 JSON 或同步。

## 开发与发布

Node.js 22+，本地打包还需要 `zip` 命令。运行文件为原生 JavaScript / HTML / CSS，无运行时 npm 依赖。

```bash
npm ci
npx playwright install chromium
npm test
npm run check
npm run test:e2e
npm run build
```

生成 `dist/savetab-chrome-v0.1.1.zip`、`dist/SHA256SUMS.txt` 和可直接加载的 `dist/savetab/`。ZIP 根目录含 `manifest.json`，不含源码测试、npm 依赖或凭据。构建使用固定文件时间和排序，可重复生成相同 SHA-256。

测试覆盖 URL 去重、跨设备合并、删除传播、保存后关闭、Markdown 转义、JSON / OneTab 导入和真实 HTTP WebDAV 请求。浏览器集成测试使用两个独立 Chromium 配置和本地 WebDAV 服务；测试副本预授权 localhost，避免依赖无头浏览器的原生权限对话框，正式包仍为可选权限。截图、导出文件和 Playwright trace 位于 `test-results/`。

GitHub Actions 在 `main` / PR 上验证；推送与版本一致的 `v*` 标签后，重新测试、构建并发布附带 ZIP 和 SHA-256 的 Release。

## 范围

当前支持 Chrome / Edge 桌面版（Chromium 120+）。没有 Firefox / Safari / 手机安装包，也不涉及 OneTab 的公开分享服务。数据格式带版本校验，后续升级需保持兼容或提供迁移。

MIT License。
