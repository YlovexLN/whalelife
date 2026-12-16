/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
// 首屏主题同步：必须是 blocking 的 classic script，避免深色用户看到白屏闪烁。
// 只读 localStorage、系统偏好和显式 ?theme= 覆盖，不接触任何宿主接口。
(function () {
  var allowed = { system: 1, light: 1, dark: 1 }
  var override = null
  try {
    override = new URLSearchParams(window.location.search).get('theme')
  } catch (error) {
    override = null
  }
  var stored = null
  try {
    stored = window.localStorage.getItem('wl-theme')
  } catch (error) {
    stored = null
  }
  var mode = allowed[override] ? override : allowed[stored] ? stored : "system"
  var dark = mode === 'dark' || (mode === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches)
  var root = document.documentElement
  root.classList.toggle('dark', dark)
  root.dataset.themeMode = mode
  root.style.colorScheme = dark ? 'dark' : 'light'
})()
