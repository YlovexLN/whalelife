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
  /** 申请方当前程序的指纹：版本号相同但文件已变时据此识别，旧草稿不能沿用到更换后的程序。 */
  identity?: string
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

/** 按插件维护的授权草稿：区分「用户改过的字段」与「上次同步的服务端基线」，供重读时逐字段合并。 */
export interface MarketGrantDraft {
  /** 草稿对应的申请插件版本：版本变化时旧选择不能沿用到新版本授权。 */
  version: string
  /** 草稿对应的申请方程序指纹：同版本更换文件后，旧选择也不能沿用到新程序。 */
  identity: string
  install: boolean
  update: boolean
  dirty: { install: boolean; update: boolean }
  base: { install: boolean; update: boolean }
  conflict: { install: boolean; update: boolean }
}

export type MarketGrantKey = 'install' | 'update'

function grantPair(plugin: MarketPermissionPlugin) {
  return { install: plugin.install === true, update: plugin.update === true }
}

function emptyDraft(
  server: { install: boolean; update: boolean },
  version = '',
  identity = '',
): MarketGrantDraft {
  return {
    version,
    identity,
    ...server,
    dirty: { install: false, update: false },
    base: { ...server },
    conflict: { install: false, update: false },
  }
}

/**
 * 重读授权列表时逐字段合并：
 * - 未编辑过的字段跟随服务端最新授权（撤销的授权不会因为旧草稿被重新提交）；
 * - 用户实际改过但未保存的字段保留其选择；
 * - 同一字段若在别处被改过（服务端值与用户编辑时确认的基线不同），保留输入并标记冲突；
 *   基线固定为编辑当时的服务端值，重复刷新不会把冲突抹掉，直到用户重新选择该字段。
 */
export function mergeMarketGrants(
  previous: Record<string, MarketGrantDraft>,
  view: MarketPermissionView | null,
): Record<string, MarketGrantDraft> {
  const drafts: Record<string, MarketGrantDraft> = {}
  for (const plugin of view?.plugins ?? []) {
    const server = grantPair(plugin)
    const before = previous[plugin.id]
    const identity = identityOf(plugin)
    // 申请插件版本或程序指纹发生变化（升级/替换/同版本换文件）：旧程序未保存的选择不能沿用到新程序，直接以服务端值重置。
    if (!before || before.version !== plugin.version || before.identity !== identity) {
      drafts[plugin.id] = emptyDraft(server, plugin.version, identity)
      continue
    }
    const next = emptyDraft(server, plugin.version, identity)
    for (const key of ['install', 'update'] as MarketGrantKey[]) {
      if (!before.dirty[key]) continue
      // 用户改过但未保存的字段：保留输入与编辑时的服务端基线；别处改过则持续标出冲突。
      next[key] = before[key]
      next.dirty[key] = true
      next.base[key] = before.base[key]
      // 冲突一旦观察到就保留：服务端后来回到编辑前的值也不能自动替用户确认（刷新不等于重新授权），
      // 只有用户重新选择该字段、保存成功或版本/程序变化才解除。
      next.conflict[key] = before.conflict[key] || server[key] !== before.base[key]
    }
    drafts[plugin.id] = next
  }
  return drafts
}

/** 保存成功后只回填这一行，并把其脏标记与冲突清空；其他行的未保存选择保持不变。 */
export function applyMarketGrant(
  previous: Record<string, MarketGrantDraft>,
  view: MarketPermissionView | null,
  pluginId: string,
): Record<string, MarketGrantDraft> {
  const plugin = view?.plugins.find((item) => item.id === pluginId)
  if (!plugin) return previous
  return { ...previous, [pluginId]: emptyDraft(grantPair(plugin), plugin.version, identityOf(plugin)) }
}

/** 申请方程序指纹；旧后端没有该字段时返回空串（不参与同版本更换的判定）。 */
function identityOf(plugin: { identity?: string }): string {
  return typeof plugin.identity === 'string' ? plugin.identity : ''
}

/**
 * 保存成功但回执已被更晚发起的视图超过（过期）时，只确认「这次提交的字段已经写入」，
 * 不把旧回执里的服务端值写回页面：已清除的脏标记按字段处理，但仍以最新视图的授权为准，
 * 不撤销用户之后的新编辑，也不清除仍有依据的冲突。
 */
