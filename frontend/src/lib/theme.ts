/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { ref, computed } from 'vue'

export type ThemeMode = 'system' | 'light' | 'dark'

const STORAGE_KEY = 'wl-theme'
const media = typeof window === "undefined" ? null : window.matchMedia("(prefers-color-scheme: dark)")

function readOverride(): ThemeMode | null {
  // 只用于截图与视觉验收的显式覆盖，优先级高于 localStorage。
  if (typeof window === 'undefined') return null
  const value = new URLSearchParams(window.location.search).get('theme')
  if (value === 'light' || value === 'dark' || value === 'system') return value
  return null
}

function readStored(): ThemeMode {
  const override = readOverride()
  if (override) return override
  try {
    const value = window.localStorage.getItem(STORAGE_KEY)
    if (value === 'light' || value === 'dark' || value === 'system') return value
    return "system"
  } catch {
    return "system"
  }
}

export const themeMode = ref<ThemeMode>(readStored())

function systemPrefersDark() {
  return media ? media.matches : false
}

export const isDark = computed(() =>
  themeMode.value === 'dark' || (themeMode.value === 'system' && systemPrefersDark()),
)

/** 把当前模式同步到 <html>：class + color-scheme + data 属性。 */
export function applyTheme() {
  if (typeof document === "undefined") return
  const root = document.documentElement
  root.classList.toggle('dark', isDark.value)
  root.dataset.themeMode = themeMode.value
  root.style.colorScheme = isDark.value ? 'dark' : 'light'
}

export function setThemeMode(mode: ThemeMode) {
  themeMode.value = mode
  try {
    window.localStorage.setItem(STORAGE_KEY, mode)
  } catch {
    /* 隐私模式下写入失败不影响本次会话 */
  }
  applyTheme()
}

/** 系统主题变化时，仅 system 模式需要跟随。 */
export function watchSystemTheme() {
  if (!media) return () => {}
  const onChange = () => { if (themeMode.value === 'system') applyTheme() }
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

export const themeLabel: Record<ThemeMode, string> = {
  system: "跟随系统",
  light: "浅色",
  dark: "深色",
}