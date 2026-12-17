# 验证记录

## v0.1.4

验证日期：2026-12-17。

- 修复坚果云首次同步的 `GET 409`：自动创建缺失目录后重新读取并条件上传；坚果云未加引号的 ETag 只在坚果云域名启用兼容，其他 WebDAV 服务保持严格校验。
- `npm test`：98 个测试全部通过。
- `npm run check`：Manifest、资源路径、JavaScript 语法及 CSP 检查通过。
- `npm run build`：生成包含 20 个运行文件的 `savetab-chrome-v0.1.4.zip`（48,597 字节），根目录为 `manifest.json`，没有测试用的 localhost 预授权。
- `npm run test:e2e`：12 个真实 Chromium 流程通过，覆盖保存、收起、去重、搜索、重命名、恢复、导入导出、双设备合并、删除传播、错误保护和窄窗口布局。
- 使用真实坚果云 WebDAV 完成首次建目录、连续条件更新、跨设备去重合并和默认 `/dav/SaveTab/savetab.json` 路径验证；测试文件已删除。

本地安装包 SHA-256：

```text
e024906584abf600ea4869e87f793d6cae1cd44821c2712466acfcce707b0cc5  savetab-chrome-v0.1.4.zip
```

## v0.1.3

验证日期：2026-12-17。

- 修复设备改名后来源设备拆分：保存记录和分组关联稳定设备 ID，设备注册表传播最新显示名称；旧版本无 ID 记录支持迁移和人工选择旧名称。
- `npm test`：95 个测试全部通过，覆盖设备身份迁移、同名设备区分、Markdown 导出、设置改名和既有 WebDAV 流程。
- `npm run check`：Manifest、资源路径、JavaScript 语法及 CSP 检查通过。
- `npm run build`：生成包含 20 个运行文件的 `savetab-chrome-v0.1.3.zip`，根目录为 `manifest.json`，没有测试用的 localhost 预授权。
- `SAVETAB_EXTENSION_DIR=dist/savetab npm run test:e2e`：12 个真实 Chromium 流程通过，包含改名后来源筛选仍保持同一稳定 ID。
- GitHub Actions Test `50022381148` 与 Release `50022391853` 均成功（Ubuntu 24.04）。
- 公开 Release：<https://github.com/jamlabq/savetab/releases/tag/v0.1.3>，包含 `savetab-chrome-v0.1.3.zip`（48,317 字节）及 `SHA256SUMS.txt`。
- 实际下载两个公开附件，校验文件、GitHub 资产与本地构建 SHA-256 一致，ZIP 的 20 个文件全部与源码逐一比较一致。
- 上述测试使用本地 HTTP 服务，没有访问用户的真实坚果云账号，也没有声明实机 Edge 验证。

公开安装包 SHA-256：

```text
1c910e8aedbd1314f8d8d52f96c934fe87aa2bd25b2349c380dc09ab7e642571  savetab-chrome-v0.1.3.zip
```

## v0.1.2

验证日期：2026-12-17。

- 新增的 WebDAV 自动建目录回归测试先在旧实现上运行失败，再实现修复；覆盖首次 PUT 404/409、嵌套目录、创建竞争、目录已存在、重新读取后的数据校验、错误 / 超时和有限重试。
- `npm test`：84 个测试全部通过；包含坚果云官方根地址解析以及现有自定义目录 / 显式文件地址兼容。
- `npm run check`：Manifest、资源路径、JavaScript 语法及 CSP 检查通过。
- `npm run build`：生成 `savetab-chrome-v0.1.2.zip`，19 个运行文件逐一与源码比较一致；Manifest 版本为 0.1.2，没有测试用的 localhost 预授权。
- `SAVETAB_EXTENSION_DIR=dist/savetab npm run test:e2e`：12 个真实 Chromium 流程通过，两个独立配置；服务端初始没有同步目录，拒绝 PUT，插件自动 MKCOL 后重新读取再上传；另一配置使用显式文件地址读取同一收藏，不重复创建目录。
- 独立审查确认路径兼容、有限目录创建、创建后重新读取合并及独立冲突重试符合要求；独立运行 61 个 WebDAV 测试通过，没有发现发布阻碍。
- GitHub Actions Test `50008825028` 与 Release `50008835085` 均成功；公开 v0.1.2 Release 包含 `savetab-chrome-v0.1.2.zip`（44,966 字节）及 `SHA256SUMS.txt`。
- 实际下载两个公开附件，校验文件、GitHub 资产摘要与本地构建 SHA-256 一致，ZIP 的 19 个文件全部与源码逐一比较一致。
- 上述测试使用本地 HTTP 服务，没有访问用户的真实坚果云账号，也没有声明真实服务或实机 Edge 验证。