export function acknowledgeMarketGrant(
  previous: Record<string, MarketGrantDraft>,
  latest: MarketPermissionView | null,
  saved: MarketPermissionView | null,
  pluginId: string,
  submitted: { install: boolean; update: boolean },
): Record<string, MarketGrantDraft> {
  const draft = previous[pluginId]
  const savedPlugin = saved?.plugins?.find((item) => item.id === pluginId)
  if (!draft || !savedPlugin) return previous
  if (draft.version && savedPlugin.version && draft.version !== savedPlugin.version) return previous
  if (draft.identity && identityOf(savedPlugin) && draft.identity !== identityOf(savedPlugin)) return previous
  const latestPlugin = latest?.plugins?.find((item) => item.id === pluginId)
  if (!latestPlugin) return previous
  const savedPair = grantPair(savedPlugin)
  const latestPair = grantPair(latestPlugin)
  const next: MarketGrantDraft = {
    ...draft,
    dirty: { ...draft.dirty },
    base: { ...draft.base },
    conflict: { ...draft.conflict },
  }
  for (const key of ['install', 'update'] as MarketGrantKey[]) {
    if (!draft.dirty[key]) continue
    // 只有仍是这次提交的那个值才是已保存字段；等待期间用户又改成别的值则继续保留为未保存输入。
    if (draft[key] !== submitted[key] || savedPair[key] !== submitted[key]) continue
    next[key] = latestPair[key]
    next.dirty[key] = false
    next.conflict[key] = false
    next.base[key] = latestPair[key]
  }
  return { ...previous, [pluginId]: next }
}

/**
 * 用户重新选择某个字段：记录为已编辑，并按当前服务端授权作为新的核对基线、解除该字段的冲突标记。
 * 未提供 server 时（如纯逻辑调用）只保留原基线。
 */
export function markMarketGrant(
  draft: MarketGrantDraft,
  key: MarketGrantKey,
  value: string,
  server?: { install: boolean; update: boolean },
): MarketGrantDraft {
  return {
    ...draft,
    [key]: value === 'allow',
    dirty: { ...draft.dirty, [key]: true },
    base: server ? { ...draft.base, [key]: server[key] } : draft.base,
    conflict: { ...draft.conflict, [key]: false },
  }
}

/** 视图中某个插件当前的授权；缺失时按全部逐次确认。重新选择字段时用它确定冲突基线。 */
export function marketServerGrant(
  view: MarketPermissionView | null,
  pluginId: string,
): { install: boolean; update: boolean } {
  const plugin = view?.plugins.find((item) => item.id === pluginId)
  return plugin ? grantPair(plugin) : { install: false, update: false }
}

/**
 * 商店权限视图请求的发起顺序与已应用序号：刷新、保存、决定都可能乱序到达，
 * 更早发起、更晚返回的旧视图不得覆盖已经应用的新授权状态。
 */
export interface MarketResponseOrder {
  started: number
  applied: number
  /** 写入（保存/决定）成功次数：读取若跨过一次成功写入，结果可能早于写入，不能直接采用。 */
  writeEpoch?: number
}

/** 一次保存/决定已写入：之后到达的旧读取必须以新的读取核对，不能拿旧值覆盖已写入的授权。 */
export function noteMarketWrite(order: MarketResponseOrder): void {
  order.writeEpoch = (order.writeEpoch ?? 0) + 1
}

/** 读取开始时记录写入轮次，响应回来时与当前比对。 */
export function marketWriteEpoch(order: MarketResponseOrder): number {
  return order.writeEpoch ?? 0
}

/** 发起一次会带回授权视图的请求（读取、保存、决定），领取递增序号。 */
export function startMarketResponse(order: MarketResponseOrder): number {
  order.started += 1
  return order.started
}

/** 是否接受这份响应视图：已有更晚发起的请求结果先被应用时返回 false（过期）。 */
export function acceptMarketResponse(seq: number, order: MarketResponseOrder): boolean {
  if (seq < order.applied) return false
  if (seq > order.applied) order.applied = seq
  return true
}

/** 存在冲突的字段名（中文），用于提示与禁用保存。 */
export function marketConflictLabels(draft: MarketGrantDraft | undefined): string[] {
  if (!draft) return []
  const labels: string[] = []
  if (draft.conflict.install) labels.push('自主安装')
  if (draft.conflict.update) labels.push('自主更新')
  return labels
}

/** 把视图里的授权列表转成按插件 ID 的查找表，缺失时视为全部逐次确认。 */
export function marketGrants(view: MarketPermissionView | null): Map<string, MarketPermissionPlugin> {
  const map = new Map<string, MarketPermissionPlugin>()
  for (const plugin of view?.plugins ?? []) map.set(plugin.id, plugin)
  return map
}
