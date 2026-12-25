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

// 旧控制台（core/ui/app.js）与新控制台共用的待确认附件存储约定：同一个 key 与格式。
// 图片只存 dataUrl（含 mimeType/name/size/id 等附加字段），不再重复存 base64。
export const PENDING_SHARED_KEY = 'pending-attachments'
// 上一版新控制台专用的 key，仅用于升级时迁移到共用 key。
export const PENDING_LEGACY_NEW_KEY = 'whalelife.pending-attachments'
const PENDING_CLIENT_ID = /^web_[A-Za-z0-9_-]{4,40}$/

export interface StoredPendingImage {
  id?: string
  name?: string
  mimeType: string
  size?: number
  dataUrl: string
}

/** 反序列化旧控制台与新控制台共用的 pending-attachments；同时兼容单条与数组两种旧记录。 */
export function parsePendingRounds(raw: string | null | undefined): PendingRounds {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: PendingRounds = {}
    for (const [sid, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!sid) continue
      const list = Array.isArray(value) ? value : [value]
      const rounds: PendingRound[] = []
      for (let index = 0; index < list.length; index += 1) {
        const item = list[index]
        if (!item || typeof item !== 'object') continue
        const row = item as Record<string, any>
        if (typeof row.text !== 'string' || !Array.isArray(row.images)) continue
        const images: DraftImage[] = []
        row.images.forEach((img: any, imgIndex: number) => {
          if (!img || typeof img !== 'object') return
          if (typeof img.dataUrl !== 'string' || typeof img.mimeType !== 'string') return
          const comma = img.dataUrl.indexOf(',')
          if (comma < 0) return
          images.push({
            id: typeof img.id === 'string' && img.id ? img.id : `pending_${index}_${imgIndex}`,
            name: typeof img.name === 'string' ? img.name : '图片',
            mimeType: img.mimeType,
            size: typeof img.size === 'number' ? img.size : 0,
            dataUrl: img.dataUrl,
            base64: img.dataUrl.slice(comma + 1),
          })
        })
        if (!images.length && row.imagesDegraded !== true) continue
        rounds.push({
          clientId: typeof row.clientId === 'string' && PENDING_CLIENT_ID.test(row.clientId) ? row.clientId : '',
          text: row.text,
          at: typeof row.at === 'number' && Number.isFinite(row.at) ? row.at : Date.now(),
          images,
          ...(row.imagesDegraded === true ? { imagesDegraded: true } : {}),
        })
      }
      if (rounds.length) result[sid] = rounds
    }
    return result
  } catch {
    return {}
  }
}

/** 按旧控制台也能读懂的结构序列化：图片只留 dataUrl，不重复存 base64。 */
export function serializePendingRounds(state: PendingRounds, degraded: ReadonlySet<PendingRound> = new Set()): string {
  const stored: Record<string, unknown[]> = {}
  for (const [sid, list] of Object.entries(state)) {
    if (!list.length) continue
    stored[sid] = list.map((entry) => {
      const dropImages = degraded.has(entry) || (entry.imagesDegraded === true && !entry.images.length)
      if (dropImages) {
        return {
          clientId: entry.clientId || null,
          text: entry.text,
          at: entry.at,
          images: [],
          imagesDegraded: true,
        }
      }
      return {
        clientId: entry.clientId || null,
        text: entry.text,
        at: entry.at,
        images: entry.images.map((img) => ({
          id: img.id,
          name: img.name,
          mimeType: img.mimeType,
          size: img.size,
          dataUrl: img.dataUrl,
        })),
      }
    })
  }
  return JSON.stringify(stored)
}

/** 进程内共享的待确认附件表：切到其他菜单再回对话页时，尚未写入或已降级的原图仍保留在内存里。 */
export const sessionPendingMemory: {
  loaded: boolean
  state: PendingRounds
  saveFailed: boolean
} = {
  loaded: false,
  state: {},
  saveFailed: false,
}

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

function entryMatchesPersisted(entry: PendingRound, storedList: PendingRound[]): boolean {
  if (!storedList.length) return false
  if (entry.clientId) return storedList.some((item) => item.clientId === entry.clientId && item.images.length > 0)
  return storedList.some(
    (item) =>
      !item.clientId &&
      item.images.length > 0 &&
      item.text === entry.text &&
      item.at === entry.at &&
      item.images.length === entry.images.length &&
      item.images.every((img, index) => img.dataUrl === entry.images[index]?.dataUrl),
  )
}

