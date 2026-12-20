/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

// AI 商店权限：沿用主干 /api/marketplace 的单次页面票据与按申请插件分别授权流程。
// 与人格导入导出相同，票据只在页面载入时读取一次并立刻移出文档。

function readMarketTab(): string {
  if (typeof document === 'undefined') return ''
  const meta = document.querySelector('meta[name="wl-market-tab"]')
  if (!meta) return ''
  const value = (meta as HTMLMetaElement).content || ''
  meta.remove()
  return /^[0-9a-f]{32}$/.test(value) ? value : ''
}

/** 当前控制台页面的单次商店操作票据；页面刷新才会更换。 */
export const marketplaceTab = readMarketTab()

export interface MarketPermissionPlugin {
  id: string
  name: string
  version: string
  install: boolean
  update: boolean
}

export interface MarketRequestStep {
  action: string
  id: string
  name: string
  version: string
}

export interface MarketPermissionRequest {
  requestId: string
  plugin: string
  pluginVersion: string
  action: string
  id: string
  version: string
  source: string
  name: string
  status: string
  message: string
  expiresAt: number
  steps: MarketRequestStep[]
}

export interface MarketPermissionView {
  revision: string
  plugins: MarketPermissionPlugin[]
  requests: MarketPermissionRequest[]
}

export const marketActionLabels: Record<string, string> = {
  install: '安装',
  update: '更新',
  enable: '启用',
  reuse: '沿用',
}

export const marketStatusLabels: Record<string, string> = {
  pending: '待确认',
  running: '执行中',
  applied: '已完成',
  declined: '已拒绝',
  expired: '已过期',
  failed: '失败',
}

/** 待处理且尚未过期的申请。 */
export function marketRequestPending(request: MarketPermissionRequest, now = Date.now()): boolean {
  return request.status === 'pending' && request.expiresAt > now
}

export function marketRequestStatus(request: MarketPermissionRequest, now = Date.now()): string {
  if (request.status === 'pending' && !marketRequestPending(request, now)) return '已过期'
  return marketStatusLabels[request.status] ?? '状态未知'
}

/** 决定后的提示必须按本次申请 ID 的实际状态给出，不能用「正在执行」覆盖失败或已完成。 */
export function marketDecisionNotice(
  request: MarketPermissionRequest | undefined | null,
  approve: boolean,
): string {
  if (!approve) return request?.message || '已拒绝本次申请，原有权限设置保持不变。'
  if (!request) return '已确认本次申请，请刷新查看结果。'
  if (request.status === 'failed')
    return request.message ? '申请失败：' + request.message : '申请失败；请在控制台核对，勿自动重试。'
  if (request.status === 'applied') return request.message ? '申请已完成：' + request.message : '申请已完成。'
  if (request.status === 'declined') return request.message || '申请已被拒绝。'
  if (request.status === 'expired') return request.message || '申请已过期。'
  return request.message || '已确认，正在执行。'
}

/** 把视图里的授权列表转成按插件 ID 的查找表，缺失时视为全部逐次确认。 */
export function marketGrants(view: MarketPermissionView | null): Map<string, MarketPermissionPlugin> {
  const map = new Map<string, MarketPermissionPlugin>()
  for (const plugin of view?.plugins ?? []) map.set(plugin.id, plugin)
  return map
}
