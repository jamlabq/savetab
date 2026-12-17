SaveTab v0.1.2 简化了 WebDAV 初次配置，支持 Chrome / Edge 桌面版（Manifest V3）。

- 首次同步会自动创建缺少的目录，无需先在网盘上手动建文件夹。
- 坚果云只需填写官方 WebDAV 根地址、邮箱和应用密码，默认保存到 `/dav/SaveTab/savetab.json`。
- 设置页改用「WebDAV 服务器地址」，并说明坚果云应使用应用密码。已有自定义目录或 `.json` 文件地址仍保持原有同步位置。

### 更新

1. 在管理页导出 JSON 备份。
2. 下载 **savetab-chrome-v0.1.2.zip**，解压并覆盖原来加载扩展的文件夹。
3. 在 `chrome://extensions` 或 `edge://extensions` 中找到 SaveTab，点击「重新加载」。各设备分别更新。

### 首次安装

1. 下载 **savetab-chrome-v0.1.2.zip**，解压到准备长期保留的文件夹。
2. Chrome 打开 `chrome://extensions`；Edge 打开 `edge://extensions`。
3. 开启「开发者模式」，点击「加载已解压的扩展程序」，选择直接包含 `manifest.json` 的文件夹。

GitHub 自动生成的 Source code 压缩包是源码包；请下载上面的扩展 ZIP。当前未上架浏览器商店，ZIP 需解压加载。

### 坚果云同步设置

1. 在坚果云生成一个应用密码。
2. 打开 SaveTab「设置」，WebDAV 服务器地址填写 `https://dav.jianguoyun.com/dav/`（末尾 `/` 可省略），用户名填写坚果云邮箱，密码填写应用密码，**不要使用账号登录密码**。
3. 保存设置并授权该站点，再点击「立即同步」。SaveTab 会自动准备 `SaveTab` 目录和其中的 `savetab.json`。
4. 在其他设备填写相同的服务器地址、邮箱和应用密码。

其他 WebDAV 服务请填写服务商提供的完整地址；已有自定义目录或 `.json` 文件地址可继续使用。自动建目录使用 `MKCOL`，服务器仍需支持强 ETag 和条件写入。

自动同步需要浏览器运行。凭据仅保存在当前浏览器本地，不写入同步文件；远端收藏为明文 JSON。