/**
 * 把待确认附件写入共用的 sessionStorage('pending-attachments')：
 * - 保护已落盘的旧图记录，不被新一轮的超限/配额不足降级覆盖；
 * - 空间不足以放下新图、但够文字时，只对未落盘的新轮次降级（存配文 + imagesDegraded），内存仍保原图；
 * - 全部尝试仍失败时不动已有存储与上一版专用 key，返回 ok: false 交由界面提示或回滚。
 */
export function persistPendingRounds(
  entries: PendingRounds,
  storage: StorageLike,
  limit: number,
  options: { newest?: PendingRound; hadLegacyKey?: boolean } = {},
): { ok: boolean; legacyRemoved: boolean } {
  const hasEntries = Object.values(entries).some((list) => list.length > 0)
  if (!hasEntries) {
    try {
      storage.removeItem(PENDING_SHARED_KEY)
      let legacyRemoved = false
      if (options.hadLegacyKey) {
        storage.removeItem(PENDING_LEGACY_NEW_KEY)
        legacyRemoved = true
      }
      return { ok: true, legacyRemoved }
    } catch {
      return { ok: false, legacyRemoved: false }
    }
  }

  let existingShared: PendingRounds = {}
  let existingLegacy: PendingRounds = {}
  try {
    existingShared = parsePendingRounds(storage.getItem(PENDING_SHARED_KEY))
  } catch {
    existingShared = {}
  }
  try {
    existingLegacy = parsePendingRounds(storage.getItem(PENDING_LEGACY_NEW_KEY))
  } catch {
    existingLegacy = {}
  }
  const protectedPool = mergePendingRounds(existingShared, existingLegacy)

  const imageRounds: PendingRound[] = []
  const protectedRounds = new Set<PendingRound>()
  for (const [sid, list] of Object.entries(entries)) {
    const storedList = protectedPool[sid] ?? []
    for (const entry of list) {
      if (!entry.images.length) continue
      imageRounds.push(entry)
      if (entryMatchesPersisted(entry, storedList)) protectedRounds.add(entry)
    }
  }
  // 新轮次优先降级，保住较早存好的记录（与 core/ui/app.js savePendingAttachments 一致）。
  const candidates = imageRounds
    .slice()
    .reverse()
    .filter((entry) => !protectedRounds.has(entry))
    .sort((a, b) => b.at - a.at || Number(b === options.newest) - Number(a === options.newest))

  const degraded = new Set<PendingRound>()
  const encoder = new TextEncoder()
  let serialized = serializePendingRounds(entries, degraded)
  while (encoder.encode(serialized).length > limit && candidates[degraded.size]) {
    degraded.add(candidates[degraded.size])
    serialized = serializePendingRounds(entries, degraded)
  }

  let tried = 0
  while (encoder.encode(serialized).length <= limit) {
    try {
      storage.setItem(PENDING_SHARED_KEY, serialized)
      // 内存副本仍保留原图，仅在降级轮次上标出 imagesDegraded 提醒刷新后无法恢复原图。
      for (const entry of imageRounds) {
        if (degraded.has(entry)) entry.imagesDegraded = true
        else delete entry.imagesDegraded
      }
      let legacyRemoved = false
      if (options.hadLegacyKey) {
        try {
          storage.removeItem(PENDING_LEGACY_NEW_KEY)
          legacyRemoved = true
        } catch {
          // 清理失败不影响已写入的共用 key。
        }
      }
      return { ok: true, legacyRemoved }
    } catch {
      const next = candidates[degraded.size]
      if (!next || tried > candidates.length) break
      degraded.add(next)
      tried += 1
      serialized = serializePendingRounds(entries, degraded)
    }
  }
  return { ok: false, legacyRemoved: false }
}

/** 合并两份待确认记录：同会话同 clientId 只留先者；无 ID 的旧记录按内容去重。 */
export function mergePendingRounds(base: PendingRounds, extra: PendingRounds): PendingRounds {
  let result = base
  for (const [sid, list] of Object.entries(extra)) {
    const current = result[sid] ?? []
    let next = current
    for (const entry of list) {
      const duplicate = entry.clientId
        ? next.some((item) => item.clientId === entry.clientId)
        : next.some((item) => !item.clientId && item.text === entry.text && item.at === entry.at
            && item.images.length === entry.images.length
            && item.images.every((img, index) => img.dataUrl === entry.images[index]?.dataUrl))
      if (!duplicate) next = next.concat(entry)
    }
    if (next !== current) result = { ...result, [sid]: next }
  }
  return result
}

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

/** 是否还有任何会话留着未发送的配文或图片（换版前据此决定是否提示会丢失）。 */
export function hasUnsentDrafts(drafts: Map<string, Draft> = sessionDrafts): boolean {
  for (const draft of drafts.values()) {
    if (String(draft?.text ?? '').trim() || (draft?.attachments?.length ?? 0) > 0) return true
  }
  return false
}

