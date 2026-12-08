# B站视频下载按钮（复制命令 / 本地协议唤起）

一个轻量、纯净的 B 站播放页油猴脚本：在视频工具栏点赞按钮左侧添加 **「下载」** 按钮，一键清洗追踪参数（保留分P）并复制下载命令到剪贴板，支持在油猴菜单切换 `yt-dlp` / `BBDown` / `dlv` 或自定义命令模板，也支持可选启用本地协议（如 `bili-dlv://`）直接唤起终端下载。

## 功能特性

- **原生融合工具栏**：自动适配 B 站新版/旧版工具栏及深色/浅色主题，嵌入在点赞按钮左侧。
- **自动清洗追踪参数**：自动移除 `spm_id_from`、`vd_source` 等冗长参数；遇到多P视频自动保留 `?p=` 参数，遇到 `/list/` 稍后再看/合集链接自动归一化为标准 `/video/BV...` 链接。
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
| **命令模板** | 输入 `1` (`yt-dlp`)、`2` (`BBDown`)、`3` (`dlv`) 或任意含 `{url}` 的自定义命令 | `yt-dlp "{url}"` |
| **清洗追踪参数** | 开关是否剔除 `spm_id_from` 等参数（多P会自动保留 `?p=`） | `已开启` |
| **本地协议唤起** | 开关点击时是否同步通过本地协议唤起终端执行 | `已关闭` |
| **修改本地协议前缀** | 自定义唤起协议前缀（必须以 `://` 结尾） | `bili-dlv://` |
| **恢复默认设置** | 一键重置所有选项为默认值 | — |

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