本地安装包 SHA-256：

```text
bfdb0c3ed6296e0b45d222b2f12cfc98f077c5e06b252ea74fd785d4a364d04f  savetab-chrome-v0.1.2.zip
```

## v0.1.1

验证日期：2026-12-17。

- `npm ci --ignore-scripts` 成功，锁定 Playwright 1.58.2，仅为开发依赖。
- `npm test`：64 个测试通过，包含真实 HTTP WebDAV 条件请求与冲突重试。
- `npm run check`：Manifest、资源路径、JavaScript 语法及动态脚本 / HTML 检查通过。
- `npm run build`：生成包含 19 个运行文件的扩展 ZIP，根目录为 `manifest.json`，包含 SHA-256 校验文件。
- `SAVETAB_EXTENSION_DIR=dist/savetab npm run test:e2e`：使用 Playwright 配套 Chromium 145，两个独立浏览器配置，12 个端到端流程全部通过。
- ZIP 在不同源文件权限下重复构建字节一致，已检查文件列表与路径。
- 独立功能审查提出的跳转中标签关闭、时钟偏差重存、Markdown URL 保真、跨语言排序、撤销权限后状态等问题，均先写失败回归测试，再修复并复审。
- 最终独立质量审查通过；未发现未解决的发布阻碍。
- GitHub Actions Test `49998255412` 与 Release `49998642735` 全部成功（Ubuntu 24.04）。初次使用 `ubuntu-latest` 时，运行环境为 Playwright 不支持的 Ubuntu 26.04；已固定受支持环境并发布 v0.1.1。
- 公开 Release：<https://github.com/jamlabq/savetab/releases/tag/v0.1.1>，包含 `savetab-chrome-v0.1.1.zip`（44,203 字节）和 `SHA256SUMS.txt`。
- 已实际下载上述两个附件，校验清单、GitHub 资产摘要与本地构建的 SHA-256 一致；逐一比较了 ZIP 中所有文件与源码，正式包没有测试用的 localhost 预授权。

```text
b4ae1572211c4c28c5bbfd38792eb2b5d943dcc0f20b92e51885b9348d46aa85  savetab-chrome-v0.1.1.zip
```

### 浏览器流程

1. 首次管理页加载与空状态。
2. 保存并收起窗口，固定标签保留，先持久化后关闭。
3. 重复保存的 URL 合并，保留两次时间。
4. 搜索、重命名和单页恢复。
5. Markdown / JSON 实际下载，检查标题、日期和历史。
6. 弹窗保存与 OneTab 文本导入。
7. 无效导入原子失败，显示错误。
8. 两个配置通过同一 WebDAV 文件上传 / 下载。
9. 两端离线新增后并发同步并保留双方记录。
10. 删除传播到旧设备，回同步后仍保持删除。
11. 认证失败、损坏远端数据时保留本地收藏。
12. 管理页重载保留数据，桌面与窄窗口无水平溢出。

测试使用本地 HTTP WebDAV 服务及虚构页面。无头测试副本预授权 localhost，正式包只包含可选站点权限；原生浏览器授权对话框需要用户手动确认。尚未使用用户真实 WebDAV 服务或实机 Edge 验证，未声称覆盖这些环境。

浏览器运行截图与导出样本由自动化生成；仓库的 `docs/assets/` 包含界面示例，完整 trace 和原始截图在本地 `test-results/` 或 CI artifacts 中。
