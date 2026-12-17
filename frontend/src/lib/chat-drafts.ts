/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

// 对话页的会话隔离与待确认轮次纯逻辑。抽出来便于在没有浏览器环境的回归里直接验证。

export interface DraftImage {
  id: string
  name: string
  mimeType: string
  size: number
  dataUrl: string
  base64: string
}

export interface Draft {
  text: string
  attachments: DraftImage[]
}

export interface PendingRound {
  clientId: string
  text: string
  at: number
  images: DraftImage[]
  imagesDegraded?: boolean
}

export type PendingRounds = Record<string, PendingRound[]>

/** 进程内共享的草稿表：离开对话页再回来仍能恢复未发送的文字与图片。 */
export const sessionDrafts = new Map<string, Draft>()

/** 保存某个会话的草稿；草稿为空时删除，避免切换回来还留着旧内容。 */
export function stashDraft(drafts: Map<string, Draft>, sessionId: string, draft: Draft): void {
  if (!sessionId) return
  if (draft.text || draft.attachments.length) {
    drafts.set(sessionId, { text: draft.text, attachments: draft.attachments.slice() })
  } else {
    drafts.delete(sessionId)
  }
}

/** 读取某个会话的草稿；没有时返回空草稿（不共享数组引用）。 */
export function readDraft(drafts: Map<string, Draft>, sessionId: string): Draft {
  const saved = drafts.get(sessionId)
  return saved ? { text: saved.text, attachments: saved.attachments.slice() } : { text: '', attachments: [] }
}

export function pendingFor(state: PendingRounds, session: string): PendingRound[] {
  return state[session] ?? []
}

export function pendingLimitReached(state: PendingRounds, session: string, limit: number, clientId = ''): boolean {
  const list = pendingFor(state, session)
  if (list.some((item) => item.clientId === clientId)) return false
  return list.length >= limit
}

/** 记录待确认轮次：按 clientId 去重（同一次失败会回调多次），不同轮次各自占位。 */
export function rememberPendingRound(
  state: PendingRounds,
  session: string,
  entry: PendingRound,
  limit: number,
): PendingRounds {
  if (!session || (!entry.images.length && !entry.text.trim())) return state
  const list = pendingFor(state, session)
  const seat = list.findIndex((item) => item.clientId === entry.clientId)
  if (seat < 0 && list.length >= limit) return state
  const next = list.slice()
  if (seat >= 0) next[seat] = entry
  else next.push(entry)
  return { ...state, [session]: next }
}

export function clearPendingRound(state: PendingRounds, session: string, clientId?: string): PendingRounds {
  const list = state[session]
  if (!list) return state
  const next = clientId ? list.filter((item) => item.clientId !== clientId) : []
  const copy = { ...state }
  if (next.length) copy[session] = next
  else delete copy[session]
  return copy
}

/** 历史里出现了这些 external_message_id：对应轮次已经落库，可以从待确认区移除。 */
export function landedExternalIds(items: unknown): Set<string> {
  const landed = new Set<string>()
  if (!Array.isArray(items)) return landed
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    const value = (item as { external_message_id?: unknown }).external_message_id
    if (typeof value === 'string' && value) landed.add(value)
  }
  return landed
}

/** 清掉已落库的待确认轮次。 */
export function reconcilePending(state: PendingRounds, session: string, landed: Set<string>): PendingRounds {
  let next = state
  for (const entry of pendingFor(state, session)) {
    if (entry.clientId && landed.has(entry.clientId)) next = clearPendingRound(next, session, entry.clientId)
  }
  return next
}

export interface LocalEcho { key: string; nudge?: boolean; externalId?: string }

/**
 * 用服务端历史替换消息列表时，保留尚未落库的本地补充回显（按 messageId 核对），
 * 已经出现在历史里的回显不再重复显示。
 */
export function reconcileEchoes<T extends LocalEcho>(rows: T[], local: T[], landed: Set<string>): T[] {
  const echoes = local.filter((item) => item.nudge && item.externalId && !landed.has(item.externalId))
  return echoes.length ? rows.concat(echoes) : rows
}
