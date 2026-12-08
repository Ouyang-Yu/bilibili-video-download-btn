@echo off
setlocal enabledelayedexpansion

REM 接收来自浏览器的 bili-dlv://https://www.bilibili.com/... 参数
set "RAW_URL=%~1"
if "%RAW_URL%"=="" exit /b 1

REM 去掉前缀 bili-dlv:// 并修复浏览器可能剥离的内层冒号或缺失协议头
set "TARGET_URL=%RAW_URL:bili-dlv://=%"
if /i "!TARGET_URL:~0,7!"=="https//" set "TARGET_URL=https://!TARGET_URL:~7!"
if /i "!TARGET_URL:~0,6!"=="http//" set "TARGET_URL=http://!TARGET_URL:~6!"
if /i not "!TARGET_URL:~0,7!"=="http://" if /i not "!TARGET_URL:~0,8!"=="https://" set "TARGET_URL=https://!TARGET_URL!"

REM 确保输出目录存在，默认下载到当前用户的 Videos 目录
set "OUT_DIR=%USERPROFILE%\Videos\Bilibili"
if not exist "%OUT_DIR%" mkdir "%OUT_DIR%"

REM 最小化启动 yt-dlp 下载（如需改用 BBDown，可替换为 BBDown "%TARGET_URL%"）
start /min "" cmd /c "yt-dlp -P "%OUT_DIR%" "%TARGET_URL%" || pause"
