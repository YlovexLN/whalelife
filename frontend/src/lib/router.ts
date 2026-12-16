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
  | "logs"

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
      { id: "plugins", label: "插件管理", icon: "puzzle", description: "安装、启停与插件页面" },
      { id: "logs", label: "运行日志", icon: "terminal", description: "宿主与插件的运行记录" },
    ],
  },
]

const allItems = navigation.flatMap((group) => group.items)

function parseHash(hash: string): RouteId {
  const raw = hash.replace(/^#\/?/, '').split('?')[0]
  const direct = allItems.find((item) => item.id === raw)
  return direct ? direct.id : "overview"
}

export const routeId = ref<RouteId>(
  parseHash(typeof window === "undefined" ? "" : window.location.hash),
)

export const route = computed(
  () => allItems.find((item) => item.id === routeId.value) ?? allItems[0],
)

export function navigate(id: RouteId) {
  if (window.location.hash !== '#' + id) window.location.hash = '#' + id
  routeId.value = id
}

export function startRouter() {
  const sync = () => {
    routeId.value = parseHash(window.location.hash)
  }
  window.addEventListener('hashchange', sync)
  sync()
  return () => window.removeEventListener("hashchange", sync)
}
