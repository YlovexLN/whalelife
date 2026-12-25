/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

// 对齐主干 v0.1.34 core/ui/plugin-hibernation.js 与 /api/plugin-hibernation 契约。

export interface HibernationPluginState {
  id: string
  eligible?: boolean
  reason?: string
  state?: 'running' | 'sleeping' | 'waking' | 'sleeping-pending' | 'inactive' | string
  rssBytes?: number
}

export interface HibernationSnapshot {
  revision: string
  enabled: boolean
  idleMinutes: number
  alwaysOn: string[]
  plugins: HibernationPluginState[]
}

export function hibernationMemoryLabel(plugin: HibernationPluginState | undefined | null): string {
  if (plugin?.state === 'sleeping') return '内存已释放'
  if (plugin?.state === 'inactive') return '内存 —'
  if (!Number.isFinite(plugin?.rssBytes) || (plugin?.rssBytes ?? 0) <= 0) return '内存暂无数据'
  return '内存 ' + ((plugin!.rssBytes!) / 1048576).toFixed(1) + ' MiB'
}

export function hibernationStateLabel(plugin: HibernationPluginState | undefined | null, fallback: string): string {
  const labels: Record<string, string> = {
    sleeping: '休眠中',
    waking: '唤醒中',
    'sleeping-pending': '正在休眠',
  }
  return (plugin?.state && labels[plugin.state]) || fallback
}

export function validIdleMinutes(value: string | number): number | null {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isInteger(n) && n >= 1 && n <= 1440 ? n : null
}

export function buildHibernationSavePayload(data: HibernationSnapshot, enabled: boolean, idleMinutes: number, selectedIds: string[]) {
  const editable = new Set(data.plugins.filter((p) => p.eligible).map((p) => p.id))
  // 未安装/不可编辑的插件保留原有常驻偏好；可编辑的按当前勾选覆盖。
  const alwaysOn = data.alwaysOn.filter((id) => !editable.has(id))
  for (const id of selectedIds) if (editable.has(id) && !alwaysOn.includes(id)) alwaysOn.push(id)
  return { revision: data.revision, enabled, idleMinutes, alwaysOn }
}