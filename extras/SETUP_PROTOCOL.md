# 本地协议（`bili-dlv://`）配置指南

如果你希望点击油猴脚本的「下载」按钮后**不仅复制命令，还直接唤起本机终端开始下载**，可以按以下步骤配置 `bili-dlv://` 自定义协议，并在油猴菜单中开启 **「本地协议唤起」**。

> [!TIP]
> 如果你只需要点击复制命令后手动粘贴到终端，**无需配置本指南**，脚本默认即仅复制命令。
> 另外，油猴脚本通过本地协议传输时会自动省略 `https://`（避免浏览器按 WHATWG URL 规范剥离内层冒号），下方配套脚本均会自动补全完整协议头。

---

## macOS 配置方法

### 1. 准备命令行工具（可选 `dlv` 封装）

如果你使用 `yt-dlp`，可以直接安装本仓库提供的轻量封装脚本 [`extras/dlv`](./dlv)：

```bash
mkdir -p ~/.local/bin
cp extras/dlv ~/.local/bin/dlv
chmod +x ~/.local/bin/dlv
```

确保 `~/.local/bin` 在你的 `PATH` 中，并在终端运行 `dlv --help` 验证。

### 2. 导出协议处理 App

1. 打开 macOS 自带的 **「脚本编辑器」（Script Editor）**。
2. 将 [`extras/macos-bili-dlv.applescript`](./macos-bili-dlv.applescript) 的内容粘贴进去（可按需修改顶部的 `DLV_CMD` 为 `yt-dlp`、`BBDown` 或 `$HOME/.local/bin/dlv`）。
3. 点击菜单 **文件 → 导出…**，文件格式选择 **「应用程序（Application）」**，保存到 `/Applications/BiliDownloader.app`。

### 3. 注册 `bili-dlv://` URL Scheme

右键 `/Applications/BiliDownloader.app` → **「显示包内容」**，编辑 `Contents/Info.plist`，在最外层 `<dict>` 末尾添加：

```xml
<key>CFBundleURLTypes</key>
<array>
  <dict>
    <key>CFBundleURLName</key>
    <string>Bilibili Download Protocol</string>
    <key>CFBundleURLSchemes</key>
    <array>
      <string>bili-dlv</string>
    </array>
  </dict>
</array>
```

保存后，双击运行一次 `/Applications/BiliDownloader.app`（或执行下面命令刷新 LaunchServices 缓存）：

```bash
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f /Applications/BiliDownloader.app
```

首次从浏览器触发时，系统会弹窗询问是否允许打开 `BiliDownloader`，勾选「始终允许」即可。

---

## Windows 配置方法

1. 将 [`extras/windows-bili-dlv.bat`](./windows-bili-dlv.bat) 复制到固定目录，例如 `C:\Tools\bili-dlv\windows-bili-dlv.bat`（确保 `yt-dlp` 或 `BBDown` 已加入系统 `PATH`）。
2. 编辑 [`extras/windows-bili-dlv.reg`](./windows-bili-dlv.reg)，确认 `.bat` 的路径与你的实际路径一致（注意双反斜杠 `\\`）。
3. 双击 `.reg` 文件导入注册表（仅写入当前用户 `HKEY_CURRENT_USER`，无需管理员权限）。
4. 在油猴扩展菜单中开启 **「本地协议唤起」** 即可生效。
