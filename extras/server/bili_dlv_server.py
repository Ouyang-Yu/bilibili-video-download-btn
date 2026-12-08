#!/usr/bin/env python3
"""bili-dlv-server: Lightweight local HTTP download queue service for Bilibili."""

from __future__ import annotations

import hmac
import json
import os
import re
import secrets
import shutil
import signal
import subprocess
import sys
import threading
import time
import uuid
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

VERSION = "1.1.0"
DEFAULT_CONFIG_PATH = Path.home() / ".config" / "bili-dlv-server" / "config.json"

DEFAULT_CONFIG: dict[str, Any] = {
    "host": "127.0.0.1",
    "port": 19876,
    "token": "",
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

ALLOWED_HOSTS = ("bilibili.com", "b23.tv")
MAX_TASKS = 50
PROG_RE = re.compile(r"\[BILI_DLV_PROG\]\s*([0-9]+(?:\.[0-9]+)?)%?\|?(.*)")
STD_PROG_RE = re.compile(r"\[download\]\s+([0-9]+(?:\.[0-9]+)?)%")
DEST_RE = re.compile(r"(?:\[download\]\s+Destination:\s+|\[Merger\]\s+Merging formats into\s+\"?)(.+?)\"?$")
COOKIE_ERR_RE = re.compile(
    r"(cookie|keychain|keyring|dpapi|secretstorage|could not copy|failed to decrypt|permission denied)",
    re.IGNORECASE,
)


def is_allowed_bilibili_url(raw_url: str) -> tuple[bool, str]:
    if not isinstance(raw_url, str):
        return False, "URL 必须是字符串"
    url = raw_url.strip()
    if not url:
        return False, "URL 不能为空"
    try:
        parsed = urlparse(url)
    except ValueError:
        return False, "URL 格式无效"
    if parsed.scheme not in ("http", "https"):
        return False, "仅支持 http/https 协议"
    host = (parsed.hostname or "").lower()
    if not host:
        return False, "缺少主机名"
    if any(host == allowed or host.endswith(f".{allowed}") for allowed in ALLOWED_HOSTS):
        return True, url
    return False, f"仅允许 bilibili.com / b23.tv 域名（收到: {host}）"


def resolve_yt_dlp(config: dict[str, Any]) -> str | None:
    configured = str(config.get("yt_dlp_path") or "").strip()
    if configured:
        expanded = str(Path(configured).expanduser())
        if os.path.isfile(expanded) and os.access(expanded, os.X_OK):
            return expanded
    local_bin = Path.home() / ".local" / "bin" / "yt-dlp"
    if local_bin.is_file() and os.access(local_bin, os.X_OK):
        return str(local_bin)
    return shutil.which("yt-dlp")


def resolve_ffmpeg_dir(config: dict[str, Any]) -> str | None:
    configured = str(config.get("ffmpeg_dir") or "").strip()
    if configured:
        expanded = Path(configured).expanduser()
        if expanded.is_dir():
            return str(expanded)
    homebrew_ffmpeg = Path("/opt/homebrew/bin/ffmpeg")
    if homebrew_ffmpeg.is_file() and os.access(homebrew_ffmpeg, os.X_OK):
        return str(homebrew_ffmpeg.parent)
    found = shutil.which("ffmpeg")
    return str(Path(found).parent) if found else None


def load_or_create_config(config_path: Path) -> dict[str, Any]:
    config_path.parent.mkdir(parents=True, exist_ok=True)
    loaded: dict[str, Any] = {}
    if config_path.is_file():
        with config_path.open("r", encoding="utf-8") as f:
            data = json.load(f)
            if isinstance(data, dict):
                loaded = data

    merged = {**DEFAULT_CONFIG, **loaded}
    changed = not config_path.is_file()

    if str(merged.get("host")) != "127.0.0.1":
        raise ValueError("出于安全限制，host 必须为 127.0.0.1")

    if not isinstance(merged.get("token"), str) or not merged["token"].strip():
        merged["token"] = secrets.token_hex(16)
        changed = True

    if changed:
        with config_path.open("w", encoding="utf-8") as f:
            json.dump(merged, f, ensure_ascii=False, indent=2)
        try:
            os.chmod(config_path, 0o600)
        except OSError:
            pass

    return merged


def send_macos_notification(title: str, message: str) -> None:
    if sys.platform != "darwin":
        return
    osascript = shutil.which("osascript")
    if not osascript:
        return
    script = (
        "on run argv\n"
        "  display notification (item 2 of argv) with title (item 1 of argv)\n"
        "end run"
    )
    try:
        subprocess.run(
            [osascript, "-e", script, title, message],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=5,
            check=False,
        )
    except Exception:
        pass


class DownloadManager:
    def __init__(self, config: dict[str, Any]) -> None:
        self.config = config
        self.lock = threading.Lock()
        self.tasks: OrderedDict[str, dict[str, Any]] = OrderedDict()
        max_workers = max(1, int(config.get("max_workers") or 2))
        self.executor = ThreadPoolExecutor(max_workers=max_workers, thread_name_prefix="bili-dlv")

    def _trim_tasks_locked(self) -> None:
        while len(self.tasks) > MAX_TASKS:
            oldest_id, oldest = next(iter(self.tasks.items()))
            if oldest["status"] in ("queued", "downloading"):
                break
            self.tasks.pop(oldest_id, None)

    def _update_task(self, task_id: str, **fields: Any) -> dict[str, Any] | None:
        with self.lock:
            task = self.tasks.get(task_id)
            if not task:
                return None
            task.update(fields)
            task["updated_at"] = time.time()
            return dict(task)

    def get_task(self, task_id: str) -> dict[str, Any] | None:
        with self.lock:
            task = self.tasks.get(task_id)
            return dict(task) if task else None

    def list_tasks(self, limit: int = 20) -> list[dict[str, Any]]:
        with self.lock:
            items = list(self.tasks.values())[-limit:]
            return [dict(item) for item in reversed(items)]

    def enqueue(self, url: str, subtitles: bool) -> tuple[dict[str, Any], bool]:
        with self.lock:
            for existing in reversed(self.tasks.values()):
                if (
                    existing["url"] == url
                    and bool(existing["subtitles"]) == bool(subtitles)
                    and existing["status"] in ("queued", "downloading")
                ):
                    return dict(existing), True

            task_id = uuid.uuid4().hex[:12]
            now = time.time()
            task: dict[str, Any] = {
                "id": task_id,
                "url": url,
                "subtitles": bool(subtitles),
                "status": "queued",
                "stage": "排队中",
                "progress": 0.0,
                "speed": "",
                "filename": "",
                "error": "",
                "note": "",
                "created_at": now,
                "updated_at": now,
            }
            self.tasks[task_id] = task
            self._trim_tasks_locked()

        self.executor.submit(self._run_task, task_id)
        return dict(task), False

    def _build_yt_dlp_cmd(
        self,
        yt_dlp: str,
        url: str,
        subtitles: bool,
        cookie_mode: str,
    ) -> list[str]:
        output_dir = str(Path(str(self.config.get("output_dir") or "~/Movies")).expanduser())
        os.makedirs(output_dir, exist_ok=True)

        cmd = [
            yt_dlp,
            "--newline",
            "--no-color",
            "--progress-template",
            "download:[BILI_DLV_PROG]%(progress._percent_str)s|%(progress._speed_str)s",
            "-P",
            output_dir,
        ]

        ffmpeg_dir = resolve_ffmpeg_dir(self.config)
        if ffmpeg_dir:
            cmd.extend(["--ffmpeg-location", ffmpeg_dir])

        fmt = str(self.config.get("format") or "").strip()
        if fmt:
            cmd.extend(["-f", fmt])

        if cookie_mode == "browser":
            browser = str(self.config.get("cookies_browser") or "").strip()
            if browser:
                cmd.extend(["--cookies-from-browser", browser])
        elif cookie_mode == "file":
            cfile = str(self.config.get("cookies_file") or "").strip()
            if cfile:
                cmd.extend(["--cookies", str(Path(cfile).expanduser())])

        if subtitles:
            sub_langs = str(self.config.get("sub_langs") or "ai-zh,zh-Hans,zh-CN,zh,en.*").strip()
            cmd.extend([
                "--write-subs",
                "--write-auto-subs",
                "--sub-langs",
                sub_langs,
                "--convert-subs",
                "srt",
            ])

        cmd.extend(["--", url])
        return cmd

    def _run_yt_dlp_once(self, task_id: str, cmd: list[str]) -> tuple[int, str]:
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
        )
        tail_lines: list[str] = []
        assert proc.stdout is not None
        for raw_line in proc.stdout:
            line = raw_line.strip()
            if not line:
                continue
            tail_lines.append(line)
            if len(tail_lines) > 30:
                tail_lines.pop(0)

            m_prog = PROG_RE.search(line)
            if m_prog:
                try:
                    pct = max(0.0, min(100.0, float(m_prog.group(1))))
                except ValueError:
                    pct = 0.0
                speed = m_prog.group(2).strip()
                self._update_task(
                    task_id,
                    status="downloading",
                    stage="下载中",
                    progress=pct,
                    speed=speed,
                )
                continue

            m_std = STD_PROG_RE.search(line)
            if m_std:
                try:
                    pct = max(0.0, min(100.0, float(m_std.group(1))))
                except ValueError:
                    pct = 0.0
                self._update_task(task_id, status="downloading", stage="下载中", progress=pct)
                continue

            if "[Merger]" in line or "Merging formats" in line:
                self._update_task(task_id, status="downloading", stage="合并中", progress=99.0)
            elif "Writing video subtitles" in line:
                self._update_task(task_id, status="downloading", stage="下载字幕")

            m_dest = DEST_RE.search(line)
            if m_dest:
                dest_name = Path(m_dest.group(1).strip()).name
                if dest_name:
                    self._update_task(task_id, filename=dest_name)

        rc = proc.wait()
        return rc, "\n".join(tail_lines)

    def _run_task(self, task_id: str) -> None:
        task = self.get_task(task_id)
        if not task:
            return

        yt_dlp = resolve_yt_dlp(self.config)
        if not yt_dlp:
            err = "未找到 yt-dlp，请先安装"
            self._update_task(task_id, status="failed", stage="失败", error=err)
            if self.config.get("notify", True):
                send_macos_notification("B站下载失败", err)
            return

        self._update_task(task_id, status="downloading", stage="准备中", progress=0.0)

        modes: list[str] = []
        cfile = str(self.config.get("cookies_file") or "").strip()
        if cfile and Path(cfile).expanduser().is_file():
            modes.append("file")
        if str(self.config.get("cookies_browser") or "").strip():
            modes.append("browser")
        modes.append("none")

        last_rc = 1
        last_output = ""
        used_fallback_note = ""

        for idx, mode in enumerate(modes):
            if idx > 0:
                used_fallback_note = f"Cookie 回退至 {mode} 模式"
                sys.stderr.write(f"[bili-dlv] task={task_id} {used_fallback_note}\n")
                self._update_task(task_id, stage="重试中", note=used_fallback_note)

            cmd = self._build_yt_dlp_cmd(yt_dlp, task["url"], bool(task["subtitles"]), mode)
            last_rc, last_output = self._run_yt_dlp_once(task_id, cmd)
            if last_rc == 0:
                break
            if not COOKIE_ERR_RE.search(last_output):
                break
            err_hint = next((ln for ln in reversed(last_output.splitlines()) if COOKIE_ERR_RE.search(ln)), "")
            if err_hint:
                sys.stderr.write(f"[bili-dlv] task={task_id} cookie error ({mode}): {err_hint[:200]}\n")

        latest = self.get_task(task_id) or task
        label = latest.get("filename") or latest["url"]

        if last_rc == 0:
            self._update_task(
                task_id,
                status="completed",
                stage="已完成",
                progress=100.0,
                speed="",
                note=used_fallback_note,
            )
            if self.config.get("notify", True):
                send_macos_notification("B站下载完成", label)
        else:
            err_lines = [ln for ln in last_output.splitlines() if "ERROR:" in ln]
            err_msg = err_lines[-1] if err_lines else (last_output.splitlines()[-1] if last_output else f"退出码 {last_rc}")
            err_msg = err_msg[:220]
            self._update_task(task_id, status="failed", stage="失败", error=err_msg)
            if self.config.get("notify", True):
                send_macos_notification("B站下载失败", err_msg[:120])


