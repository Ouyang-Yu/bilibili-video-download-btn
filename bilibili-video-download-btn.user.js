// ==UserScript==
// @name         B站视频下载按钮（复制命令 / 本地服务 / 协议唤起）
// @name:en      Bilibili Video Download Button (Copy / Local HTTP / Protocol)
// @namespace    https://github.com/Ouyang-Yu/bilibili-video-download-btn
// @version      1.1.0
// @author       Ouyang-Yu
// @description  在B站视频工具栏点赞左侧添加下载按钮：自动清洗追踪参数（保留分P），支持复制 yt-dlp / BBDown / dlv 命令、推送至本地轻量 HTTP 下载服务（按钮实时显示进度、可选连带下载 CC/AI 字幕），以及可选本地协议唤起。
// @description:en Adds a download button next to the Like button on Bilibili video pages. Cleans tracking params (preserves ?p=), copies customizable commands, pushes to a local HTTP download server with live progress & optional CC subtitles, or triggers a local protocol handler.
// @license      MIT
// @icon         https://www.bilibili.com/favicon.ico
// @homepageURL  https://github.com/Ouyang-Yu/bilibili-video-download-btn
// @supportURL   https://github.com/Ouyang-Yu/bilibili-video-download-btn/issues
// @match        https://www.bilibili.com/video/*
// @match        https://www.bilibili.com/list/*
// @match        https://www.bilibili.com/bangumi/play/*
// @grant        GM_setClipboard
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @grant        GM_addStyle
// @grant        GM_xmlhttpRequest
// @connect      127.0.0.1
// @connect      localhost
// @run-at       document-idle
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  const STORAGE_KEY = 'bili_dlv_btn_config_v1';
  const WRAP_ID = 'bili-dlv-btn-wrap';
  const BTN_ID = 'bili-dlv-btn';
  const LABEL_ID = 'bili-dlv-btn-label';
  const STYLE_ID = 'bili-dlv-btn-style';
  const DEFAULT_LABEL = '下载';

  const PRESETS = {
    'yt-dlp': 'yt-dlp "{url}"',
    BBDown: 'BBDown "{url}"',
    dlv: 'dlv "{url}"'
  };

  const DEFAULT_CONFIG = {
    preset: 'yt-dlp',
    customTemplate: 'yt-dlp "{url}"',
    cleanUrl: true,
    protocolEnabled: false,
    protocolScheme: 'bili-dlv://',
    httpEnabled: false,
    httpEndpoint: 'http://127.0.0.1:19876',
    httpToken: '',
    downloadSubtitles: false
  };

  const FORBIDDEN_SCHEMES = new Set([
    'http://',
    'https://',
    'javascript://',
    'data://',
    'file://'
  ]);

  let menuIds = [];
  let resetTimer = null;
  let mountTimer = null;
  let pollTimer = null;
  let activePollRunId = 0;
  let lastKnownHref = window.location.href;
  let historyHooked = false;

  function isValidProtocolScheme(scheme) {
    if (typeof scheme !== 'string') return false;
    const trimmed = scheme.trim();
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/$/.test(trimmed)) return false;
    return !FORBIDDEN_SCHEMES.has(trimmed.toLowerCase());
  }

  function normalizeHttpEndpoint(endpoint) {
    if (typeof endpoint !== 'string') return '';
    return endpoint.trim().replace(/\/+$/, '');
  }

  function isValidHttpEndpoint(endpoint) {
    const normalized = normalizeHttpEndpoint(endpoint);
    if (!normalized) return false;
    try {
      const parsed = new URL(normalized);
      if (parsed.protocol !== 'http:') return false;
      const host = parsed.hostname.toLowerCase();
      return host === '127.0.0.1' || host === 'localhost';
    } catch (_) {
      return false;
    }
  }

  function loadConfig() {
    let saved = {};
    try {
      if (typeof GM_getValue === 'function') {
        const raw = GM_getValue(STORAGE_KEY, null);
        if (raw && typeof raw === 'object') {
          saved = raw;
        } else if (typeof raw === 'string') {
          saved = JSON.parse(raw);
        }
      }
    } catch (_) {
      saved = {};
    }

    const merged = {
      ...DEFAULT_CONFIG,
      ...saved
    };

    if (
      merged.preset !== 'custom' &&
      !Object.prototype.hasOwnProperty.call(PRESETS, merged.preset)
    ) {
      merged.preset = DEFAULT_CONFIG.preset;
    }

    if (typeof merged.customTemplate !== 'string' || !merged.customTemplate.trim()) {
      merged.customTemplate = DEFAULT_CONFIG.customTemplate;
    }

    merged.cleanUrl = Boolean(merged.cleanUrl);
    merged.protocolEnabled = Boolean(merged.protocolEnabled);
    merged.httpEnabled = Boolean(merged.httpEnabled);
    merged.downloadSubtitles = Boolean(merged.downloadSubtitles);

    if (!isValidProtocolScheme(merged.protocolScheme)) {
      merged.protocolScheme = DEFAULT_CONFIG.protocolScheme;
    }

    if (!isValidHttpEndpoint(merged.httpEndpoint)) {
      merged.httpEndpoint = DEFAULT_CONFIG.httpEndpoint;
    } else {
      merged.httpEndpoint = normalizeHttpEndpoint(merged.httpEndpoint);
    }

    if (typeof merged.httpToken !== 'string') {
      merged.httpToken = '';
    } else {
      merged.httpToken = merged.httpToken.trim();
    }

    return merged;
  }

  function saveConfig(nextConfig) {
    try {
      if (typeof GM_setValue === 'function') {
        GM_setValue(STORAGE_KEY, nextConfig);
      }
    } catch (_) {
      // Ignore storage write errors in restricted environments
    }
  }

  function getActiveTemplate(config) {
    if (config.preset === 'custom') {
      return config.customTemplate || DEFAULT_CONFIG.customTemplate;
    }
    return PRESETS[config.preset] || PRESETS[DEFAULT_CONFIG.preset];
  }

  function getTargetUrl(cleanUrl) {
    const rawHref = window.location.href;
    if (!cleanUrl) return rawHref;

    try {
      const parsed = new URL(rawHref);
      const pathname = parsed.pathname.replace(/\/+$/, '');
      const params = parsed.searchParams;
      const pRaw = params.get('p');
      const pNum = pRaw && /^\d+$/.test(pRaw) ? parseInt(pRaw, 10) : 1;

      if (pathname.startsWith('/list/')) {
        const bvid = params.get('bvid');
        if (bvid && /^BV[0-9A-Za-z]+$/i.test(bvid)) {
          const base = `${parsed.origin}/video/${bvid}`;
          return pNum > 1 ? `${base}?p=${pNum}` : base;
        }
      }

      if (pathname.startsWith('/video/')) {
        const base = `${parsed.origin}${pathname}`;
        return pNum > 1 ? `${base}?p=${pNum}` : base;
      }

      if (pathname.startsWith('/bangumi/play/')) {
        return `${parsed.origin}${pathname}`;
      }

      return `${parsed.origin}${pathname}`;
    } catch (_) {
      return rawHref;
    }
  }

  function sanitizeUrlForShell(url) {
    try {
      const normalized = new URL(url).href;
      return normalized.replace(/"/g, '%22');
    } catch (_) {
      return String(url).replace(/"/g, '%22');
    }
  }

  function buildCommand(url, config) {
    const template = getActiveTemplate(config);
    const safeUrl = sanitizeUrlForShell(url);
    if (template.includes('{url}')) {
      return template.replace(/\{url\}/g, safeUrl);
    }
    return `${template.trim()} "${safeUrl}"`;
  }

  function copyToClipboardSync(text) {
    if (typeof GM_setClipboard === 'function') {
      GM_setClipboard(text, 'text');
      return true;
    }
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text);
    }
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);
    return true;
  }

  function stripSchemeForProtocol(url) {
    return String(url).replace(/^https?:\/\//i, '');
  }

  function triggerLocalProtocol(url, config) {
    if (!config.protocolEnabled) return false;
    const scheme = (config.protocolScheme || '').trim();
    if (!isValidProtocolScheme(scheme)) return false;

    const anchor = document.createElement('a');
    anchor.href = `${scheme}${stripSchemeForProtocol(url)}`;
    anchor.style.cssText =
      'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;';
    document.body.appendChild(anchor);
    anchor.click();
    setTimeout(() => {
      if (anchor.parentNode) {
        anchor.parentNode.removeChild(anchor);
      }
    }, 500);
    return true;
  }

  function gmRequestJson({ method, url, token, body, timeout = 8000 }) {
    return new Promise((resolve, reject) => {
      if (typeof GM_xmlhttpRequest !== 'function') {
        reject(new Error('GM_xmlhttpRequest_UNAVAILABLE'));
        return;
      }

      const headers = { Accept: 'application/json' };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
      }

      GM_xmlhttpRequest({
        method,
        url,
        headers,
        data: body !== undefined ? JSON.stringify(body) : undefined,
        timeout,
        onload(resp) {
          let data = null;
          try {
            data = resp.responseText ? JSON.parse(resp.responseText) : null;
          } catch (_) {
            data = null;
          }
          resolve({ status: resp.status, data, raw: resp.responseText });
        },
        onerror() {
          reject(new Error('NETWORK_ERROR'));
        },
        ontimeout() {
          reject(new Error('TIMEOUT'));
        }
      });
    });
  }

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const css = `
      #${WRAP_ID} {
        display: inline-flex;
        align-items: center;
      }
      #${BTN_ID} {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        width: auto;
        min-width: 56px;
        white-space: nowrap;
        cursor: pointer;
        user-select: none;
        color: var(--text2, #61666d);
        font-size: 13px;
        line-height: 1;
        transition: color 0.2s ease, opacity 0.2s ease;
        background: transparent;
        border: none;
        padding: 0;
        margin-right: 4px;
        outline: none;
      }
      #${BTN_ID}:hover {
        color: var(--brand_blue, #00aeec);
      }
      #${BTN_ID}.is-loading {
        opacity: 0.85;
        color: var(--brand_blue, #00aeec);
      }
      #${BTN_ID}.is-success {
        color: var(--brand_blue, #00aeec);
      }
      #${BTN_ID}.is-error {
        color: #f25d8e;
      }
      #${BTN_ID} .bili-dlv-icon {
        width: 24px;
        height: 24px;
        flex-shrink: 0;
      }
    `;

    if (typeof GM_addStyle === 'function') {
      const styleEl = GM_addStyle(css);
      if (styleEl && !styleEl.id) {
        styleEl.id = STYLE_ID;
      }
      return;
    }

    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
  }

  function createDownloadSvg() {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', 'bili-dlv-icon');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '24');
    svg.setAttribute('height', '24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('aria-hidden', 'true');

    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', 'M12 16L7 11H10V4H14V11H17L12 16ZM5 18H19V20H5V18Z');
    path.setAttribute('fill', 'currentColor');
    svg.appendChild(path);
    return svg;
  }

  function buildButtonTooltip(config) {
    const cleanText = config.cleanUrl ? '清洗追踪参数' : '保留原始参数';
    if (config.httpEnabled) {
      const subText = config.downloadSubtitles ? '含CC字幕' : '仅视频';
      return `点击推送至本地服务下载（${config.httpEndpoint} | ${subText} | ${cleanText}）`;
    }
    const template = getActiveTemplate(config);
    const protoText = config.protocolEnabled
      ? `并唤起 ${config.protocolScheme}`
      : '仅复制命令';
    return `点击复制下载命令（${template} | ${cleanText} | ${protoText}）`;
  }

  function refreshButtonTooltip() {
    const btn = document.getElementById(BTN_ID);
    if (!btn) return;
    btn.title = buildButtonTooltip(loadConfig());
  }

  function setButtonState(text, stateClass, autoResetMs = 0, customTitle = '') {
    const btn = document.getElementById(BTN_ID);
    const label = document.getElementById(LABEL_ID);
    if (!btn || !label) return;

    btn.classList.remove('is-loading', 'is-success', 'is-error');
    if (stateClass) btn.classList.add(stateClass);
    label.textContent = text;
    if (customTitle) {
      btn.title = customTitle;
    }

    if (resetTimer) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }

    if (autoResetMs > 0) {
      resetTimer = setTimeout(() => {
        btn.classList.remove('is-loading', 'is-success', 'is-error');
        label.textContent = DEFAULT_LABEL;
        btn.title = buildButtonTooltip(loadConfig());
        resetTimer = null;
      }, autoResetMs);
    }
  }

  function stopPolling(resetButton = false) {
    activePollRunId += 1;
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
    if (resetButton) {
      setButtonState(DEFAULT_LABEL, '', 0, buildButtonTooltip(loadConfig()));
    }
  }

  function formatTaskStageText(task) {
    if (!task) return '下载中...';
    if (task.status === 'queued') return '排队中...';
    if (task.stage === '合并中') return '合并中...';
    if (task.stage === '下载字幕') return '下载字幕...';
    if (task.stage === '重试中') return '重试中...';
    const pct = typeof task.progress === 'number' ? Math.round(task.progress) : 0;
    if (pct > 0 && pct <= 100) {
      return `下载 ${pct}%`;
    }
    return task.stage || '准备中...';
  }

  function pollTaskProgress(taskId, config, runId) {
    if (runId !== activePollRunId) return;

    gmRequestJson({
      method: 'GET',
      url: `${config.httpEndpoint}/tasks/${encodeURIComponent(taskId)}`,
      token: config.httpToken,
      timeout: 5000
    })
      .then(({ status, data }) => {
        if (runId !== activePollRunId) return;
        if (status !== 200 || !data || !data.task) {
          setButtonState('状态查询失败', 'is-error', 3000);
          return;
        }
        const task = data.task;
        if (task.status === 'completed') {
          const title = task.filename ? `已完成：${task.filename}` : '下载完成';
          setButtonState('下载完成 ✓', 'is-success', 3000, title);
          return;
        }
        if (task.status === 'failed') {
          const errTip = task.error ? `下载失败：${task.error}` : '下载失败';
          setButtonState('下载失败', 'is-error', 3500, errTip);
          return;
        }

        const speedInfo = task.speed ? ` (${task.speed})` : '';
        const tip = `${task.stage || '下载中'}${speedInfo}${task.filename ? ` - ${task.filename}` : ''}`;
        setButtonState(formatTaskStageText(task), 'is-loading', 0, tip);
        pollTimer = setTimeout(() => pollTaskProgress(taskId, config, runId), 1200);
      })
      .catch(() => {
        if (runId !== activePollRunId) return;
        setButtonState('服务连接中断', 'is-error', 3000);
      });
  }

  function fallbackCopyOnHttpFailure(command, labelText) {
    try {
      const res = copyToClipboardSync(command);
      if (res && typeof res.then === 'function') {
        res
          .then(() => setButtonState(labelText, 'is-error', 3000))
          .catch(() => setButtonState('请求失败', 'is-error', 3000));
      } else {
        setButtonState(labelText, 'is-error', 3000);
      }
    } catch (_) {
      setButtonState('请求失败', 'is-error', 3000);
    }
  }

  function handleHttpDownload(targetUrl, command, config) {
    if (!config.httpToken) {
      fallbackCopyOnHttpFailure(command, '请先配置Token(已复制)');
      return;
    }
    if (!isValidHttpEndpoint(config.httpEndpoint)) {
      fallbackCopyOnHttpFailure(command, '服务地址无效(已复制)');
      return;
    }

    stopPolling(false);
    const runId = activePollRunId;
    setButtonState('提交中...', 'is-loading', 0);

    gmRequestJson({
      method: 'POST',
      url: `${config.httpEndpoint}/download`,
      token: config.httpToken,
      body: {
        url: targetUrl,
        subtitles: Boolean(config.downloadSubtitles)
      },
      timeout: 8000
    })
      .then(({ status, data }) => {
        if (runId !== activePollRunId) return;
        if (status === 401) {
          fallbackCopyOnHttpFailure(command, 'Token错误(已复制)');
          return;
        }
        if (status >= 400 || !data || !data.ok || !data.task) {
          const errMsg = data && data.error ? data.error : `HTTP ${status}`;
          fallbackCopyOnHttpFailure(command, '提交失败(已复制)');
          const btn = document.getElementById(BTN_ID);
          if (btn) btn.title = errMsg;
          return;
        }

        const task = data.task;
        setButtonState(formatTaskStageText(task), 'is-loading', 0);
        pollTimer = setTimeout(() => pollTaskProgress(task.id, config, runId), 800);
      })
      .catch(() => {
        if (runId !== activePollRunId) return;
        fallbackCopyOnHttpFailure(command, '服务未启动(已复制)');
      });
  }

  function handleButtonClick(event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    const config = loadConfig();
    const targetUrl = getTargetUrl(config.cleanUrl);
    const command = buildCommand(targetUrl, config);

    if (config.httpEnabled) {
      handleHttpDownload(targetUrl, command, config);
      return;
    }

    try {
      const copyResult = copyToClipboardSync(command);
      const triggered = triggerLocalProtocol(targetUrl, config);
      if (copyResult && typeof copyResult.then === 'function') {
        copyResult
          .then(() => {
            setButtonState(triggered ? '已复制并唤起' : '已复制', 'is-success', 2000);
          })
          .catch((err) => {
            console.error('[B站视频下载按钮]', err);
            setButtonState('复制失败', 'is-error', 2000);
          });
      } else {
        setButtonState(triggered ? '已复制并唤起' : '已复制', 'is-success', 2000);
      }
    } catch (err) {
      console.error('[B站视频下载按钮]', err);
      setButtonState('复制失败', 'is-error', 2000);
    }
  }

  function findToolbarContainer() {
    return (
      document.querySelector('#arc_toolbar_report .video-toolbar-left-main') ||
      document.querySelector('#arc_toolbar_report .video-toolbar-left') ||
      document.querySelector('.video-toolbar-left-main') ||
      document.querySelector('.video-toolbar-left') ||
      document.querySelector('.toolbar-left')
    );
  }

  function mountButton() {
    if (document.getElementById(WRAP_ID)) return true;
    const container = findToolbarContainer();
    if (!container) return false;

    injectStyle();
    const config = loadConfig();

    const wrap = document.createElement('div');
    wrap.id = WRAP_ID;
    wrap.className = 'toolbar-left-item-wrap';

    const btn = document.createElement('button');
    btn.id = BTN_ID;
    btn.type = 'button';
    btn.className = 'video-toolbar-left-item';
    btn.title = buildButtonTooltip(config);

    const svg = createDownloadSvg();
    const label = document.createElement('span');
    label.id = LABEL_ID;
    label.className = 'info-text';
    label.textContent = DEFAULT_LABEL;

    btn.appendChild(svg);
    btn.appendChild(label);
    btn.addEventListener('click', handleButtonClick);

    wrap.appendChild(btn);
    container.insertBefore(wrap, container.firstChild);
    return true;
  }

  function scheduleMount() {
    if (window.location.href !== lastKnownHref) {
      lastKnownHref = window.location.href;
      stopPolling(true);
    }
    if (mountTimer) return;
    mountTimer = setTimeout(() => {
      mountTimer = null;
      if (!document.getElementById(WRAP_ID)) {
        mountButton();
      }
    }, 150);
  }

  function hookHistoryNavigation() {
    if (historyHooked) return;
    historyHooked = true;

    const wrapHistoryMethod = (methodName) => {
      const original = window.history[methodName];
      if (typeof original !== 'function') return;
      window.history[methodName] = function (...args) {
        const result = original.apply(this, args);
        scheduleMount();
        return result;
      };
    };

    wrapHistoryMethod('pushState');
    wrapHistoryMethod('replaceState');
    window.addEventListener('popstate', scheduleMount);
  }

  function observeDomChanges() {
    const target = document.body || document.documentElement;
    if (!target || typeof MutationObserver !== 'function') return;

    const observer = new MutationObserver(() => {
      if (window.location.href !== lastKnownHref || !document.getElementById(WRAP_ID)) {
        scheduleMount();
      }
    });
    observer.observe(target, { childList: true, subtree: true });
  }

  function clearMenus() {
    if (typeof GM_unregisterMenuCommand !== 'function') {
      menuIds = [];
      return;
    }
    for (const id of menuIds) {
      try {
        GM_unregisterMenuCommand(id);
      } catch (_) {
        // Ignore unregister failures
      }
    }
    menuIds = [];
  }

  function registerMenus() {
    if (typeof GM_registerMenuCommand !== 'function') return;
    clearMenus();

    const config = loadConfig();
    const activeLabel =
      config.preset === 'custom'
        ? `自定义 (${config.customTemplate})`
        : config.preset;

    const addMenu = (title, handler) => {
      const id = GM_registerMenuCommand(title, handler);
      if (id !== undefined) menuIds.push(id);
    };

    addMenu(`本地 HTTP 服务推送：${config.httpEnabled ? '已开启' : '已关闭'}`, () => {
      const current = loadConfig();
      current.httpEnabled = !current.httpEnabled;
      saveConfig(current);
      registerMenus();
      refreshButtonTooltip();
    });

    addMenu(
      `配置本地服务地址与 Token (${config.httpToken ? '已填Token' : '未填Token'})`,
      () => {
        const current = loadConfig();
        const nextEndpoint = window.prompt(
          '请输入本地服务地址（仅支持 http://127.0.0.1[:端口] 或 http://localhost[:端口]）：',
          current.httpEndpoint
        );
        if (nextEndpoint === null) return;

        const normalizedEndpoint = normalizeHttpEndpoint(nextEndpoint);
        if (!isValidHttpEndpoint(normalizedEndpoint)) {
          window.alert('服务地址无效！仅支持 http://127.0.0.1:19876 或 http://localhost:端口');
          return;
        }

        const nextToken = window.prompt(
          '请输入本地服务鉴权 Token（在 ~/.config/bili-dlv-server/config.json 中查看）：',
          current.httpToken
        );
        if (nextToken === null) return;

        current.httpEndpoint = normalizedEndpoint;
        current.httpToken = nextToken.trim();
        saveConfig(current);
        registerMenus();
        refreshButtonTooltip();

        gmRequestJson({
          method: 'GET',
          url: `${current.httpEndpoint}/health`,
          timeout: 4000
        })
          .then(({ status, data }) => {
            if (status === 200 && data && data.ok) {
              window.alert(
                `连接本地服务成功！版本 ${data.version || ''}（yt-dlp: ${data.yt_dlp ? '就绪' : '未找到'}，ffmpeg: ${data.ffmpeg ? '就绪' : '未找到'}）`
              );
            } else {
              window.alert(`本地服务返回异常状态（HTTP ${status}）`);
            }
          })
          .catch(() => {
            window.alert('配置已保存，但暂未检测到本地服务运行。请先启动 bili-dlv-server。');
          });
      }
    );

    addMenu(`连带下载 CC 字幕：${config.downloadSubtitles ? '已开启' : '已关闭'}`, () => {
      const current = loadConfig();
      current.downloadSubtitles = !current.downloadSubtitles;
      saveConfig(current);
      registerMenus();
      refreshButtonTooltip();
    });

    addMenu(`命令模板：${activeLabel}`, () => {
      const current = loadConfig();
      const input = window.prompt(
        [
          '请选择预设编号或直接输入自定义命令模板（使用 {url} 代表视频链接）：',
          '1 = yt-dlp "{url}"',
          '2 = BBDown "{url}"',
          '3 = dlv "{url}"',
          '',
          `当前模板：${getActiveTemplate(current)}`
        ].join('\n'),
        getActiveTemplate(current)
      );

      if (input === null) return;
      const trimmed = input.trim();
      if (!trimmed) return;

      if (trimmed === '1') {
        current.preset = 'yt-dlp';
      } else if (trimmed === '2') {
        current.preset = 'BBDown';
      } else if (trimmed === '3') {
        current.preset = 'dlv';
      } else {
        current.preset = 'custom';
        current.customTemplate = trimmed.includes('{url}')
          ? trimmed
          : `${trimmed} "{url}"`;
      }

      saveConfig(current);
      registerMenus();
      refreshButtonTooltip();
    });

    addMenu(`清洗追踪参数：${config.cleanUrl ? '已开启' : '已关闭'}`, () => {
      const current = loadConfig();
      current.cleanUrl = !current.cleanUrl;
      saveConfig(current);
      registerMenus();
      refreshButtonTooltip();
    });

    addMenu(
      `本地协议唤起 (${config.protocolScheme})：${config.protocolEnabled ? '已开启' : '已关闭'}`,
      () => {
        const current = loadConfig();
        current.protocolEnabled = !current.protocolEnabled;
        saveConfig(current);
        registerMenus();
        refreshButtonTooltip();
      }
    );

    addMenu(`修改本地协议前缀：${config.protocolScheme}`, () => {
      const current = loadConfig();
      const input = window.prompt(
        '请输入本地协议前缀（必须以 :// 结尾，例如 bili-dlv://）：',
        current.protocolScheme
      );
      if (input === null) return;
      const trimmed = input.trim();
      if (!isValidProtocolScheme(trimmed)) {
        window.alert('协议格式无效！请输入类似 bili-dlv:// 的自定义协议（禁止 http/https/javascript/data/file）。');
        return;
      }
      current.protocolScheme = trimmed;
      saveConfig(current);
      registerMenus();
      refreshButtonTooltip();
    });

    addMenu('恢复默认设置', () => {
      saveConfig({ ...DEFAULT_CONFIG });
      registerMenus();
      refreshButtonTooltip();
    });
  }

  registerMenus();
  mountButton();
  hookHistoryNavigation();
  observeDomChanges();
})();
