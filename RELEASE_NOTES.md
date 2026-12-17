SaveTab v0.1.4 修复了坚果云 WebDAV 首次同步返回 HTTP 409 导致无法写入的问题，支持 Chrome / Edge 桌面版（Manifest V3）。

- 坚果云首次同步会识别缺失目标目录并自动创建，无需手动建文件夹。
- 兼容坚果云返回的未加引号 ETag，后续同步可以安全使用 `If-Match` 更新。
- 设备名称只作为显示名，设备身份使用稳定 ID；改名后来源筛选仍指向同一台设备。
- 升级时迁移旧版本收藏，保留历史保存日期、设备记录和保存次数。
- Markdown 导出显示最新设备名；同名的不同设备仍保持独立。
- 设置中提供旧设备名称的手动合并入口，避免误合并其他设备。

### 更新

1. 在管理页导出 JSON 备份。
2. 下载 **savetab-chrome-v0.1.4.zip**，解压并覆盖原来加载扩展的文件夹。
3. 在 `chrome://extensions` 或 `edge://extensions` 中找到 SaveTab，点击「重新加载」。各设备分别更新。

### 首次安装

1. 下载 **savetab-chrome-v0.1.4.zip**，解压到准备长期保留的文件夹。
2. Chrome 打开 `chrome://extensions`；Edge 打开 `edge://extensions`。
3. 开启「开发者模式」，点击「加载已解压的扩展程序」，选择直接包含 `manifest.json` 的文件夹。

GitHub 自动生成的 Source code 压缩包是源码包；请下载上面的扩展 ZIP。当前未上架浏览器商店，ZIP 需解压加载。

WebDAV 设置方式保持不变：坚果云填写 `https://dav.jianguoyun.com/dav/`、邮箱和应用密码，首次同步会自动准备 `SaveTab` 目录。其他 WebDAV 服务填写服务商提供的完整地址即可。
