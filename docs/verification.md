# v0.1.1 验证记录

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

## 浏览器流程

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
