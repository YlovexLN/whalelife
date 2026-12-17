/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { ref, computed } from 'vue'

export type RouteId =
  | "overview"
  | "models"
  | "bindings"
  | "personas"
  | "chat"
  | "memory"
  | "plugins"
  | "store"
  | "logs"
  | "system"
  | "plugin-page"

export interface NavItem {
  id: RouteId
  label: string
  icon: string
  description: string
}

export interface NavGroup {
  label: string
  items: NavItem[]
}

export const navigation: NavGroup[] = [
  {
    label: "工作空间",
    items: [
      { id: "overview", label: "概览", icon: "grid", description: "本机运行状态与服务概况" },
      { id: "models", label: "模型服务", icon: "cube", description: "模型连接的统一配置入口" },
      { id: "bindings", label: "使用配置", icon: "sliders", description: "各渠道使用的模型与人格绑定" },
      { id: "personas", label: "人格配置", icon: "persona", description: "人格、语气与权限" },
      { id: "chat", label: "对话", icon: "chat", description: "与鲸鲸的本地对话工作台" },
    ],
  },
  {
    label: "管理",
    items: [
      { id: "memory", label: "记忆管理", icon: "database", description: "事实、日记、摘要与备份" },
      { id: "plugins", label: "插件管理", icon: "puzzle", description: "启停、重载与插件页面" },
      { id: "store", label: "插件商店", icon: "spark", description: "浏览、安装、卸载与更新插件" },
      { id: "logs", label: "运行日志", icon: "terminal", description: "宿主与插件的运行记录" },
      { id: "system", label: "系统设置", icon: "monitor", description: "本体更新、访问、网络与缓存诊断" },
    ],
  },
]

const allItems = navigation.flatMap((group) => group.items)

const PLUGIN_PREFIXES = ["extension:", "plugin:"]

/** 旧控制台把插件页面编码在 hash 里（#extension:<path> / #plugin:<id>），保持兼容。 */
export function isPluginPageHash(raw: string) {
  return PLUGIN_PREFIXES.some((prefix) => raw.startsWith(prefix))
}

const MARKET_PREFIX = "market/"
const VALID_PLUGIN_ID = /^[a-z][a-z0-9-]*(?:\/[a-z][a-z0-9-]*)*$/

function parseHash(hash: string): RouteId {
  const raw = hash.replace(/^#\/?/, '').split('?')[0]
  if (isPluginPageHash(raw)) return "plugin-page"
  // 主干把已登录的 /market/ 重定向到商店路由，这里继续落到插件商店，避免旧链接失效。
  if (raw === "market" || raw.startsWith(MARKET_PREFIX)) return "store"
  // 兼容旧控制台的系统设置书签 #settings。
  if (raw === "settings") return "system"
  const direct = allItems.find((item) => item.id === raw)
  return direct ? direct.id : "overview"
}

export const rawHash = ref(typeof window === "undefined" ? "" : window.location.hash)

export const routeId = ref<RouteId>(parseHash(rawHash.value))

export const route = computed<NavItem>(() => {
  if (routeId.value === "plugin-page") {
    return { id: "plugin-page", label: "插件页面", icon: "puzzle", description: "插件注册的独立页面" }
  }
  return allItems.find((item) => item.id === routeId.value) ?? allItems[0]
})

export const pluginHash = computed(() => {
  const raw = rawHash.value.replace(/^#\/?/, "").split("?")[0]
  if (!isPluginPageHash(raw)) return null
  const [kind, ...rest] = raw.split(":")
  const value = rest.join(":")
  try {
    return { kind, value: decodeURIComponent(value) }
  } catch {
    return null
  }
})

export const marketTarget = computed<string>(() => {
  const raw = rawHash.value.replace(/^#\/?/, "").split("?")[0]
  if (!raw.startsWith(MARKET_PREFIX)) return ""
  const value = raw.slice(MARKET_PREFIX.length)
  try {
    const decoded = decodeURIComponent(value)
    return VALID_PLUGIN_ID.test(decoded) ? decoded : ""
  } catch {
    return ""
  }
})

export function navigate(id: RouteId) {
  const next = "#" + id
  if (window.location.hash !== next) window.location.hash = next
  rawHash.value = next
  routeId.value = id
}

export function navigateHash(hash: string) {
  const next = hash.startsWith("#") ? hash : "#" + hash
  if (window.location.hash !== next) window.location.hash = next
  rawHash.value = next
  routeId.value = parseHash(next)
}

export function startRouter() {
  const sync = () => {
    rawHash.value = window.location.hash
    routeId.value = parseHash(window.location.hash)
  }
  window.addEventListener("hashchange", sync)
  sync()
  return () => window.removeEventListener("hashchange", sync)
}
