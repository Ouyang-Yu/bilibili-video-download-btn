#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVER_SRC="$SCRIPT_DIR/bili_dlv_server.py"
BIN_DEST="$HOME/.local/bin/bili-dlv-server"
CONFIG_DIR="$HOME/.config/bili-dlv-server"
CONFIG_FILE="$CONFIG_DIR/config.json"
PLIST_DIR="$HOME/Library/LaunchAgents"
PLIST_FILE="$PLIST_DIR/com.ouyang.bili-dlv-server.plist"
LOG_FILE="$HOME/Library/Logs/bili-dlv-server.log"

mkdir -p "$HOME/.local/bin" "$CONFIG_DIR" "$PLIST_DIR" "$HOME/Library/Logs"

cp "$SERVER_SRC" "$BIN_DEST"
chmod 755 "$BIN_DEST"

PYTHON_BIN="$(command -v python3)"

# 初始化配置并确保生成 Token（不覆盖已有配置）
python3 - "$CONFIG_FILE" <<'PYEOF'
import json
import os
import secrets
import sys
from pathlib import Path

config_path = Path(sys.argv[1])
if config_path.is_file():
    with config_path.open("r", encoding="utf-8") as f:
        data = json.load(f)
else:
    data = {}

defaults = {
    "host": "127.0.0.1",
    "port": 19876,
    "token": secrets.token_hex(16),
    "output_dir": "~/Movies",
    "cookies_browser": "chrome",
    "cookies_file": "",
    "format": "",
    "max_workers": 2,
    "yt_dlp_path": "",
    "ffmpeg_dir": "",
    "sub_langs": "ai-zh,zh-Hans,zh-CN,zh,en.*",
    "notify": True,
}
for k, v in defaults.items():
    if k not in data or (k == "token" and not str(data[k]).strip()):
        data[k] = v

with config_path.open("w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
os.chmod(config_path, 0o600)
PYEOF

COOKIES_FILE="$CONFIG_DIR/cookies.txt"
if [[ ! -f "$COOKIES_FILE" && -x "$SCRIPT_DIR/export-bili-cookies.sh" ]]; then
  echo "正在导出仅限 B 站的登录态 Cookie（用于后台获取 4K/高码率流）..."
  "$SCRIPT_DIR/export-bili-cookies.sh" chrome || echo "⚠️ 自动导出 B 站 Cookie 失败，可稍后手动运行 bash $SCRIPT_DIR/export-bili-cookies.sh"
fi

cat > "$PLIST_FILE" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.ouyang.bili-dlv-server</string>
  <key>ProgramArguments</key>
  <array>
    <string>$PYTHON_BIN</string>
    <string>$BIN_DEST</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/opt/homebrew/bin:$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>$LOG_FILE</string>
  <key>StandardErrorPath</key>
  <string>$LOG_FILE</string>
</dict>
</plist>
PLIST

UID_NUM="$(id -u)"
launchctl bootout "gui/$UID_NUM" "$PLIST_FILE" 2>/dev/null || true
launchctl bootstrap "gui/$UID_NUM" "$PLIST_FILE"
launchctl kickstart -k "gui/$UID_NUM/com.ouyang.bili-dlv-server"

sleep 1
HEALTH_JSON="$(curl -fsS http://127.0.0.1:19876/health)"
TOKEN_VAL="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["token"])' "$CONFIG_FILE")"

echo "✅ bili-dlv-server 已安装并启动"
echo "健康检查: $HEALTH_JSON"
echo "服务地址: http://127.0.0.1:19876"
echo "鉴权 Token: $TOKEN_VAL"
echo "配置文件: $CONFIG_FILE"
echo "日志文件: $LOG_FILE"
