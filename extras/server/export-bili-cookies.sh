#!/usr/bin/env bash
set -euo pipefail

# 仅导出 bilibili.com / b23.tv 域名的 Cookie 到 ~/.config/bili-dlv-server/cookies.txt
# 用于解决 macOS launchd 后台服务无权直接解密 Chrome Keychain 导致只能下 1080P 的问题

BROWSER="${1:-chrome}"
CONFIG_DIR="$HOME/.config/bili-dlv-server"
CONFIG_FILE="$CONFIG_DIR/config.json"
COOKIES_FILE="$CONFIG_DIR/cookies.txt"

if [[ -x "$HOME/.local/bin/yt-dlp" ]]; then
  YT_DLP="$HOME/.local/bin/yt-dlp"
elif command -v yt-dlp >/dev/null 2>&1; then
  YT_DLP="$(command -v yt-dlp)"
else
  echo "错误: 未找到 yt-dlp" >&2
  exit 1
fi

# 从 yt-dlp shebang 解析其 Python 解释器
SHEBANG_PY="$(head -n 1 "$YT_DLP" | sed -n 's/^#![[:space:]]*//p' | awk '{print $1}')"
if [[ -n "$SHEBANG_PY" && -x "$SHEBANG_PY" ]]; then
  PY_BIN="$SHEBANG_PY"
else
  PY_BIN="$(command -v python3)"
fi

mkdir -p "$CONFIG_DIR"

"$PY_BIN" - "$BROWSER" "$COOKIES_FILE" "$CONFIG_FILE" <<'PYEOF'
import json
import os
import sys
from pathlib import Path
from yt_dlp.cookies import extract_cookies_from_browser

browser = sys.argv[1]
cookies_path = Path(sys.argv[2])
config_path = Path(sys.argv[3])

jar = extract_cookies_from_browser(browser)
allowed = ("bilibili.com", "b23.tv")

lines = [
    "# Netscape HTTP Cookie File",
    "# Generated for bili-dlv-server (bilibili.com / b23.tv only)",
]
count = 0
has_sessdata = False

for c in jar:
    domain = (c.domain or "").lstrip(".").lower()
    if not any(domain == d or domain.endswith(f".{d}") for d in allowed):
        continue
    if c.name == "SESSDATA" and c.value:
        has_sessdata = True
    include_sub = "TRUE" if str(c.domain).startswith(".") else "FALSE"
    secure = "TRUE" if c.secure else "FALSE"
    expires = str(int(c.expires)) if c.expires else "0"
    lines.append(f"{c.domain}\t{include_sub}\t{c.path or '/'}\t{secure}\t{expires}\t{c.name}\t{c.value}")
    count += 1

if count == 0:
    print(f"未从 {browser} 读取到 B 站 Cookie，请先在浏览器登录 bilibili.com", file=sys.stderr)
    sys.exit(2)

cookies_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
os.chmod(cookies_path, 0o600)

if config_path.is_file():
    data = json.loads(config_path.read_text(encoding="utf-8"))
    if isinstance(data, dict):
        data["cookies_file"] = str(cookies_path)
        config_path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        os.chmod(config_path, 0o600)

print(f"已导出 {count} 条 B 站 Cookie 至 {cookies_path} (SESSDATA={has_sessdata})")
PYEOF
