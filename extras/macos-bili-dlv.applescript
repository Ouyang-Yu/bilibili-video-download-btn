(*
  macos-bili-dlv.applescript
  配合油猴脚本「B站视频下载按钮」的本地协议（bili-dlv://）使用。
  在脚本编辑器中导出为应用程序（如 BiliDownloader.app），并在 Info.plist 中注册 bili-dlv 协议即可。
*)

property DLV_CMD : "yt-dlp -P \"$HOME/Movies\""
-- 如已安装本仓库 extras/dlv 或自定义命令，可改为：
-- property DLV_CMD : "$HOME/.local/bin/dlv"
-- property DLV_CMD : "BBDown"

on open location this_URL
	-- 1. 记录当前前台浏览器应用，执行完后将焦点还给它
	set browserApp to ""
	tell application "System Events"
		try
			set browserApp to name of first application process whose frontmost is true
		end try
	end tell

	-- 2. 解析 bili-dlv:// 协议后的目标链接
	set AppleScript's text item delimiters to "bili-dlv://"
	set urlParts to text items of this_URL
	if (count of urlParts) > 1 then
		set target_url to item 2 of urlParts
	else
		set target_url to this_URL
	end if
	set AppleScript's text item delimiters to ""

	-- 兼容浏览器剥离内层冒号（https// -> https://）及无协议头的简写格式
	if target_url starts with "https//" then
		set target_url to "https://" & text 8 thru -1 of target_url
	else if target_url starts with "http//" then
		set target_url to "http://" & text 7 thru -1 of target_url
	else if target_url does not start with "http://" and target_url does not start with "https://" then
		set target_url to "https://" & target_url
	end if

	-- 3. 在 Terminal 后台执行下载命令（不抢占屏幕焦点）
	tell application "Terminal"
		do script DLV_CMD & " " & quoted form of target_url
		try
			set miniaturized of window 1 to true
		end try
	end tell

	-- 4. 将焦点还给原浏览器
	if browserApp is not "" then
		try
			tell application browserApp to activate
		end try
	end if
end open location
