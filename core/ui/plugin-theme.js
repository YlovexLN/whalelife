/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
// WhaleLife 插件页主题同步（方案 A 可选脚本，也可被方案 B 单独引入）。
// 与主控制台共用同源 localStorage('wl-theme')；同时接收宿主 postMessage、storage 事件
// 与系统偏好变化，在 <html> 上维护 .dark、data-theme-mode 与 color-scheme。
(function () {
  'use strict';
  var STORAGE_KEY = 'wl-theme';
  var root = document.documentElement;
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var currentMode = 'system';
  var currentDark = false;

  function validMode(value) {
    return value === 'system' || value === 'light' || value === 'dark';
  }
  function readMode() {
    try {
      var value = window.localStorage.getItem(STORAGE_KEY);
      if (validMode(value)) return value;
    } catch (error) {
      // 隐私模式或存储不可用时使用系统偏好。
    }
    return 'system';
  }
  function resolveDark(mode) {
    if (mode === 'dark') return true;
    if (mode === 'light') return false;
    return !!media && media.matches;
  }
  function apply(mode, dark) {
    if (validMode(mode)) currentMode = mode;
    currentDark = typeof dark === 'boolean' ? dark : resolveDark(currentMode);
    root.classList.toggle('dark', currentDark);
    root.dataset.themeMode = currentMode;
    root.style.colorScheme = currentDark ? 'dark' : 'light';
    try {
      window.dispatchEvent(new CustomEvent('whalelife:theme-change', {
        detail: { mode: currentMode, dark: currentDark },
      }));
    } catch (error) {
      // 旧环境不支持 CustomEvent 时忽略事件，DOM 状态仍已更新。
    }
  }

  apply(readMode());

  window.addEventListener('message', function (event) {
    if (event.origin !== window.location.origin) return;
    if (window.parent !== window && event.source !== window.parent) return;
    var data = event.data;
    if (!data || typeof data !== 'object' || data.type !== 'whalelife:theme') return;
    if (!validMode(data.mode)) return;
    apply(data.mode, typeof data.dark === 'boolean' ? data.dark : undefined);
  });

  window.addEventListener('storage', function (event) {
    if (event.key !== STORAGE_KEY) return;
    var next = validMode(event.newValue) ? event.newValue : 'system';
    apply(next);
  });

  if (media) {
    var onSystemChange = function () {
      if (currentMode === 'system') apply('system');
    };
    if (media.addEventListener) media.addEventListener('change', onSystemChange);
    else if (media.addListener) media.addListener(onSystemChange);
  }

  // 宿主收到后补发当前主题，兼容脚本晚于 iframe load 挂载的场景。
  try {
    if (window.parent !== window) {
      window.parent.postMessage({ type: 'whalelife:theme-request' }, window.location.origin);
    }
  } catch (error) {
    // 顶层打开或无宿主时忽略。
  }
})();