/**
 * 进程内共享的补充消息内存副本：sessionStorage 空间不足写失败时，组件卸载也不能丢掉原文，
 * 切页回来后仍可在「未送达的补充」里查看原文或点「放回输入框」。
 */
export const sessionNudgesMemory: { list: PendingNudge[]; loaded: boolean } = { list: [], loaded: false }

/**
 * 判断待确认补充消息是否只在当前页面可找回（未写入 sessionStorage 或存储条目缺少对应 messageId/text）：
 * - 已完整写入 sessionStorage 的补充换版后能自动恢复，不需要提示；
 * - 内存里还有、sessionStorage 里没有（写失败/配额不足）的补充，换版会丢，需要先提示并允许取消。
 */
export function pendingNudgesAtRisk(list: PendingNudge[], storedRaw: string | null | undefined): boolean {
  const active = list.filter((item) => item && item.text.trim())
  if (!active.length) return false
  const persisted = parsePendingNudges(storedRaw)
  for (const item of active) {
    const found = persisted.some((entry) => entry.messageId === item.messageId && entry.text === item.text)
    if (!found) return true
  }
  return false
}

/**
 * 待确认附件是否只在当前页面可恢复：轮次里还有图只在内存（已降级）或写入会话存储失败，
 * 换版（整页跳转）后无法恢复，需要先提示。完整写入 sessionStorage 的记录换版后仍能恢复，无需提示；
 * 内存里已无图（上一版已降级）只剩配文时，配文已落盘即不再提示。
 */