def make_handler(manager: DownloadManager, config: dict[str, Any]) -> type[BaseHTTPRequestHandler]:
    expected_token = str(config["token"])

    class RequestHandler(BaseHTTPRequestHandler):
        server_version = f"bili-dlv-server/{VERSION}"

        def log_message(self, format: str, *args: Any) -> None:
            sys.stderr.write(f"[bili-dlv] {self.address_string()} - {format % args}\n")

        def _send_json(self, status: int, payload: dict[str, Any]) -> None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _is_authorized(self) -> bool:
            auth = self.headers.get("Authorization", "")
            token = ""
            if auth.lower().startswith("bearer "):
                token = auth[7:].strip()
            else:
                token = self.headers.get("X-Bili-DLV-Token", "").strip()
            if not token:
                return False
            return hmac.compare_digest(token, expected_token)

        def do_GET(self) -> None:
            path = urlparse(self.path).path
            if path == "/health":
                cfile = str(config.get("cookies_file") or "").strip()
                has_cookies_file = bool(cfile and Path(cfile).expanduser().is_file())
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "version": VERSION,
                        "yt_dlp": resolve_yt_dlp(config) is not None,
                        "ffmpeg": resolve_ffmpeg_dir(config) is not None,
                        "cookies_file": has_cookies_file,
                    },
                )
                return

            if not self._is_authorized():
                self._send_json(401, {"ok": False, "error": "Unauthorized"})
                return

            if path == "/tasks":
                self._send_json(200, {"ok": True, "tasks": manager.list_tasks()})
                return

            if path.startswith("/tasks/"):
                task_id = path[len("/tasks/"):].strip("/")
                task = manager.get_task(task_id)
                if not task:
                    self._send_json(404, {"ok": False, "error": "Task not found"})
                    return
                self._send_json(200, {"ok": True, "task": task})
                return

            self._send_json(404, {"ok": False, "error": "Not found"})

        def do_POST(self) -> None:
            path = urlparse(self.path).path
            if path != "/download":
                self._send_json(404, {"ok": False, "error": "Not found"})
                return

            if not self._is_authorized():
                self._send_json(401, {"ok": False, "error": "Unauthorized"})
                return

            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                self._send_json(400, {"ok": False, "error": "Invalid Content-Length"})
                return

            if length <= 0 or length > 16384:
                self._send_json(400, {"ok": False, "error": "Invalid request body size"})
                return

            try:
                raw = self.rfile.read(length)
                payload = json.loads(raw.decode("utf-8"))
            except Exception:
                self._send_json(400, {"ok": False, "error": "Invalid JSON"})
                return

            if not isinstance(payload, dict):
                self._send_json(400, {"ok": False, "error": "JSON body must be an object"})
                return

            ok, result = is_allowed_bilibili_url(payload.get("url", ""))
            if not ok:
                self._send_json(400, {"ok": False, "error": result})
                return

            subtitles = bool(payload.get("subtitles", False))
            task, deduplicated = manager.enqueue(result, subtitles)
            self._send_json(
                202,
                {
                    "ok": True,
                    "deduplicated": deduplicated,
                    "task": task,
                },
            )

    return RequestHandler


def main() -> int:
    config_path = Path(os.environ.get("BILI_DLV_CONFIG") or DEFAULT_CONFIG_PATH).expanduser()
    config = load_or_create_config(config_path)
    host = str(config["host"])
    port = int(config["port"])

    manager = DownloadManager(config)
    handler_cls = make_handler(manager, config)
    server = ThreadingHTTPServer((host, port), handler_cls)

    def handle_signal(_signum: int, _frame: Any) -> None:
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, handle_signal)
    signal.signal(signal.SIGINT, handle_signal)

    sys.stderr.write(f"[bili-dlv] Listening on http://{host}:{port} (config: {config_path})\n")
    try:
        server.serve_forever()
    finally:
        server.server_close()
        manager.executor.shutdown(wait=False)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
