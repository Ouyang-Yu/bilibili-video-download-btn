# B站视频下载按钮（复制命令 / 本地协议唤起）

一个轻量、纯净的 B 站播放页油猴脚本：在视频工具栏点赞按钮左侧添加 **「下载」** 按钮，一键清洗追踪参数（保留分P）并复制下载命令到剪贴板，支持在油猴菜单切换 `yt-dlp` / `BBDown` / `dlv` 或自定义命令模板，也支持可选启用本地协议（如 `bili-dlv://`）直接唤起终端下载。

## 功能特性

- **原生融合工具栏**：自动适配 B 站新版/旧版工具栏及深色/浅色主题，嵌入在点赞按钮左侧。
- **自动清洗追踪参数**：自动移除 `spm_id_from`、`vd_source` 等冗长参数；遇到多P视频自动保留 `?p=` 参数，遇到 `/list/` 稍后再看/合集链接自动归一化为标准 `/video/BV...` 链接。
- **本地 HTTP 服务推送（推荐进阶体验）**：配合 [`extras/server/`](./extras/server/README.md) 提供的零依赖本地后台服务，点击按钮直接静默入队下载，按钮实时显示 `排队中 → 下载 XX% → 合并中 → 下载完成 ✓`，支持并发队列去重、系统通知及按需连带下载 CC/AI 字幕（`.srt`），完全不弹终端窗口。
- **多下载器模板预设**：内置 `yt-dlp`（默认）、`BBDown`、`dlv` 三种常用命令预设，也支持通过油猴菜单自定义任意命令模板（支持 `{url}` 占位符，默认使用双引号安全包裹避免 shell 通配符/截断报错）。
- **可选本地协议唤起**：默认关闭，避免未配置本地协议的用户触发浏览器报错；配合 [`extras/SETUP_PROTOCOL.md`](./extras/SETUP_PROTOCOL.md) 配置好协议后，可在油猴菜单一键开启 `bili-dlv://`（或自定义协议前缀）实现点击即后台下载。
- **SPA 路由无缝切换**：监听 B 站推荐视频点击、合集切集与历史路由变化，按钮不消失、无冗余定时器轮询。

## 安装方式

1. 安装浏览器脚本管理器（推荐 [Tampermonkey](https://www.tampermonkey.net/) 或 [Violentmonkey](https://violentmonkey.github.io/)）。
2. 选择以下任一方式安装：
   - **Greasy Fork 安装（推荐）**：👉 **[前往 Greasy Fork 安装脚本](https://greasyfork.org/zh-CN/scripts/609707)**
   - **GitHub Raw 安装**：👉 **[点击安装 bilibili-video-download-btn.user.js](https://raw.githubusercontent.com/Ouyang-Yu/bilibili-video-download-btn/main/bilibili-video-download-btn.user.js)**

## 使用与设置

点击视频工具栏点赞左侧的 **「下载」** 按钮即可复制命令。

打开浏览器右上角脚本管理器菜单，可随时调整以下选项（修改后即时生效）：

| 菜单项 | 说明 | 默认值 |
| --- | --- | --- |
| **本地 HTTP 服务推送** | 开启后点击直接推送至本地 `bili-dlv-server` 并实时显示下载进度（服务不可达时自动回退复制命令） | `已关闭` |
| **配置本地服务地址与 Token** | 设置本机服务地址（仅限 `127.0.0.1` / `localhost`）与鉴权 Token，保存时自动检测连通性 | `http://127.0.0.1:19876` |
| **连带下载 CC 字幕** | 在本地 HTTP 服务模式下按需同时下载 B 站 CC/AI 字幕（`.srt`） | `已关闭` |
| **命令模板** | 输入 `1` (`yt-dlp`)、`2` (`BBDown`)、`3` (`dlv`) 或任意含 `{url}` 的自定义命令 | `yt-dlp "{url}"` |
| **清洗追踪参数** | 开关是否剔除 `spm_id_from` 等参数（多P会自动保留 `?p=`） | `已开启` |
| **本地协议唤起** | 开关点击时是否同步通过本地协议唤起终端执行 | `已关闭` |
| **修改本地协议前缀** | 自定义唤起协议前缀（必须以 `://` 结尾） | `bili-dlv://` |
| **恢复默认设置** | 一键重置所有选项为默认值 | — |

## 配套本地后台服务（推荐：零弹窗 + 实时进度 + 按需字幕）

本仓库在 [`extras/server/`](./extras/server/) 提供了纯 Python 3 标准库实现的本地轻量 HTTP 下载服务：

- [`extras/server/bili_dlv_server.py`](./extras/server/bili_dlv_server.py)：本地 HTTP 队列服务（仅监听 `127.0.0.1`、Token 鉴权、域名白名单、Cookie 自动回退、进度解析与 macOS 系统通知）
- [`extras/server/install-macos.sh`](./extras/server/install-macos.sh)：macOS 一键安装与 `launchd` 开机自启脚本
- 详细配置与使用说明请查看 👉 **[本地 HTTP 服务指南](./extras/server/README.md)**

## 配套本地一键唤起（可选）

如果你希望点击按钮后直接唤起本机终端在后台静默下载（无需手动粘贴命令），本仓库在 [`extras/`](./extras/) 目录下提供了开箱即用的配套脚本与教程：

- [`extras/dlv`](./extras/dlv)：轻量 `yt-dlp` 命令行封装（支持通过 `DLV_OUTPUT_DIR` 和 `DLV_COOKIES_BROWSER` 环境变量配置输出目录与浏览器 Cookies）
- [`extras/macos-bili-dlv.applescript`](./extras/macos-bili-dlv.applescript)：macOS 协议处理脚本（后台调用 Terminal 下载并瞬间将焦点交还浏览器）
- [`extras/windows-bili-dlv.bat`](./extras/windows-bili-dlv.bat) & [`extras/windows-bili-dlv.reg`](./extras/windows-bili-dlv.reg)：Windows 协议处理参考配置
- 完整配置步骤请查看 👉 **[本地协议配置指南](./extras/SETUP_PROTOCOL.md)**

## 兼容环境

- Chrome / Edge 120+
- Firefox 117+
- 匹配页面：`bilibili.com/video/*`、`bilibili.com/list/*`、`bilibili.com/bangumi/play/*`

## 开源协议

基于 [MIT License](./LICENSE) 开源。