export function pendingRoundsAtRisk(state: PendingRounds, storedRaw: string | null | undefined): boolean {
  const stored = parsePendingRounds(storedRaw)
  for (const [sid, list] of Object.entries(state)) {
    if (!list.length) continue
    const persisted = stored[sid] ?? []
    for (const entry of list) {
      const match = entry.clientId
        ? persisted.find((item) => item.clientId === entry.clientId)
        : persisted.find(
            (item) =>
              !item.clientId &&
              item.text === entry.text &&
              item.at === entry.at &&
              item.images.length === entry.images.length &&
              item.images.every((img, index) => img.dataUrl === entry.images[index]?.dataUrl),
          )
      if (!entry.images.length) {
        if (entry.text && (!match || match.text !== entry.text)) return true
        continue
      }
      if (entry.imagesDegraded === true) return true
      if (!match) return true
      if (match.text !== entry.text) return true
      if (match.images.length !== entry.images.length) return true
      if (entry.images.some((img, index) => match.images[index]?.dataUrl !== img.dataUrl)) return true
    }
  }
  return false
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

/**
 * 失败/断线的普通发送是否生成待确认轮次：只有确实带图发送的轮次才记录，
 * 纯文字失败不进入待确认附件、也不占名额（对齐旧版 core/ui/app.js rememberPendingAttachments）。
 */
export function pendingRoundForSend(
  pending: { clientMessageId: string; text: string; images: DraftImage[] } | null | undefined,
  now = Date.now(),
): PendingRound | null {
  if (!pending || !pending.images.length) return null
  return {
    clientId: pending.clientMessageId,
    text: pending.text,
    at: now,
    images: pending.images.slice(),
  }
}

/**
 * 恢复待确认配文到输入框：与旧版一致，只有输入框整段等于原配文才不重复追加；
 * 已含相同子串但整段不同（例如「暂不允许发布」与「允许发布」）时另起一行追加，避免丢原意。
 */
export function composeRestoredCaption(current: string, caption: string): string {
  if (!caption) return current
  if (!current.trim()) return caption
  if (current === caption) return current
  return current + '\n' + caption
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

/**
 * 历史里可确认「当前会话网页用户消息已落库」的 external_message_id 集合（用于清除待确认图文轮次）。
 * 对齐主干 core/ui/app.js 的 reconcilePendingAttachments：
 * - 必须是 type === 'message' 且 role === 'user' 的完整消息行（缺 type/role 不确认）；
 * - 明确标注的 session 必须与当前会话一致，明确标注的 channel / origin.channel 必须是 'web'；
 * - 缺少 session 或渠道标记的旧历史仍可确认。
 */
export function landedExternalIds(items: unknown, session?: string): Set<string> {
  const landed = new Set<string>()
  if (!Array.isArray(items)) return landed
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    const row = item as {
      type?: unknown
      role?: unknown
      session?: unknown
      channel?: unknown
      origin?: { channel?: unknown } | null
      external_message_id?: unknown
    }
    if (row.type !== 'message' || row.role !== 'user') continue
    if (typeof row.external_message_id !== 'string' || !row.external_message_id) continue
    if (session !== undefined && row.session != null && row.session !== session) continue
    const originChannel = row.origin && typeof row.origin === 'object' ? row.origin.channel : undefined
    const channel = row.channel
    if (channel != null && channel !== 'web') continue
    if (originChannel != null && originChannel !== 'web') continue
    landed.add(row.external_message_id)
  }
  return landed
}

/**
 * 历史中可确认「网页补充消息」已落库的 ID 集合：
 * 只认 type === 'message'、role === 'user' 且有效渠道明确为 'web' 的行（对齐 core/ui/app.js isNudgeRow）。
 * 若 origin.channel 与 channel 冲突、或来源是 QQ/助手行，绝不能用来核销网页补充。
 */
export function landedWebNudgeIds(items: unknown, session?: string): Set<string> {
  const landed = new Set<string>()
  if (!Array.isArray(items)) return landed
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    const row = item as {
      type?: unknown
      role?: unknown
      session?: unknown
      channel?: unknown
      origin?: { channel?: unknown } | null
      external_message_id?: unknown
    }
    if (row.type !== 'message' || row.role !== 'user') continue
    if (session !== undefined && row.session != null && row.session !== session) continue
    const originChannel = row.origin && typeof row.origin === 'object' ? row.origin.channel : undefined
    const channel = row.channel
    if (originChannel != null && channel != null && originChannel !== channel) continue
    const resolvedChannel = originChannel ?? channel
    if (resolvedChannel !== 'web') continue
    if (typeof row.external_message_id === 'string' && NUDGE_ID_PATTERN.test(row.external_message_id)) {
      landed.add(row.external_message_id)
    }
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

// ---- 补充消息（nudge）按会话持久化与历史对账（对齐 core/ui/app.js eb4095d） ----
export const NUDGE_STORAGE_KEY = 'whalelife.pendingNudges'
export const NUDGE_ID_PATTERN = /^(?:nudge|web)_[A-Za-z0-9_-]{6,48}$/

export type NudgeStatus = 'sending' | 'failed' | 'unknown'

export interface PendingNudge {
  session: string
  messageId: string
  text: string
  status: NudgeStatus
}

/** 从 sessionStorage 反序列化待确认/失败补充；重载后原 sending 条目转为 unknown（待核对历史）。 */
export function parsePendingNudges(raw: string | null | undefined): PendingNudge[] {
  if (!raw) return []
  try {
    const items = JSON.parse(raw)
    if (!Array.isArray(items)) return []
    const seen = new Set<string>()
    const result: PendingNudge[] = []
    for (const item of items) {
      if (!item || typeof item !== 'object') continue
      const row = item as Record<string, unknown>
      if (typeof row.session !== 'string' || !row.session) continue
      if (typeof row.text !== 'string' || !row.text.trim()) continue
      if (typeof row.messageId !== 'string' || !NUDGE_ID_PATTERN.test(row.messageId)) continue
      if (seen.has(row.messageId)) continue
      seen.add(row.messageId)
      result.push({
        session: row.session,
        messageId: row.messageId,
        text: row.text,
        status: row.status === 'failed' ? 'failed' : 'unknown',
      })
    }
    return result
  } catch {
    return []
  }
}

/** 把一条新发出的补充加入跟踪表（按 messageId 去重）。 */
export function recordPendingNudge(list: PendingNudge[], entry: PendingNudge): PendingNudge[] {
  if (!entry.session || !entry.text.trim() || !NUDGE_ID_PATTERN.test(entry.messageId)) return list
  const next = list.filter((item) => item.messageId !== entry.messageId)
  return next.concat(entry)
}

/** 断线时把尚未收到回执的 sending 补充转为 unknown，重连对账后仍未落库的会提示用户选择重发或丢弃。 */
export function markSendingNudgesUnknown(list: PendingNudge[]): PendingNudge[] {
  let changed = false
  const next = list.map((item) => {
    if (item.status !== 'sending') return item
    changed = true
    return { ...item, status: 'unknown' as const }
  })
  return changed ? next : list
}

/** 历史中已出现同 messageId 的行时，从该会话的待确认补充中移除（其他会话不动）。 */
export function reconcilePendingNudges(list: PendingNudge[], session: string, landed: Set<string>): PendingNudge[] {
  if (!list.length || !session || !landed.size) return list
  const next = list.filter((item) => item.session !== session || !landed.has(item.messageId))
  return next.length === list.length ? list : next
}

/** 当前会话需要展示给用户的未送达/待确认补充（不含正在等待回执的 sending）。 */
export function visiblePendingNudges(list: PendingNudge[], session: string): PendingNudge[] {
  if (!session) return []
  return list.filter((item) => item.session === session && item.status !== 'sending')
}
