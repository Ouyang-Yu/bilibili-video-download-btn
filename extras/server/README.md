# 本地轻量 HTTP 下载服务 (`bili-dlv-server`)

替代传统的 `bili-dlv://` + Terminal 弹窗方案，提供**零弹窗后台下载、按钮实时进度回显、macOS 系统完成通知、并发队列去重以及按需 CC/AI 字幕下载**。

## 架构与安全设计

- **纯 Python 3 标准库**：无需 `pip install` 任何第三方依赖。
- **仅监听本机**：强制绑定 `127.0.0.1`（默认端口 `19876`）。
- **Token 鉴权**：除 `/health` 外，所有接口校验 `Authorization: Bearer <token>`（首次启动自动生成 32 位随机 Token）。
- **域名白名单**：仅放行 `bilibili.com`、`*.bilibili.com` 与 `b23.tv`，参数列表调用 `yt-dlp`，无 shell 注入风险。
- **Cookie 自动回退**：若配置了 `cookies_file`（推荐，可通过 `export-bili-cookies.sh` 仅导出 B 站域名 Cookie）会优先使用；否则尝试读取浏览器 Cookies，遇到 macOS `launchd` 后台 Keychain 权限限制时自动回退至无 Cookie 模式。

---

## 为什么推荐导出 B 站专用 Cookie（获取 4K / 高码率流）

macOS 的 `launchd` 后台守护进程默认无法直接解密 `Chrome Safe Storage` Keychain；若不导出 Cookie，服务会回退到无登录态模式，导致 B 站最高只下发 1080P。

运行下方脚本会在**内存中**读取浏览器登录态并**仅保存 `bilibili.com` / `b23.tv` 域名的 Cookie** 到 `~/.config/bili-dlv-server/cookies.txt`（权限 `600`，半年左右过期后重新运行一次即可）：

```bash
bash extras/server/export-bili-cookies.sh chrome
```

---

## 快速安装

### macOS（`launchd` 开机后台自启）

```bash
bash extras/server/install-macos.sh
```

脚本会自动完成：
1. 安装服务脚本至 `~/.local/bin/bili-dlv-server`
2. 生成配置文件 `~/.config/bili-dlv-server/config.json`（含随机 Token）
3. 注册并启动 `~/Library/LaunchAgents/com.ouyang.bili-dlv-server.plist`
4. 输出服务地址与 **Token**，复制到油猴菜单即可使用

### Linux / Windows 手动运行

```bash
python3 extras/server/bili_dlv_server.py
```

首次运行后查看 `~/.config/bili-dlv-server/config.json` 中的 `token` 字段。

---

## 配置说明（`~/.config/bili-dlv-server/config.json`）

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `host` | `"127.0.0.1"` | 监听地址（安全限制仅允许本机） |
| `port` | `19876` | 服务端口 |
| `token` | 自动生成 | 接口鉴权密钥 |
| `output_dir` | `"~/Movies"` | 视频保存目录 |
| `cookies_browser` | `"chrome"` | 读取登录态的浏览器（留空可关闭） |
| `cookies_file` | `""` | 备用 `cookies.txt` 路径 |
| `max_workers` | `2` | 最大并发下载数 |
| `sub_langs` | `"ai-zh,zh-Hans,zh-CN,zh,en.*"` | 开启字幕下载时的语言优先级 |
| `notify` | `true` | 下载完成/失败是否发送 macOS 通知 |

---

## 油猴端启用步骤

1. 在 B 站视频页打开油猴脚本菜单，点击 **「配置本地服务地址与 Token」**，填入服务地址（默认 `http://127.0.0.1:19876`）和安装时输出的 **Token**。
2. 点击 **「本地 HTTP 服务推送」** 切换为 **已开启**。
3. 如需同时下载 B 站 CC/AI 字幕（`.srt`），在菜单点击 **「连带下载 CC 字幕」** 按需开启即可（默认关闭）。
