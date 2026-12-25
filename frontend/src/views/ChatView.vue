/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
<script setup vapor lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import PageHeader from '@/components/layout/PageHeader.vue'
import Badge from '@/components/ui/Badge.vue'
import Button from '@/components/ui/Button.vue'
import Icon from '@/components/ui/Icon.vue'
import Input from '@/components/ui/Input.vue'
import Select from '@/components/ui/Select.vue'
import Textarea from '@/components/ui/Textarea.vue'
import { api, post } from '@/lib/api'
import {
  sessionNudgesMemory,
  clearPendingRound as clearPendingEntry,
  composeRestoredCaption,
  landedExternalIds,
  landedWebNudgeIds,
  markSendingNudgesUnknown,
  mergePendingRounds,
  NUDGE_STORAGE_KEY,
  parsePendingNudges,
  parsePendingRounds,
  pendingLimitReached,
  pendingRoundForSend,
  persistPendingRounds,
  PENDING_LEGACY_NEW_KEY,
  PENDING_SHARED_KEY,
  readDraft,
  reconcileEchoes,
  reconcilePending,
  reconcilePendingNudges,
  recordPendingNudge,
  rememberPendingRound as rememberPendingEntry,
  sessionDrafts,
  sessionPendingMemory,
  stashDraft as stashDraftEntry,
  visiblePendingNudges,
  type Draft,
  type PendingNudge,
  type PendingRound,
  type PendingRounds,
} from '@/lib/chat-drafts'
import {
  describeContextMeter,
  type ContextStatus,
} from '@/lib/context-format'
import { navigate } from '@/lib/router'

const props = withDefaults(defineProps<{ status?: any }>(), { status: null })

// 协议字段以 core/web.ts（/api/session、/api/session/list、/api/session/current、/ws/chat）
// 与 core/channel-history.ts 的 conversationRows 为准，不臆造源码中不存在的字段。
const PAGE_SIZE = 40
const DISCONNECT_NOTICE = '连接已断开，本次回复可能尚未完成。重新连接后会自动重新载入会话历史。'
const STOP_NOTICE = '当前对话协议不支持中途停止已开始的回复，请等待本轮完成。'
const READY_NOTICE = '连接尚未就绪，请稍候再发送。'
// 与服务端 core/web.ts 的 saveUploads 一致：最多 4 张、单张 4MiB、合计 16MiB，仅 PNG/JPEG/WebP。
const MAX_IMAGES = 4
const MAX_IMAGE_BYTES = 4 * 1024 * 1024
const MAX_TOTAL_BYTES = 16 * 1024 * 1024
const ALLOWED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"]
// 待确认附件：与旧控制台共用 sessionStorage('pending-attachments')，单会话最多 5 轮、存储上限 4MiB。
const PENDING_LIMIT = 4 * 1024 * 1024
const PENDING_PER_SESSION = 5

interface SessionItem { id: string; name: string; updatedAt: string }
interface HistoryRow { type?: string; role?: string; text?: string; ts?: string; id?: string; external_message_id?: string }
interface HistoryPage {
  items?: HistoryRow[]
  total?: number
  start?: number
  end?: number
  hasMore?: boolean
}
interface Attachment { id: string; name: string; mimeType: string; size: number; dataUrl: string; base64: string }
interface ChatMessage { key: string; role: "user" | "assistant"; text: string; ts: string; reasoning?: string; images?: string[]; nudge?: boolean; externalId?: string }
interface ReasoningRound { number: number; text: string; visible: boolean }
interface StreamState { sessionId: string; turn: string; text: string; rounds: ReasoningRound[]; clientMessageId: string }
interface PendingSend { clientMessageId: string; text: string; sessionId: string; images: Attachment[] }
interface MessagePart { kind: "text" | "img" | "voice"; value: string }

const sessions = ref<SessionItem[]>([])
const sessionId = ref("")
const messages = ref<ChatMessage[]>([])
const paging = ref({ start: 0, end: 0, total: 0, hasMore: false })
const loadingHistory = ref(false)
const loadingOlder = ref(false)
const switching = ref(false)
const pendingSend = ref<PendingSend | null>(null)
const stream = ref<StreamState | null>(null)
const composer = ref("")
const loadError = ref("")
const actionError = ref("")
const olderError = ref("")
const turnError = ref("")
const hint = ref("")
const connection = ref<"connecting" | "open" | "closed">("connecting")
const nearBottom = ref(true)
// 输入区附件与拖拽状态。
const attachments = ref<Attachment[]>([])
// 图片放大预览：待发缩略图、待确认附件与消息图片共用同一灯箱，Escape 或点背景关闭。
const imagePreviewSrc = ref("")
function openImagePreview(src: string) {
  if (src) imagePreviewSrc.value = src
}
function closeImagePreview() {
  imagePreviewSrc.value = ""
}
function onImagePreviewKeydown(event: KeyboardEvent) {
  if (event.key !== "Escape" || !imagePreviewSrc.value) return
  event.preventDefault()
  closeImagePreview()
}
function onChatImageClick(event: MouseEvent) {
  const target = event.target as HTMLElement | null
  if (!target || typeof target.closest !== "function") return
  const img = target.closest("img") as HTMLImageElement | null
  if (!img) return
  if (!img.hasAttribute("data-zoomable-image") && !img.closest("[data-zoomable-images]")) return
  if (img.src) openImagePreview(img.src)
}
const attachError = ref("")
const dragActive = ref(false)
// 读图是异步的：按会话计数，读图未完成时不允许提交，避免只发出文字。
const decodingBySession = ref<Record<string, number>>({})
// 页面打开时的人格：发送时带上，若期间其他窗口切换了人格，主干会拒绝并提示刷新。
// 优先沿用外壳已读取的状态里的人格（用户看到的预期人格），读不到时明确阻断发送。
const activePersona = ref(typeof props.status?.persona === "string" ? props.status.persona : "")
const personaLoading = ref(false)
const personaError = ref("")
const personaReady = computed(() => activePersona.value !== "")
// 图片/音频加载失败记录：失败后在原位显示占位与路径文本。
const failedMedia = ref<Set<string>>(new Set())
// 顶部紧凑上下文状态条（GET /api/session/context?id=...）。
const contextStatus = ref<ContextStatus | null>(null)
const contextLoading = ref(false)
const contextError = ref("")
const contextLoadedAt = ref(0)
// 规范 6.1：对话页要占满剩余视口高度且不出现双滚动条。先给一个近似值，挂载后按实际页头/顶栏高度测量。
const panelHeight = ref("calc(100dvh - 11rem)")

// 非响应式的连接与 DOM 句柄，放在 setup 作用域内，每个实例各自独立。
let socket: WebSocket | null = null
let disposed = false
let reconnectAttempt = 0
let reconnectTimer: ReturnType<typeof setTimeout> | undefined
let historySeq = 0
let contextSeq = 0
let rafId = 0
let needsResync = false
let scrollArmed = false
let rootEl: HTMLElement | null = null
let panelEl: HTMLElement | null = null
let scrollEl: HTMLElement | null = null
let fileInputEl: HTMLInputElement | null = null
let resizeObserver: ResizeObserver | undefined
// 顶部会话改名（对齐旧控制台 core/ui/app.js renameSession）。
const renameOpen = ref(false)
const renameDraft = ref("")
const renaming = ref(false)
const renameError = ref("")

// 本轮补充（append）持久化跟踪：按 messageId 绑定发起会话，断线/刷新后可与历史对账或手动恢复。
// 内存副本放在模块级共享：写入 sessionStorage 因空间不足失败时，切换页面组件卸载也不会丢补充原文。
if (!sessionNudgesMemory.loaded) {
  sessionNudgesMemory.list = readNudgesStorage()
  sessionNudgesMemory.loaded = true
}
const pendingNudges = ref<PendingNudge[]>(sessionNudgesMemory.list)
const nudgeSaveFailed = ref(false)
const currentUnsentAppends = computed(() => visiblePendingNudges(pendingNudges.value, sessionId.value))

function readNudgesStorage(): PendingNudge[] {
  try {
    return parsePendingNudges(window.sessionStorage.getItem(NUDGE_STORAGE_KEY))
  } catch {
    return []
  }
}

function saveNudgesStorage(list: PendingNudge[] = pendingNudges.value) {
  sessionNudgesMemory.list = list
  try {
    if (list.length) window.sessionStorage.setItem(NUDGE_STORAGE_KEY, JSON.stringify(list))
    else window.sessionStorage.removeItem(NUDGE_STORAGE_KEY)
    nudgeSaveFailed.value = false
  } catch {
    nudgeSaveFailed.value = true
  }
}

function updatePendingNudges(next: PendingNudge[]) {
  if (next === pendingNudges.value) return
  pendingNudges.value = next
  saveNudgesStorage(next)
}

// ---- 按会话隔离的输入草稿 ----
// 每个会话各自保存未发送的文字与图片草稿；切换会话不会把 A 的草稿带进 B 发出去。
// 跨页面保留：草稿表放在模块级，切到别的视图再回来也能恢复。
const drafts = sessionDrafts
let draftSessionId = ""

function stashDraft() {
  if (!draftSessionId) return
  stashDraftEntry(drafts, draftSessionId, { text: composer.value, attachments: attachments.value })
}

function loadDraft(id: string) {
  const saved = readDraft(drafts, id)
  composer.value = saved.text
  attachments.value = saved.attachments
  draftSessionId = id
}

watch(sessionId, (next) => {
  if (!next || next === draftSessionId) return
  stashDraft()
  loadDraft(next)
})

// 输入或图片一变就写进草稿表：换版跳转前（离开本页前）也能据此判断有没有未发送的图文。
watch([composer, attachments], () => {
  stashDraft()
})

// ---- 待确认附件（断线/未确认轮次） ----
// 与旧控制台共用 sessionStorage('pending-attachments') 的旧格式：
// { [session]: [{ clientId, text, at, images: [{ dataUrl, mimeType, ... }], imagesDegraded? }] }
// 进程内共享内存表：切到其他菜单再回对话页，尚未写入或已降级的原图仍保留在内存里。
function readSharedPendingRounds(): PendingRounds {
  try {
    return parsePendingRounds(window.sessionStorage.getItem(PENDING_SHARED_KEY))
  } catch {
    return {}
  }
}

// 上一版新控制台专用 key 是否存在：完整写成功后才删除；写失败就原样保留。
let legacyNewPendingKeyPresent = false
function detectLegacyNewPendingKey(): boolean {
  try {
    return window.sessionStorage.getItem(PENDING_LEGACY_NEW_KEY) !== null
  } catch {
    return false
  }
}

function readLegacyNewPendingRounds(): PendingRounds {
  try {
    const raw = window.sessionStorage.getItem(PENDING_LEGACY_NEW_KEY)
    if (!raw) return {}
    legacyNewPendingKeyPresent = true
    return parsePendingRounds(raw)
  } catch {
    return {}
  }
}

const firstPendingMount = !sessionPendingMemory.loaded
const legacyNewPendingRounds = firstPendingMount ? readLegacyNewPendingRounds() : {}
if (firstPendingMount) {
  const sharedPendingRounds = readSharedPendingRounds()
  sessionPendingMemory.state = mergePendingRounds(sharedPendingRounds, legacyNewPendingRounds)
  sessionPendingMemory.loaded = true
} else {
  legacyNewPendingKeyPresent = detectLegacyNewPendingKey()
}
const pendingRounds = ref<PendingRounds>(sessionPendingMemory.state)
const pendingSaveFailed = ref(sessionPendingMemory.saveFailed)
const pendingDiscardError = ref("")
const currentPendingRounds = computed<PendingRound[]>(() => pendingRounds.value[sessionId.value] || [])

function setPendingRounds(next: PendingRounds) {
  pendingRounds.value = next
  sessionPendingMemory.state = next
}

function setPendingSaveFailed(failed: boolean) {
  pendingSaveFailed.value = failed
  sessionPendingMemory.saveFailed = failed
}

// 写入共用 key：保护已存好的旧图记录；空间只够文字时仅降级未落盘的新轮次（存配文 + imagesDegraded），
// 内存仍保原图供当前标签页跨菜单恢复；全部写入都失败时保留原存储并提示。
function savePendingRounds(newest?: PendingRound): boolean {
  const outcome = persistPendingRounds(pendingRounds.value, window.sessionStorage, PENDING_LIMIT, {
    newest,
    hadLegacyKey: legacyNewPendingKeyPresent,
  })
  setPendingSaveFailed(!outcome.ok)
  if (outcome.legacyRemoved) legacyNewPendingKeyPresent = false
  if (outcome.ok) pendingDiscardError.value = ""
  return outcome.ok
}

// 启动时把上一版专用 key 的记录并入共用 key；只有完整写入成功才删旧 key，避免丢图。
if (firstPendingMount && legacyNewPendingKeyPresent && Object.values(legacyNewPendingRounds).some((list) => list.length)) {
  savePendingRounds()
}

function rememberPendingRound(pending: PendingSend | null) {
  // 只有确实带图发送的轮次才进入待确认附件；纯文字失败直接回填输入框或保留气泡即可，不占附件名额。
  const entry = pendingRoundForSend(pending)
  if (!pending || !entry) return
  if (pendingLimitReached(pendingRounds.value, pending.sessionId, PENDING_PER_SESSION, pending.clientMessageId)) {
    turnError.value = "已有 " + PENDING_PER_SESSION + " 轮附件待确认，请先恢复或丢弃其中一轮再发送图片"
    return
  }
  const next = rememberPendingEntry(pendingRounds.value, pending.sessionId, entry, PENDING_PER_SESSION)
  if (next === pendingRounds.value) return
  setPendingRounds(next)
  savePendingRounds(entry)
}

function clearPendingRound(session: string, clientId?: string) {
  const next = clearPendingEntry(pendingRounds.value, session, clientId)
  if (next === pendingRounds.value) return
  setPendingRounds(next)
  savePendingRounds()
}

function restorePendingRound(entry: PendingRound) {
  const room = Math.max(0, MAX_IMAGES - attachments.value.length)
  const back = entry.images.slice(0, room)
  const left = entry.images.slice(room)
  if (back.length) attachments.value = attachments.value.concat(back)
  if (left.length) {
    const list = (pendingRounds.value[sessionId.value] || []).map((item) =>
      item === entry ? { ...item, images: left } : item)
    setPendingRounds({ ...pendingRounds.value, [sessionId.value]: list })
    savePendingRounds()
    attachError.value = "一次最多发送 " + MAX_IMAGES + " 张图片，先恢复 " + back.length + " 张，还剩 " + left.length + " 张留在这里"
    return
  }
  if (entry.text) {
    // 与旧版一致：整段相等才去重；已经包含原配文但内容不同（如「暂不允许发布」）时另起一行追加。
    composer.value = composeRestoredCaption(composer.value, entry.text)
  }
  removePendingEntry(entry)
}

function stateWithoutPendingEntry(state: PendingRounds, sid: string, entry: PendingRound): PendingRounds {
  if (entry.clientId) {
    return clearPendingEntry(state, sid, entry.clientId)
  }
  const list = (state[sid] || []).filter((item) => item !== entry)
  const next = { ...state }
  if (list.length) next[sid] = list
  else delete next[sid]
  return next
}

function discardPendingRound(entry: PendingRound) {
  const previous = pendingRounds.value
  const next = stateWithoutPendingEntry(previous, sessionId.value, entry)
  if (next === previous) return
  setPendingRounds(next)
  if (!savePendingRounds()) {
    // 丢弃未能落盘时保留该条并提示，避免用户以为已删而刷新后再次出现。
    setPendingRounds(previous)
    pendingDiscardError.value = "丢弃未保存：浏览器会话存储已满，这条待确认记录仍然保留，请清理空间后重试。"
    return
  }
  pendingDiscardError.value = ""
}

// 旧版迁移来的条目可能没有 clientId：按对象本身移除，避免把同会话其它待确认轮次一起清掉。
function removePendingEntry(entry: PendingRound) {
  const next = stateWithoutPendingEntry(pendingRounds.value, sessionId.value, entry)
  if (next === pendingRounds.value) return
  setPendingRounds(next)
  savePendingRounds()
}

const busy = computed(() => pendingSend.value !== null || stream.value !== null)
const streamText = computed(() => stream.value?.text ?? "")
const streamReasoning = computed(() => (stream.value ? reasoningText(stream.value.rounds) : ""))
// 收到 started 且未 done 时，stream.turn 才有值：此时输入区切换为「补充本轮」。
const appendMode = computed(() => stream.value !== null && stream.value.turn !== "" && connection.value === "open")
const canAppend = computed(() =>
  appendMode.value &&
  composer.value.trim().length > 0 &&
  !switching.value &&
  sessionId.value !== "",
)
const decodingCurrent = computed(() => (decodingBySession.value[sessionId.value] ?? 0) > 0)
const canSend = computed(() =>
  personaReady.value &&
  (composer.value.trim().length > 0 || attachments.value.length > 0) &&
  !busy.value &&
  !switching.value &&
  !loadingHistory.value &&
  !decodingCurrent.value &&
  connection.value === "open" &&
  sessionId.value !== "",
)
const canAttach = computed(() =>
  !appendMode.value && !busy.value && !switching.value && connection.value === "open" && sessionId.value !== "",
)
const panelStyle = computed(() => ({ height: panelHeight.value }))
const sessionOptions = computed<SessionItem[]>(() => {
  const items = sessions.value
  const current = sessionId.value
  if (!current || items.some((item) => item.id === current)) return items
  return [{ id: current, name: current, updatedAt: "" }, ...items]
})
const composerPlaceholder = computed(() => {
  if (connection.value !== "open") return "正在连接对话服务…"
  if (appendMode.value) return "本轮进行中：输入补充内容，Enter 并入本轮…"
  return "输入消息…"
})
const connectionLabel = computed(() => {
  if (connection.value === "open") return "已连接"
  if (connection.value === "connecting") return "正在连接对话服务…"
  return "连接已断开，正在重连…"
})
const connectionDotClass = computed(() =>
  connection.value === "open" ? "bg-success" : connection.value === "connecting" ? "bg-warning" : "bg-destructive",
)
const enterHint = computed(() =>
  appendMode.value ? "· Enter 补充本轮，Shift+Enter 换行" : "· Enter 发送，Shift+Enter 换行",
)
const errorBanner = computed(() => loadError.value || actionError.value)
const contextMeter = computed(() => (contextStatus.value ? describeContextMeter(contextStatus.value) : null))
const contextTitle = computed(() => {
  const base = contextMeter.value?.tooltip || contextError.value || ""
  if (!base) return ""
  // 只有当前会话确有成功读取过的旧结果时才提「上次成功读取」；切换会话后的失败提示不携带上一个会话的时间。
  const meterMatchesSession = !!contextStatus.value && (!sessionId.value || contextStatus.value.id === sessionId.value)
  if (!contextLoadedAt.value || !meterMatchesSession) return base
  const at = new Date(contextLoadedAt.value).toLocaleTimeString("zh-CN", { hour12: false })
  return contextError.value
    ? base + "（当前读取失败，显示的是上次成功读取的结果，时间 " + at + "）"
    : base + "（上次成功读取 " + at + "）"
})
const contextBarFillClass = computed(() => {
  const tone = contextMeter.value?.tone
  if (tone === "danger") return "bg-destructive"
  if (tone === "warning") return "bg-warning"
  return "bg-primary"
})
const contextBarFillStyle = computed(() => ({
  width: (contextMeter.value?.progressValue ?? 0) + "%",
}))

function asElement(value: unknown) {
  return value instanceof HTMLElement ? value : null
}
function setRootEl(value: unknown) { rootEl = asElement(value) }
function setPanelEl(value: unknown) { panelEl = asElement(value) }
function setScrollEl(value: unknown) { scrollEl = asElement(value) }
function setFileInput(value: unknown) { fileInputEl = value instanceof HTMLInputElement ? value : null }

function errorText(caught: any, fallback: string) {
  const message = caught && typeof caught.message === "string" ? caught.message.trim() : ""
  return message || fallback
}

function reasoningText(rounds: ReasoningRound[]) {
  return rounds
    .filter((round) => round.visible)
    .map((round) => round.text)
    .join("\n\n")
    .trim()
}

// 历史正文里的 [[img:路径]] / [[voice:路径]] 走同源 /api/media?path=…（core/web.ts）。
function messageParts(text: string): MessagePart[] {
  const parts: MessagePart[] = []
  const source = typeof text === "string" ? text : ""
  const pattern = /\[\[(img|voice):([^\]]+)\]\]/g
  let last = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(source)) !== null) {
    if (match.index > last) parts.push({ kind: "text", value: source.slice(last, match.index) })
    parts.push({ kind: match[1] === "img" ? "img" : "voice", value: match[2] })
    last = match.index + match[0].length
  }
  if (last < source.length) parts.push({ kind: "text", value: source.slice(last) })
  return parts
}

function mediaUrl(path: string) {
  return "/api/media?path=" + encodeURIComponent(path)
}

function isMediaFailed(path: string) {
  return failedMedia.value.has(path)
}
function markMediaFailed(path: string) {
  if (failedMedia.value.has(path)) return
  const next = new Set(failedMedia.value)
  next.add(path)
  failedMedia.value = next
}

// 规范 3.3：时间戳等数字一律 tabular-nums，不显示时区后缀避免歧义。
function formatTime(ts: string) {
  if (!ts) return ""
  const date = new Date(ts)
  if (Number.isNaN(date.getTime())) return ""
  const now = new Date()
  const clock = String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0")
  const sameDay = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()
  if (sameDay) return clock
  return String(date.getMonth() + 1) + "/" + String(date.getDate()) + " " + clock
}

// 只渲染 type === "message" 的历史行；字段 role/text/ts 见 core/channel-history.ts 与 session.ts。
function rowsToMessages(items: unknown): ChatMessage[] {
  const rows = Array.isArray(items) ? (items as HistoryRow[]) : []
  const list: ChatMessage[] = []
  const seen = new Set<string>()
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index]
    if (!row || row.type !== "message") continue
    const text = typeof row.text === "string" ? row.text : ""
    const key = typeof row.id === "string" && row.id
      ? row.id
      : "history_" + (typeof row.ts === "string" ? row.ts : "") + "_" + index
    if (seen.has(key)) continue
    seen.add(key)
    list.push({
      key,
      role: row.role === "user" ? "user" : "assistant",
      text,
      ts: typeof row.ts === "string" ? row.ts : "",
      ...(typeof row.external_message_id === "string" && row.external_message_id
        ? { externalId: row.external_message_id }
        : {}),
    })
  }
  return list
}

function applyHistoryPage(page: HistoryPage, older: boolean) {
  const rows = rowsToMessages(page.items)
  const start = Number.isFinite(Number(page.start)) ? Number(page.start) : 0
  const end = Number.isFinite(Number(page.end)) ? Number(page.end) : 0
  const total = Number.isFinite(Number(page.total)) ? Number(page.total) : rows.length
  const hasMore = page.hasMore === true
  // 无论首页还是向前翻页，都按本会话历史核销已落库的待确认轮次与待确认补充。
  // 只认当前会话的网页用户消息行（拒绝其他会话、QQ/助手及缺 role/type 的行），避免 ID 碰撞误清。
  const sid = sessionId.value
  const landed = landedExternalIds(page.items, sid || undefined)
  const landedNudges = landedWebNudgeIds(page.items, sid || undefined)
  if (sid) {
    const next = reconcilePending(pendingRounds.value, sid, landed)
    if (next !== pendingRounds.value) {
      setPendingRounds(next)
      savePendingRounds()
    }
    updatePendingNudges(reconcilePendingNudges(pendingNudges.value, sid, landedNudges))
  }
  if (older) {
    const existing = new Set(messages.value.map((item) => item.key))
    const fresh = rows.filter((item) => !existing.has(item.key))
    // 服务端没有更早的行时停止翻页，避免在顶部反复触发同一页。
    if (!fresh.length && start >= paging.value.start) {
      paging.value = { ...paging.value, hasMore: false }
      return
    }
    messages.value = fresh.concat(messages.value)
    paging.value = { total, start, end: paging.value.end, hasMore }
    return
  }
  // 本轮补充的本地回显：历史里已有同 messageId 的网页用户行就用历史行，否则保留回显避免看不到。
  messages.value = reconcileEchoes(rows, messages.value, landedNudges)
  paging.value = { total, start, end, hasMore }
}

// 按主内容区实际内边距测量可用高度，顶部说明折行、侧栏宽度变化后都不会把页面撑出外层滚动条。
function measure() {
  if (!panelEl) return
  const main = panelEl.closest("main")
  const paddingBottom = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 0
  const top = panelEl.getBoundingClientRect().top + window.scrollY
  const available = Math.max(240, Math.floor(window.innerHeight - top - paddingBottom))
  panelHeight.value = available + "px"
}

function scheduleStick() {
  if (rafId) return
  rafId = requestAnimationFrame(() => {
    rafId = 0
    if (nearBottom.value && scrollEl) scrollEl.scrollTop = scrollEl.scrollHeight
  })
}

function jumpToBottom() {
  if (!scrollEl) return
  scrollEl.scrollTop = scrollEl.scrollHeight
  nearBottom.value = true
}

function onScroll() {
  if (!scrollEl) return
  nearBottom.value = scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight < 96
  if (scrollArmed && scrollEl.scrollTop <= 16) void loadOlder()
}

function armScroll() {
  scrollArmed = true
}

function onResize() {
  measure()
}

// ---- 轻量安全 Markdown：先整体转义，再只套用白名单标签，绝不把未转义内容送进 v-html ----
function escapeHtml(input: string) {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

function renderInline(input: string): string {
  if (!input) return ""
  const store: string[] = []
  const NUL = String.fromCharCode(0)
  const protect = (html: string) => {
    const token = NUL + "T" + store.length + NUL
    store.push(html)
    return token
  }
  let out = input
  // 行内代码：先保护，避免被强调/链接语法拆坏。输入已转义。
  out = out.replace(/`([^`\n]+)`/g, (_match, code: string) =>
    protect('<code class="rounded bg-muted px-1 py-0.5 font-mono text-[12px]">' + code + "</code>"),
  )
  // 链接：仅允许 http/https；其它协议保留为纯文本。
  out = out.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (match, label: string, url: string) => {
    if (!/^https?:\/\//i.test(url)) return match
    return protect('<a href="' + url + '" target="_blank" rel="noopener noreferrer" class="text-primary underline underline-offset-2 break-all">' + label + "</a>")
  })
  // 粗体
  out = out.replace(/\*\*([^\n]+?)\*\*/g, (_match, text: string) => '<strong class="font-semibold">' + text + "</strong>")
  out = out.replace(/__([^\n]+?)__/g, (_match, text: string) => '<strong class="font-semibold">' + text + "</strong>")
  // 斜体（限定边界，减少对普通下划线的误伤）
  out = out.replace(/(^|[^*\w])\*([^*\n]+?)\*(?=[^*\w]|$)/g, (_match, lead: string, text: string) => lead + "<em>" + text + "</em>")
  out = out.replace(/(^|[^_\w])_([^_\n]+?)_(?=[^_\w]|$)/g, (_match, lead: string, text: string) => lead + "<em>" + text + "</em>")
  const restore = new RegExp(NUL + "T(\\d+)" + NUL, "g")
  out = out.replace(restore, (_match, index: string) => store[Number(index)] ?? "")
  return out
}

function renderMarkdown(source: string): string {
  const text = typeof source === "string" ? source.replace(/\r\n?/g, "\n") : ""
  if (!text) return ""
  const lines = text.split("\n")
  const out: string[] = []
  let para: string[] = []
  const flushPara = () => {
    if (!para.length) return
    const joined = para.map((line) => renderInline(escapeHtml(line))).join("<br>")
    out.push('<p class="my-1.5 leading-relaxed first:mt-0 last:mb-0">' + joined + "</p>")
    para = []
  }
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    // 围栏代码块
    const fence = /^\s*```(.*)$/.exec(line)
    if (fence) {
      flushPara()
      const codeLines: string[] = []
      i += 1
      const closeRe = /^\s*```\s*$/
      while (i < lines.length && !closeRe.test(lines[i])) {
        codeLines.push(lines[i])
        i += 1
      }
      i += 1
      out.push('<pre class="my-2 overflow-x-auto rounded-lg border border-border bg-muted p-3 font-mono text-[12px] leading-relaxed"><code>' + escapeHtml(codeLines.join("\n")) + "</code></pre>")
      continue
    }
    // 标题
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      flushPara()
      const level = heading[1].length
      const sizes = [
        "text-lg font-semibold tracking-tight",
        "text-base font-semibold tracking-tight",
        "text-sm font-semibold",
        "text-sm font-semibold",
        "text-sm font-semibold",
        "text-sm font-semibold",
      ]
      out.push('<p class="' + sizes[level - 1] + ' mt-3 mb-1.5 first:mt-0">' + renderInline(escapeHtml(heading[2])) + "</p>")
      i += 1
      continue
    }
    // 分隔线
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flushPara()
      out.push('<hr class="my-3 border-border" />')
      i += 1
      continue
    }
    // 引用
    if (/^\s*>\s?/.test(line)) {
      flushPara()
      const buf: string[] = []
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*>\s?/, ""))
        i += 1
      }
      out.push('<blockquote class="my-2 border-l-2 border-border pl-3 text-muted-foreground">' + buf.map((item) => '<p class="my-1 leading-relaxed">' + renderInline(escapeHtml(item)) + "</p>").join("") + "</blockquote>")
      continue
    }
    // 无序列表
    if (/^\s*[-*+]\s+/.test(line)) {
      flushPara()
      const items: string[] = []
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ""))
        i += 1
      }
      out.push('<ul class="my-1.5 list-disc space-y-0.5 pl-5">' + items.map((item) => '<li class="leading-relaxed">' + renderInline(escapeHtml(item)) + "</li>").join("") + "</ul>")
      continue
    }
    // 有序列表
    if (/^\s*\d+[.)]\s+/.test(line)) {
      flushPara()
      const items: string[] = []
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ""))
        i += 1
      }
      out.push('<ol class="my-1.5 list-decimal space-y-0.5 pl-5">' + items.map((item) => '<li class="leading-relaxed">' + renderInline(escapeHtml(item)) + "</li>").join("") + "</ol>")
      continue
    }
    // 空行
    if (/^\s*$/.test(line)) {
      flushPara()
      i += 1
      continue
    }
    para.push(line)
    i += 1
  }
  flushPara()
  return out.join("")
}

// ---- 附件（图片上传）：本地预览 + 上限校验 + base64 ----
function uid() {
  return "a_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "")
    reader.onerror = () => reject(reader.error ?? new Error("读取失败"))
    reader.readAsDataURL(file)
  })
}

function validateAttachments(list: Attachment[]): string {
  if (list.length > MAX_IMAGES) return "一次最多发送 " + MAX_IMAGES + " 张图片"
  let total = 0
  for (const att of list) {
    if (!ALLOWED_IMAGE_TYPES.includes(att.mimeType)) return "只支持 PNG、JPEG、WebP 图片"
    if (att.size > MAX_IMAGE_BYTES) return "单张图片需在 4MiB 以内"
    total += att.size
  }
  if (total > MAX_TOTAL_BYTES) return "图片合计需在 16MiB 以内"
  return ""
}

async function addFiles(files: File[]) {
  attachError.value = ""
  // 读图是异步的：完成时若已切换会话，丢弃这次结果，避免图片挂到另一个会话的草稿上。
  const targetSession = sessionId.value
  if (!targetSession) return
  const bump = (delta: number) => {
    const next = (decodingBySession.value[targetSession] ?? 0) + delta
    if (next > 0) decodingBySession.value = { ...decodingBySession.value, [targetSession]: next }
    else {
      const copy = { ...decodingBySession.value }
      delete copy[targetSession]
      decodingBySession.value = copy
    }
  }
  bump(1)
  try {
  for (const file of files) {
    if (sessionId.value !== targetSession) return
    if (appendMode.value) {
      attachError.value = "本轮进行中不能追加图片，请在本轮结束后再发送。"
      return
    }
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      attachError.value = "只支持 PNG、JPEG、WebP 图片"
      continue
    }
    if (file.size > MAX_IMAGE_BYTES) {
      attachError.value = "单张图片需在 4MiB 以内"
      continue
    }
    if (attachments.value.length >= MAX_IMAGES) {
      attachError.value = "一次最多发送 " + MAX_IMAGES + " 张图片"
      break
    }
    let total = 0
    for (const att of attachments.value) total += att.size
    if (total + file.size > MAX_TOTAL_BYTES) {
      attachError.value = "图片合计需在 16MiB 以内"
      continue
    }
    try {
      const dataUrl = await readFileAsDataUrl(file)
      if (disposed || sessionId.value !== targetSession) return
      const comma = dataUrl.indexOf(",")
      if (comma < 0) {
        attachError.value = "读取图片失败，请重试"
        continue
      }
      const meta = dataUrl.slice(5, comma)
      const semi = meta.indexOf(";")
      const mimeType = semi >= 0 ? meta.slice(0, semi) : meta
      if (!ALLOWED_IMAGE_TYPES.includes(mimeType)) {
        attachError.value = "只支持 PNG、JPEG、WebP 图片"
        continue
      }
      if (attachments.value.length >= MAX_IMAGES) {
        attachError.value = "一次最多发送 " + MAX_IMAGES + " 张图片"
        break
      }
      // 赋新数组而不是 push：浅层 watch 也要触发，纯图草稿才会写进换版保护用的草稿表。
      attachments.value = attachments.value.concat([{
        id: uid(),
        name: file.name || "图片",
        mimeType,
        size: file.size,
        dataUrl,
        base64: dataUrl.slice(comma + 1),
      }])
    } catch {
      attachError.value = "读取图片失败，请重试"
    }
  }
  } finally {
    bump(-1)
  }
}

function removeAttachment(id: string) {
  attachments.value = attachments.value.filter((att) => att.id !== id)
}

function openFilePicker() {
  if (!canAttach.value) return
  fileInputEl?.click()
}

function onFileInputChange(event: Event) {
  const input = event.target as HTMLInputElement
  const files = input.files ? Array.from(input.files) : []
  if (files.length) void addFiles(files)
  input.value = ""
}

function onComposerPaste(event: ClipboardEvent) {
  const items = event.clipboardData ? event.clipboardData.items : null
  if (!items) return
  const files: File[] = []
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]
    if (item.kind === "file" && item.type.indexOf("image/") === 0) {
      const file = item.getAsFile()
      if (file) files.push(file)
    }
  }
  if (files.length) {
    event.preventDefault()
    void addFiles(files)
  }
}

function imagesFromDataTransfer(transfer: DataTransfer | null): File[] {
  if (!transfer) return []
  const files: File[] = []
  const list = transfer.files
  for (let index = 0; index < list.length; index += 1) {
    const file = list[index]
    if (file.type.indexOf("image/") === 0) files.push(file)
  }
  return files
}

function onDragEnter() {
  dragActive.value = true
}
function onDragOver() {
  dragActive.value = true
}
function onDragLeave() {
  dragActive.value = false
}
function onDrop(event: DragEvent) {
  dragActive.value = false
  const files = imagesFromDataTransfer(event.dataTransfer)
  if (files.length) void addFiles(files)
}

// ---- WebSocket 消息 ----
function handleSocketMessage(data: any) {
  if (data.type === "started") {
    if (stream.value) stream.value.turn = typeof data.turn === "string" ? data.turn : ""
    return
  }
  if (data.type === "context") {
    // core/channels.ts：排队时 onContext({ queued: true })；人格变化时带 contextReset。
    // personaId/personaName 是本轮实际使用的人格，记下来供后续发送校验。
    if (typeof data.personaId === "string" && data.personaId) {
      activePersona.value = data.personaId
      personaError.value = ""
    }
    if (data.queued === true) hint.value = "当前会话正在处理其他请求，本轮已排队等待。"
    else if (data.contextReset === true) hint.value = "人格已更新，本轮使用新的人格上下文；旧记录保留。"
    return
  }
  if (data.type === "reasoning") {
    handleReasoning(data)
    return
  }
  if (data.type === "chunk") {
    if (!stream.value || typeof data.text !== "string") return
    stream.value.text += data.text
    scheduleStick()
    return
  }
  if (data.type === "reset") {
    // 服务端丢弃了这段回复（不会进存档），界面上的同一段也要撤掉。
    if (!stream.value) return
    stream.value.text = ""
    stream.value.rounds = []
    scheduleStick()
    return
  }
  if (data.type === "append") {
    handleAppendResult(data)
    return
  }
  if (data.type === "done") {
    finishTurn(data)
    return
  }
  if (data.type === "stopped") {
    finishTurn(data)
    return
  }
  if (data.type === "error") {
    failTurn(data)
    return
  }
  // 其余类型忽略。
}

function handleReasoning(data: any) {
  const current = stream.value
  if (!current) return
  if (current.turn && typeof data.turn === "string" && data.turn !== current.turn) return
  if (!Number.isSafeInteger(data.round) || data.round < 1 || typeof data.text !== "string") return
  if (!data.text && data.replace !== true) return
  const last = current.rounds[current.rounds.length - 1]
  if (last && last.number > data.round) return
  let round = last && last.number === data.round ? last : undefined
  if (!round) {
    round = { number: data.round, text: "", visible: false }
    current.rounds.push(round)
  }
  const replace = data.replace === true
  round.text = replace ? data.text : round.text + data.text
  round.visible = (!replace && round.visible) || data.text.trim().length > 0
  scheduleStick()
}

// 本轮补充回执：只处理仍在跟踪表里的回执。accepted/duplicate 已确认送达并移除跟踪项，
// 之后同一 messageId 的迟到回执（如 closed）一律忽略；找不到归属的回执也忽略。
// rejected 表示写入报错，可能已落库：保留为待确认并重新核对历史，不能直接回填导致误重发。
function handleAppendResult(data: any) {
  const messageId = typeof data.messageId === "string" ? data.messageId : ""
  if (!messageId) return
  const tracked = pendingNudges.value.find((item) => item.messageId === messageId)
  if (!tracked || tracked.status === "failed") return
  const status = typeof data.status === "string" ? data.status : ""
  const here = tracked.session === sessionId.value
  if (status === "accepted" || status === "duplicate") {
    updatePendingNudges(pendingNudges.value.filter((item) => item.messageId !== messageId))
    if (here) hint.value = status === "accepted" ? "已并入本轮" : "这句已经并进去了"
    return
  }
  let message = ""
  if (status === "full") message = "本轮补充已满，这句没进去"
  else if (status === "closed") message = data.reason === "queued" ? "这一轮还在排队，开始回复后可以再补充" : "本轮未接收这条补充，可以重发"
  else if (status === "rejected") {
    const reason = typeof data.error === "string" && data.error.trim() ? data.error.trim() : "补充失败"
    message = reason
  } else {
    message = typeof data.error === "string" && data.error ? data.error : "这笔补充没有送达，可以重发"
  }
  const notAccepted = status === "closed" || status === "full" || status === "cancelled"
  removeNudgeEcho(messageId)
  const restore = tracked.text || (typeof data.text === "string" ? data.text : "")
  // 只有明确未受理、仍在原会话且输入区空着的 sending 补充才直接回填；其余保留在待确认区。
  if (notAccepted && here && !switching.value && !composer.value.trim() && !attachments.value.length && tracked.status === "sending") {
    updatePendingNudges(pendingNudges.value.filter((item) => item.messageId !== messageId))
    if (restore) restoreToComposer(restore)
    turnError.value = message
    return
  }
  const nextStatus: PendingNudge["status"] = notAccepted ? "failed" : "unknown"
  updatePendingNudges(pendingNudges.value.map((item) => (
    item.messageId === messageId ? { ...item, status: nextStatus } : item
  )))
  if (!here) {
    hint.value = "原会话有一句补充尚未确认，切回该会话可处理。"
    return
  }
  turnError.value = message
  if (nextStatus === "unknown") {
    hint.value = "补充是否送达尚未确认，请先核对历史记录，再决定是否放回输入框或丢弃。"
    // 重新拉一次历史：若已落库，按 messageId 核销待确认记录，避免用户顺手重发。
    void loadHistory()
  }
}

// 把未送达/待确认补充放回输入框：输入框已有草稿或图片时不拼接，先提示处理（对齐主干 eb4095d）。
function restoreUnsentAppend(item: PendingNudge) {
  if (item.session !== sessionId.value || switching.value) return
  if (composer.value.trim() || attachments.value.length) {
    turnError.value = "请先处理输入框中的草稿或图片，再取回这条补充。"
    return
  }
  composer.value = item.text
  updatePendingNudges(pendingNudges.value.filter((entry) => entry.messageId !== item.messageId))
  turnError.value = ""
}

function discardUnsentAppend(item: PendingNudge) {
  updatePendingNudges(pendingNudges.value.filter((entry) => entry.messageId !== item.messageId))
}

function removeNudgeEcho(messageId: string) {
  const key = "n_" + messageId
  messages.value = messages.value.filter((item) => item.key !== key)
}

function restoreToComposer(text: string) {
  if (!text) return
  if (!composer.value.trim()) composer.value = text
  else if (!composer.value.includes(text)) composer.value = text + "\n" + composer.value
}

function restoreAttachments(images: Attachment[]) {
  if (!images.length) return
  const have = new Set(attachments.value.map((att) => att.id))
  const extra = images.filter((att) => !have.has(att.id))
  if (extra.length) attachments.value = extra.concat(attachments.value)
}

function clearTurn() {
  stream.value = null
  pendingSend.value = null
  hint.value = ""
}

function finishTurn(data: any) {
  const current = stream.value
  const pending = pendingSend.value
  if (!current || !pending) return
  const thoughts = reasoningText(current.rounds)
  if (current.sessionId === sessionId.value && (current.text.trim() || thoughts)) {
    const key = typeof data.messageId === "string" && data.messageId ? data.messageId : pending.clientMessageId + "_reply"
    if (!messages.value.some((item) => item.key === key)) {
      messages.value.push({
        key,
        role: "assistant",
        text: current.text,
        ts: new Date().toISOString(),
        ...(thoughts ? { reasoning: thoughts } : {}),
      })
    }
  }
  // 本轮确认完成：按 clientMessageId 清掉同一次发送的待确认附件（含发出后立即记入的保护候选）。
  clearPendingRound(pending.sessionId, pending.clientMessageId)
  clearTurn()
  scheduleStick()
  void refreshSessions()
  void loadContext()
  // 有补充回显时，用服务端历史按 messageId 核对一次，避免重复或漏显示。
  if (messages.value.some((item) => item.nudge)) void loadHistory()
}

function failTurn(data: any) {
  const pending = pendingSend.value
  const message = typeof data.error === "string" && data.error ? data.error : "发送失败"
  if (!pending) {
    turnError.value = message
    return
  }
  // 只有带图的发送才记入待确认附件（纯文字失败走输入框回填或保留气泡）；历史里出现后自动清掉。
  rememberPendingRound(pending)
  const current = stream.value
  if (data.entered === true) {
    // 服务端确认用户消息已入历史（可能已写入、工具可能已执行）：不能回退到输入框，也不能让用户顺手重发。
    const thoughts = current ? reasoningText(current.rounds) : ""
    if (current && current.sessionId === sessionId.value && (current.text.trim() || thoughts)) {
      messages.value.push({
        key: pending.clientMessageId + "_interrupted",
        role: "assistant",
        text: current.text,
        ts: new Date().toISOString(),
        ...(thoughts ? { reasoning: thoughts } : {}),
      })
    }
    turnError.value = message + " 这条消息已交给会话处理，但尚未确认是否写入会话历史；原文不会退回输入框，请先核对历史，不要重复发送。"
  } else {
    // 确认真没发出去：撤掉乐观上屏的气泡。
    messages.value = messages.value.filter((item) => item.key !== pending.clientMessageId)
    const hadDraft = composer.value.trim().length > 0
    if (pending.images.length > 0) {
      // 带图发送失败：图片与配文已记入待确认轮次；输入框保留用户随后写的草稿，
      // 配文只在用户点「恢复」时追加一次（避免先插一次、恢复又追加一次）。
      if (!hadDraft) composer.value = pending.text
      turnError.value = message + (hadDraft ? " 图片与配文已留在待确认区，可在上方点「恢复」取回。" : " 原文已放回输入框。")
    } else {
      // 纯文字失败不进入待确认附件，原文直接放回输入框。
      if (!hadDraft) composer.value = pending.text
      else if (composer.value !== pending.text) composer.value = pending.text + "\n" + composer.value
      turnError.value = message + " 原文已放回输入框。"
    }
  }
  clearTurn()
  scheduleStick()
  if (data.entered === true) void loadContext()
}

function handleSocketClosed() {
  // 断线时在途补充可能已进服务端也可能没进去：先标记为待确认，重连后按历史 messageId 核销。
  const marked = markSendingNudgesUnknown(pendingNudges.value)
  if (marked !== pendingNudges.value) {
    updatePendingNudges(marked)
    needsResync = true
  }
  const pending = pendingSend.value
  if (!pending) return
  // 断线时可能尚未落库：先把这一轮的图片与配文记成待确认，重连后可在待确认区恢复或丢弃。
  rememberPendingRound(pending)
  const current = stream.value
  const thoughts = current ? reasoningText(current.rounds) : ""
  if (current && current.sessionId === sessionId.value && (current.text.trim() || thoughts)) {
    messages.value.push({
      key: pending.clientMessageId + "_interrupted",
      role: "assistant",
      text: current.text,
      ts: new Date().toISOString(),
      ...(thoughts ? { reasoning: thoughts } : {}),
    })
  }
  clearTurn()
  turnError.value = DISCONNECT_NOTICE
  // 重连后重新载入历史，把服务端可能已经写完的回复同步回来。
  needsResync = true
}

function scheduleReconnect() {
  if (disposed || reconnectTimer !== undefined) return
  const delay = Math.min(1000 * 2 ** reconnectAttempt, 10000)
  reconnectAttempt += 1
  reconnectTimer = setTimeout(() => {
    reconnectTimer = undefined
    connect()
  }, delay)
}

function connect() {
  if (disposed) return
  connection.value = "connecting"
  const scheme = location.protocol === "https:" ? "wss:" : "ws:"
  let ws: WebSocket
  try {
    ws = new WebSocket(scheme + "//" + location.host + "/ws/chat")
  } catch {
    connection.value = "closed"
    scheduleReconnect()
    return
  }
  socket = ws
  ws.onopen = () => {
    if (disposed || socket !== ws) return
    connection.value = "open"
    reconnectAttempt = 0
    if (turnError.value === DISCONNECT_NOTICE || turnError.value === READY_NOTICE) turnError.value = ""
    if (needsResync) {
      needsResync = false
      void loadHistory()
      void loadContext()
    }
  }
  ws.onmessage = (event) => {
    if (disposed || socket !== ws) return
    let data: any
    try {
      data = JSON.parse(String(event.data))
    } catch {
      return
    }
    if (!data || typeof data !== "object") return
    handleSocketMessage(data)
  }
  ws.onerror = () => {
    // 浏览器随后触发 onclose，由它负责状态与重连。
  }
  ws.onclose = () => {
    if (socket !== ws) return
    socket = null
    connection.value = "closed"
    handleSocketClosed()
    scheduleReconnect()
  }
}

async function refreshSessions() {
  try {
    const data = await api<{ items?: SessionItem[] }>("/api/session/list")
    if (disposed) return
    const items = Array.isArray(data?.items) ? data.items : []
    sessions.value = items
      .filter((item) => item && typeof item.id === "string" && item.id !== "")
      .map((item) => ({
        id: item.id,
        name: typeof item.name === "string" && item.name ? item.name : item.id,
        updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : "",
      }))
  } catch (caught: any) {
    if (!disposed && !actionError.value) actionError.value = "无法读取会话列表：" + errorText(caught, "请求失败")
  }
}

async function loadContext(targetId = sessionId.value) {
  const seq = ++contextSeq
  if (!targetId) {
    contextStatus.value = null
    contextLoadedAt.value = 0
    contextError.value = ""
    contextLoading.value = false
    return
  }
  contextLoading.value = true
  contextError.value = ""
  try {
    const data = await api<ContextStatus>("/api/session/context?id=" + encodeURIComponent(targetId))
    if (disposed || seq !== contextSeq || targetId !== sessionId.value) return
    contextStatus.value = data
    contextLoadedAt.value = Date.now()
    await nextTick()
    measure()
  } catch (caught: any) {
    if (disposed || seq !== contextSeq || targetId !== sessionId.value) return
    contextError.value = errorText(caught, "读取上下文失败")
    await nextTick()
    measure()
  } finally {
    if (seq === contextSeq) contextLoading.value = false
  }
}

async function loadHistory() {
  const id = sessionId.value
  const seq = ++historySeq
  olderError.value = ""
  scrollArmed = false
  if (!id) {
    messages.value = []
    paging.value = { start: 0, end: 0, total: 0, hasMore: false }
    loadingHistory.value = false
    return
  }
  loadingHistory.value = true
  loadError.value = ""
  try {
    const raw = await api<HistoryPage | HistoryRow[]>("/api/session?id=" + encodeURIComponent(id) + "&limit=" + PAGE_SIZE)
    if (disposed || seq !== historySeq || id !== sessionId.value) return
    const page: HistoryPage = Array.isArray(raw)
      ? { items: raw, start: 0, end: raw.length, total: raw.length, hasMore: false }
      : raw || {}
    applyHistoryPage(page, false)
    nearBottom.value = true
    await nextTick()
    jumpToBottom()
  } catch (caught: any) {
    if (disposed || seq !== historySeq) return
    messages.value = []
    paging.value = { start: 0, end: 0, total: 0, hasMore: false }
    loadError.value = "无法读取会话历史：" + errorText(caught, "请求失败")
  } finally {
    if (seq === historySeq) loadingHistory.value = false
  }
}

async function loadOlder() {
  const id = sessionId.value
  if (!id || !scrollEl || loadingOlder.value || loadingHistory.value || !paging.value.hasMore || paging.value.start <= 0) return
  loadingOlder.value = true
  olderError.value = ""
  const prevHeight = scrollEl.scrollHeight
  const prevTop = scrollEl.scrollTop
  const seq = historySeq
  try {
    const raw = await api<HistoryPage>(
      "/api/session?id=" + encodeURIComponent(id) + "&limit=" + PAGE_SIZE + "&before=" + paging.value.start,
    )
    if (disposed || seq !== historySeq || id !== sessionId.value) return
    applyHistoryPage(raw || {}, true)
    await nextTick()
    // 前置旧消息后把阅读位置托住，视觉上不跳动。
    if (scrollEl) scrollEl.scrollTop = scrollEl.scrollHeight - prevHeight + prevTop
  } catch (caught: any) {
    if (disposed || seq !== historySeq) return
    olderError.value = "加载更早的消息失败：" + errorText(caught, "请求失败")
  } finally {
    if (seq === historySeq) loadingOlder.value = false
  }
}

// 记录页面打开时的聊天人格：发送时带上，用于发现其他窗口已切换人格。
// 已从外壳状态拿到预期人格时，本次读取失败也要保留它，绝不能省略 persona 绕过主干校验。
async function loadActivePersona() {
  personaLoading.value = true
  try {
    const data = await api<{ persona?: string }>("/api/status")
    if (disposed) return
    if (typeof data?.persona === "string" && data.persona) {
      activePersona.value = data.persona
      personaError.value = ""
    } else if (!activePersona.value) {
      personaError.value = "未读取到当前聊天人格，请重新读取后再发送。"
    }
  } catch {
    if (disposed) return
    if (!activePersona.value) personaError.value = "无法读取当前聊天人格，请重新读取后再发送。"
  } finally {
    if (!disposed) personaLoading.value = false
  }
}

async function bootstrap() {
  actionError.value = ""
  loadError.value = ""
  olderError.value = ""
  turnError.value = ""
  hint.value = ""
  try {
    // 首次的 legacyId 会话迁移由应用级初始化统一完成（lib/session-init.ts），这里只读取已确定的结果。
    const current = await api<{ id?: string }>("/api/session/current")
    if (disposed) return
    if (current && typeof current.id === "string" && current.id) {
      sessionId.value = current.id
      try {
        window.localStorage.setItem("whaleSession", current.id)
      } catch {
        // 写不进 localStorage 不影响本次使用。
      }
    }
  } catch (caught: any) {
    if (!disposed) actionError.value = "无法读取当前会话：" + errorText(caught, "请求失败")
  }
  if (disposed) return
  await Promise.all([refreshSessions(), loadActivePersona()])
  if (disposed) return
  await Promise.all([loadHistory(), loadContext()])
}

// 与旧控制台一致：把当前会话 id 记到 localStorage('whaleSession')，方便旧入口/其他标签页沿用。
function rememberSessionForLegacy(id: string) {
  if (!id) return
  try {
    window.localStorage.setItem("whaleSession", id)
  } catch {
    // 隐私模式下写不进 localStorage，不影响本次使用。
  }
}

function retry() {
  if (switching.value) return
  actionError.value = ""
  if (!sessionId.value) {
    void bootstrap()
    return
  }
  if (loadingHistory.value) return
  void refreshSessions()
  void loadHistory()
  void loadContext()
}

// 失败后把原生 select 的显示值拉回当前会话（modelValue 未变时不会自动回写 DOM）。
async function resetSessionSelect() {
  const keep = sessionId.value
  sessionId.value = ""
  await nextTick()
  if (!disposed) sessionId.value = keep
}

function startSessionRename() {
  if (!sessionId.value || switching.value || renaming.value) return
  const current = sessionOptions.value.find((item) => item.id === sessionId.value)
  renameDraft.value = current?.name || sessionId.value
  renameError.value = ""
  renameOpen.value = true
}

function cancelSessionRename() {
  renameOpen.value = false
  renameDraft.value = ""
  renameError.value = ""
}

async function submitSessionRename() {
  const targetId = sessionId.value
  if (!targetId || renaming.value) return
  const name = renameDraft.value.trim()
  if (!name) {
    renameError.value = "会话名称不能为空。"
    return
  }
  if ([...name].length > 80) {
    renameError.value = "会话名称不能超过 80 字。"
    return
  }
  renaming.value = true
  renameError.value = ""
  try {
    const result = await post<{ id: string; name: string }>("/api/memory/session/rename", { id: targetId, name })
    if (disposed) return
    const savedName = typeof result?.name === "string" && result.name ? result.name : name
    // 按发起时的 targetId 更新列表：保存期间若已切会话，不误改当前会话标题。
    sessions.value = sessions.value.map((item) => (item.id === targetId ? { ...item, name: savedName } : item))
    if (sessionId.value === targetId) {
      renameOpen.value = false
      renameDraft.value = ""
      hint.value = "会话名称已保存"
    }
    void refreshSessions()
  } catch (caught: any) {
    if (!disposed && sessionId.value === targetId) renameError.value = errorText(caught, "改名失败")
  } finally {
    if (!disposed) renaming.value = false
  }
}

async function selectSession(nextId: string) {
  if (!nextId || nextId === sessionId.value || busy.value || switching.value) return
  switching.value = true
  renameOpen.value = false
  renameError.value = ""
  actionError.value = ""
  olderError.value = ""
  turnError.value = ""
  hint.value = ""
  attachError.value = ""
  try {
    // POST /api/session/current { id } 会校验会话存在且未删除，并把它设为服务端当前会话（core/memory.ts currentSession）。
    const result = await post<{ id?: string }>("/api/session/current", { id: nextId })
    if (disposed) return
    const id = result && typeof result.id === "string" && result.id ? result.id : nextId
    sessionId.value = id
    rememberSessionForLegacy(id)
    stream.value = null
    messages.value = []
    paging.value = { start: 0, end: 0, total: 0, hasMore: false }
    contextStatus.value = null
    contextLoadedAt.value = 0
    await Promise.all([loadHistory(), loadContext(id)])
  } catch (caught: any) {
    if (disposed) return
    actionError.value = "切换会话失败：" + errorText(caught, "请求失败")
    await resetSessionSelect()
    void refreshSessions()
  } finally {
    if (!disposed) switching.value = false
  }
}

async function createSession() {
  if (busy.value || switching.value) return
  switching.value = true
  renameOpen.value = false
  renameError.value = ""
  actionError.value = ""
  olderError.value = ""
  turnError.value = ""
  hint.value = ""
  attachError.value = ""
  try {
    // { create: true } 新建会话并设为当前会话（core/web.ts /api/session/current）。
    const result = await post<{ id?: string }>("/api/session/current", { create: true })
    if (disposed) return
    const id = result && typeof result.id === "string" ? result.id : ""
    if (!id) throw new Error("服务未返回新会话 ID")
    rememberSessionForLegacy(id)
    sessionId.value = id
    stream.value = null
    messages.value = []
    paging.value = { start: 0, end: 0, total: 0, hasMore: false }
    contextStatus.value = null
    contextLoadedAt.value = 0
    await refreshSessions()
    await Promise.all([loadHistory(), loadContext(id)])
  } catch (caught: any) {
    if (!disposed) actionError.value = "新建会话失败：" + errorText(caught, "请求失败")
  } finally {
    if (!disposed) switching.value = false
  }
}

function send() {
  const text = composer.value.trim()
  const imgs = attachments.value.slice()
  if ((!text && !imgs.length) || !canSend.value) return
  // 读图还没完成时不提交：否则会先发出文字，图片留在输入区跟到下一轮。
  if (decodingCurrent.value) {
    turnError.value = "图片还在处理，转完再发。"
    return
  }
  const sid = sessionId.value
  const ws = socket
  if (!sid) {
    turnError.value = "当前没有可用会话，请先新建会话。"
    return
  }
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    turnError.value = READY_NOTICE
    return
  }
  // 发送前按服务端上限再校验一遍，超限就地报错且清空输入。
  const uploadError = validateAttachments(imgs)
  if (uploadError) {
    attachError.value = uploadError
    return
  }
  if (imgs.length && (pendingRounds.value[sid]?.length || 0) >= PENDING_PER_SESSION) {
    turnError.value = "已有 " + PENDING_PER_SESSION + " 轮附件待确认，请先恢复或丢弃其中一轮再发送图片"
    return
  }
  const images = imgs.map((att) => ({ mimeType: att.mimeType, data: att.base64 }))
  // clientMessageId 必须匹配服务端的 /^web_[A-Za-z0-9_-]{4,40}$/，否则 done 回执对不上。
  const clientMessageId = "web_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10)
  messages.value.push({
    key: clientMessageId,
    role: "user",
    text,
    ts: new Date().toISOString(),
    ...(imgs.length ? { images: imgs.map((att) => att.dataUrl) } : {}),
  })
  composer.value = ""
  attachments.value = []
  attachError.value = ""
  turnError.value = ""
  hint.value = ""
  pendingSend.value = { clientMessageId, text, sessionId: sid, images: imgs }
  stream.value = { sessionId: sid, turn: "", text: "", rounds: [], clientMessageId }
  nearBottom.value = true
  try {
    const payload: { session: string; expectedSession: string; clientMessageId: string; text: string; persona?: string; images?: { mimeType: string; data: string }[] } = {
      session: sid,
      expectedSession: sid,
      clientMessageId,
      text,
    }
    // 带上页面打开时的人格：其他窗口切换过人格时，主干会拒绝本轮，避免用错人格或专属模型。
    if (activePersona.value) payload.persona = activePersona.value
    if (images.length) payload.images = images
    ws.send(JSON.stringify(payload))
    // 必修 4：图文发出后立即记入待确认保护候选（仅落盘，不额外发消息、不自动重发）。
    // 收到 done 或历史对账命中 clientMessageId 时自动核销；未确认期间换版/切页可直接恢复或按落盘状态提示。
    rememberPendingRound(pendingSend.value)
  } catch (caught: any) {
    messages.value = messages.value.filter((item) => item.key !== clientMessageId)
    composer.value = text
    restoreAttachments(imgs)
    pendingSend.value = null
    stream.value = null
    turnError.value = "发送失败：" + errorText(caught, "连接异常") + " 原文已放回输入框。"
    return
  }
  scheduleStick()
}

// 本轮进行中把补充并进当前回合：{ append: true, turn, text, messageId }（core/web.ts）。
function sendAppend() {
  const text = composer.value.trim()
  if (!text || !canAppend.value) return
  const ws = socket
  const turn = stream.value ? stream.value.turn : ""
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    turnError.value = READY_NOTICE
    return
  }
  if (!turn) {
    turnError.value = "本轮还没有开始，请稍候再补充。"
    return
  }
  const sid = sessionId.value
  const messageId = "nudge_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10)
  try {
    ws.send(JSON.stringify({ append: true, session: sid, turn, text, messageId }))
  } catch (caught: any) {
    turnError.value = "补充未发出：" + errorText(caught, "连接异常") + "，原文已留在输入框。"
    return
  }
  updatePendingNudges(recordPendingNudge(pendingNudges.value, { session: sid, messageId, text, status: "sending" }))
  // 本地回显这条补充：本轮结束后按 messageId 与历史核对，已落库用历史行，否则保留回显。
  messages.value.push({
    key: "n_" + messageId,
    role: "user",
    text,
    ts: new Date().toISOString(),
    nudge: true,
    externalId: messageId,
  })
  composer.value = ""
  turnError.value = ""
  hint.value = "正在补充本轮…"
  scheduleStick()
}

function requestStop() {
  // 协议没有取消本轮的消息类型：不臆造接口，明确告知不支持。
  if (busy.value) hint.value = STOP_NOTICE
}

function onComposerKeydown(event: KeyboardEvent) {
  if (event.key !== "Enter" || event.shiftKey) return
  if (event.isComposing || event.keyCode === 229) return
  if (appendMode.value) {
    event.preventDefault()
    if (canAppend.value) sendAppend()
    return
  }
  if (busy.value) {
    event.preventDefault()
    hint.value = "上一轮回复还在进行中，请稍候。"
    return
  }
  // 读图未完成前不提交，提示转完再发（与旧控制台一致）。
  if (decodingCurrent.value) {
    event.preventDefault()
    hint.value = "图片还在处理，转完再发。"
    return
  }
  event.preventDefault()
  if (canSend.value) send()
}

function onWindowFocus() {
  if (!disposed && connection.value === "open" && sessionId.value) void loadContext()
}

onMounted(() => {
  window.addEventListener("resize", onResize)
  window.addEventListener("focus", onWindowFocus)
  window.addEventListener("keydown", onImagePreviewKeydown)
  nextTick().then(() => {
    if (disposed) return
    measure()
    if (typeof ResizeObserver !== "undefined" && rootEl) {
      resizeObserver = new ResizeObserver(() => measure())
      resizeObserver.observe(rootEl)
    }
  })
  connect()
  void bootstrap()
})

onUnmounted(() => {
  disposed = true
  window.removeEventListener("resize", onResize)
  window.removeEventListener("focus", onWindowFocus)
  window.removeEventListener("keydown", onImagePreviewKeydown)
  imagePreviewSrc.value = ""
  if (resizeObserver) {
    resizeObserver.disconnect()
    resizeObserver = undefined
  }
  if (reconnectTimer !== undefined) {
    clearTimeout(reconnectTimer)
    reconnectTimer = undefined
  }
  if (rafId) {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
  // 离开对话页时保住尚未确认的图文发送与草稿，并将途中的补充转为待确认（回到对话页与历史对账）。
  const pending = pendingSend.value
  if (pending && pending.images.length) {
    rememberPendingRound(pending)
    pendingSend.value = null
    stream.value = null
  }
  stashDraft()
  attachments.value = []
  const marked = markSendingNudgesUnknown(pendingNudges.value)
  if (marked !== pendingNudges.value) saveNudgesStorage(marked)
  const ws = socket
  socket = null
  if (ws) {
    ws.onopen = null
    ws.onmessage = null
    ws.onerror = null
    ws.onclose = null
    try {
      ws.close()
    } catch {
      // 忽略关闭时的异常
    }
  }
})
</script>

<template>
  <div :ref="setRootEl" class="flex min-w-0 flex-col" @click="onChatImageClick">
    <PageHeader eyebrow="工作空间" title="对话" description="选择会话查看历史，或直接发送消息开始新的对话。">
      <template #actions>
        <Badge variant="secondary" class="hidden tabular-nums sm:inline-flex">{{ sessions.length }} 个会话</Badge>
        <div class="flex min-w-0 items-center gap-2">
          <label for="whalelife-chat-session" class="sr-only">选择会话</label>
          <Select
            id="whalelife-chat-session"
            :modelValue="sessionId"
            :disabled="busy || switching || loadingHistory || !sessionOptions.length"
            class="h-8 w-40 text-xs sm:w-56"
            @update:model-value="selectSession"
          >
            <option v-if="!sessionOptions.length" value="">暂无会话</option>
            <option v-for="item in sessionOptions" :key="item.id" :value="item.id">{{ item.name }}</option>
          </Select>
          <Button
            variant="outline"
            size="sm"
            :disabled="!sessionId || switching || renaming"
            title="修改当前会话名称"
            @click="startSessionRename"
          >
            改名
          </Button>
          <Button variant="outline" size="sm" :disabled="busy || switching" @click="createSession">
            <Icon name="plus" />新会话
          </Button>
        </div>
      </template>
    </PageHeader>

    <div
      v-if="personaError"
      role="alert"
      class="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive"
    >
      <span class="min-w-0 break-all">{{ personaError }}</span>
      <Button variant="outline" size="sm" :disabled="personaLoading" @click="loadActivePersona">
        <Icon name="refresh" />重新读取
      </Button>
    </div>

    <form
      v-if="renameOpen && sessionId"
      class="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs"
      @submit.prevent="submitSessionRename"
    >
      <label for="whalelife-chat-rename" class="shrink-0 font-medium text-foreground">会话名称</label>
      <Input
        id="whalelife-chat-rename"
        v-model="renameDraft"
        maxlength="80"
        placeholder="给这个会话取个名字"
        class="h-8 min-w-[10rem] flex-1 text-xs"
        :disabled="renaming"
      />
      <div class="flex shrink-0 items-center gap-1.5">
        <Button type="submit" size="sm" :disabled="renaming">
          <Icon name="check" />{{ renaming ? "保存中…" : "保存名称" }}
        </Button>
        <Button type="button" variant="ghost" size="sm" :disabled="renaming" @click="cancelSessionRename">取消</Button>
      </div>
      <p v-if="renameError" role="alert" class="w-full text-[11px] text-destructive">{{ renameError }}</p>
    </form>

    <div
      v-if="sessionId"
      class="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs"
      :title="contextTitle"
    >
      <template v-if="contextError && !contextMeter">
        <Icon name="alert" class="size-3.5 text-destructive" />
        <span class="min-w-0 flex-1 break-all text-destructive">{{ contextError }}</span>
        <Button variant="ghost" size="sm" class="h-6 px-2 text-[11px]" :disabled="contextLoading" @click="loadContext()">
          <Icon name="refresh" class="size-3" />重试
        </Button>
      </template>
      <template v-else-if="!contextMeter">
        <span class="text-muted-foreground">正在读取上下文占用…</span>
      </template>
      <template v-else>
        <div class="flex min-w-0 items-center gap-2">
          <span class="shrink-0 font-medium text-foreground">上下文</span>
          <span
            class="shrink-0 tabular-nums font-medium"
            :class="contextMeter.tone === 'danger' ? 'text-destructive' : contextMeter.tone === 'warning' ? 'text-warning' : 'text-foreground'"
          >
            {{ contextMeter.percentText || (contextMeter.hasLimit ? '未统计' : '容量未知') }}
          </span>
          <div
            v-if="contextMeter.hasLimit"
            class="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-muted sm:w-28"
            role="progressbar"
            :aria-valuenow="Math.round(contextMeter.progressValue)"
            aria-valuemin="0"
            aria-valuemax="100"
          >
            <div class="h-full rounded-full transition-all" :class="contextBarFillClass" :style="contextBarFillStyle" />
          </div>
          <Badge variant="secondary" class="shrink-0">{{ contextMeter.sourceLabel }}</Badge>
          <Badge v-if="contextMeter.settingsChanged" variant="warning" class="shrink-0">设置已变更</Badge>
        </div>

        <span class="min-w-0 truncate text-muted-foreground tabular-nums">
          {{ contextMeter.modelName }} · {{ contextMeter.metrics.compact }}
        </span>

        <div class="ml-auto flex shrink-0 items-center gap-2">
          <a
            v-if="!contextMeter.hasLimit"
            href="#models"
            class="text-[11px] font-medium text-primary underline-offset-4 hover:underline"
            @click.prevent="navigate('models')"
          >
            填写上下文上限
          </a>
          <span v-if="contextError" class="text-[11px] text-destructive">{{ contextError }}</span>
          <Button
            variant="ghost"
            size="sm"
            class="h-6 px-2 text-[11px]"
            :disabled="contextLoading"
            title="刷新上下文占用"
            @click="loadContext()"
          >
            <Icon name="refresh" class="size-3" />
          </Button>
        </div>
      </template>
    </div>

    <div
      v-if="errorBanner"
      role="alert"
      class="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive"
    >
      <span class="min-w-0 break-all">{{ errorBanner }}</span>
      <Button variant="outline" size="sm" @click="retry"><Icon name="refresh" />重试</Button>
    </div>

    <section
      :ref="setPanelEl"
      :style="panelStyle"
      class="flex min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-card"
    >
      <div
        :ref="setScrollEl"
        class="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain bg-muted/40 px-4 py-5 sm:px-5"
        role="log"
        aria-label="会话消息"
        @scroll="onScroll"
        @wheel="armScroll"
        @touchmove="armScroll"
      >
        <div v-if="paging.hasMore || olderError" class="flex shrink-0 flex-col items-center gap-1.5 pb-4">
          <Button v-if="paging.hasMore" variant="outline" size="sm" :disabled="loadingOlder || loadingHistory" @click="loadOlder">
            <Icon name="refresh" :class="loadingOlder ? 'animate-spin' : ''" />{{ loadingOlder ? "正在加载更早的消息…" : "加载更早的消息" }}
          </Button>
          <p v-if="olderError" role="alert" class="max-w-full break-all text-center text-[11px] leading-normal text-destructive">{{ olderError }}</p>
        </div>

        <div v-if="messages.length || stream" class="flex shrink-0 flex-col gap-4">
          <div
            v-for="message in messages"
            :key="message.key"
            class="flex min-w-0 flex-col"
            :class="message.role === 'user' ? 'items-end' : 'items-start'"
          >
            <details
              v-if="message.role !== 'user' && message.reasoning"
              class="mb-1.5 min-w-0 max-w-[85%] rounded-lg border border-border bg-muted/60 px-3 py-2 lg:max-w-[75%]"
            >
              <summary class="cursor-pointer select-none text-xs font-medium text-muted-foreground">思考过程</summary>
              <div class="mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">{{ message.reasoning }}</div>
            </details>
            <div
              class="min-w-0 max-w-[85%] px-4 py-2.5 text-sm leading-relaxed lg:max-w-[75%]"
              :class="message.role === 'user'
                ? 'rounded-2xl rounded-br-sm bg-primary text-primary-foreground'
                : 'rounded-2xl rounded-bl-sm border border-border bg-card text-card-foreground'"
            >
              <div class="flex min-w-0 flex-col gap-1.5">
                <template v-for="(part, partIndex) in messageParts(message.text)" :key="partIndex">
                  <template v-if="part.kind === 'img'">
                    <img
                      v-if="!isMediaFailed(part.value)"
                      :src="mediaUrl(part.value)"
                      alt="图片"
                      loading="lazy"
                      class="my-1 block max-h-72 max-w-full rounded-lg border border-border object-contain"
                      @error="markMediaFailed(part.value)"
                    />
                    <div v-else class="my-1 flex max-w-full items-center gap-2 rounded-lg border border-border bg-muted px-3 py-2 text-xs leading-normal text-muted-foreground">
                      <Icon name="alert" class="size-4" />
                      <span class="min-w-0 break-all">{{ part.value }}</span>
                    </div>
                  </template>
                  <template v-else-if="part.kind === 'voice'">
                    <audio
                      v-if="!isMediaFailed(part.value)"
                      :src="mediaUrl(part.value)"
                      controls
                      preload="none"
                      class="my-1 block w-full min-w-0"
                      @error="markMediaFailed(part.value)"
                    />
                    <div v-else class="my-1 flex max-w-full items-center gap-2 rounded-lg border border-border bg-muted px-3 py-2 text-xs leading-normal text-muted-foreground">
                      <Icon name="alert" class="size-4" />
                      <span class="min-w-0 break-all">{{ part.value }}</span>
                    </div>
                  </template>
                  <div v-else-if="message.role === 'assistant'" class="markdown min-w-0 break-words" data-zoomable-images v-html="renderMarkdown(part.value)"></div>
                  <div v-else class="min-w-0 whitespace-pre-wrap break-words">{{ part.value }}</div>
                </template>
                <div v-if="message.images && message.images.length" class="mt-1 flex flex-wrap gap-1.5">
                  <img v-for="(src, imageIndex) in message.images" :key="imageIndex" :src="src" alt="图片" data-zoomable-image class="size-20 cursor-zoom-in rounded-md border border-border object-cover" />
                </div>
              </div>
            </div>
            <span v-if="formatTime(message.ts)" class="mt-1 px-1 text-[11px] leading-none tabular-nums text-muted-foreground">{{ formatTime(message.ts) }}</span>
          </div>

          <div v-if="stream" class="flex min-w-0 flex-col items-start">
            <details v-if="streamReasoning" class="mb-1.5 min-w-0 max-w-[85%] rounded-lg border border-border bg-muted/60 px-3 py-2 lg:max-w-[75%]">
              <summary class="cursor-pointer select-none text-xs font-medium text-muted-foreground">思考过程</summary>
              <div class="mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">{{ streamReasoning }}</div>
            </details>
            <div class="min-w-0 max-w-[85%] rounded-2xl rounded-bl-sm border border-border bg-card px-4 py-2.5 text-sm leading-relaxed text-card-foreground lg:max-w-[75%]">
              <div v-if="streamText" class="flex min-w-0 flex-col gap-1.5">
                <template v-for="(part, partIndex) in messageParts(streamText)" :key="partIndex">
                  <template v-if="part.kind === 'img'">
                    <img
                      v-if="!isMediaFailed(part.value)"
                      :src="mediaUrl(part.value)"
                      alt="图片"
                      loading="lazy"
                      class="my-1 block max-h-72 max-w-full rounded-lg border border-border object-contain"
                      @error="markMediaFailed(part.value)"
                    />
                    <div v-else class="my-1 flex max-w-full items-center gap-2 rounded-lg border border-border bg-muted px-3 py-2 text-xs leading-normal text-muted-foreground">
                      <Icon name="alert" class="size-4" />
                      <span class="min-w-0 break-all">{{ part.value }}</span>
                    </div>
                  </template>
                  <template v-else-if="part.kind === 'voice'">
                    <audio
                      v-if="!isMediaFailed(part.value)"
                      :src="mediaUrl(part.value)"
                      controls
                      preload="none"
                      class="my-1 block w-full min-w-0"
                      @error="markMediaFailed(part.value)"
                    />
                    <div v-else class="my-1 flex max-w-full items-center gap-2 rounded-lg border border-border bg-muted px-3 py-2 text-xs leading-normal text-muted-foreground">
                      <Icon name="alert" class="size-4" />
                      <span class="min-w-0 break-all">{{ part.value }}</span>
                    </div>
                  </template>
                  <div v-else class="markdown min-w-0 break-words" data-zoomable-images v-html="renderMarkdown(part.value)"></div>
                </template>
              </div>
              <p v-else class="animate-pulse text-xs text-muted-foreground">正在思考…</p>
            </div>
          </div>
          <div v-else-if="busy" class="flex min-w-0 flex-col items-start">
            <div class="max-w-[85%] rounded-2xl rounded-bl-sm border border-border bg-card px-4 py-2.5 text-xs leading-relaxed text-muted-foreground lg:max-w-[75%]">
              <span class="animate-pulse">正在思考…</span>
            </div>
          </div>
        </div>

        <div v-else-if="loadingHistory" class="m-auto flex shrink-0 flex-col items-center gap-2 px-4 py-10 text-center">
          <span class="grid size-11 place-items-center rounded-lg bg-muted text-muted-foreground">
            <Icon name="chat" class="size-5" />
          </span>
          <p class="text-sm font-semibold">正在加载会话历史…</p>
        </div>

        <div v-else-if="loadError" class="m-auto flex shrink-0 flex-col items-center gap-2 px-4 py-10 text-center text-xs text-muted-foreground">
          <Icon name="alert" class="size-5" />
          <p>会话历史未能加载，请点击上方「重试」。</p>
        </div>

        <div v-else class="m-auto flex shrink-0 flex-col items-center gap-2 px-4 py-10 text-center">
          <span class="grid size-11 place-items-center rounded-lg bg-muted text-muted-foreground">
            <Icon name="chat" class="size-5" />
          </span>
          <p class="text-sm font-semibold">{{ sessionId ? "还没有消息" : "还没有会话" }}</p>
          <p class="max-w-[40ch] text-xs leading-relaxed text-muted-foreground">
            {{ sessionId ? "在下方输入框写下第一句话，Enter 发送，Shift+Enter 换行。" : "点击右上角「新会话」创建会话后即可开始对话。" }}
          </p>
        </div>
      </div>

      <div class="shrink-0 border-t border-border bg-card px-4 py-3 sm:px-5">
        <p v-if="turnError" role="alert" class="mb-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive break-all">{{ turnError }}</p>
        <p v-if="hint" role="status" class="mb-2 rounded-lg border border-border bg-muted px-3 py-2 text-xs leading-relaxed text-muted-foreground break-all">{{ hint }}</p>
        <p v-if="attachError" role="alert" class="mb-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive break-all">{{ attachError }}</p>

        <!-- 未送达或断线待确认的补充：按会话隔离并持久化，不覆盖已有草稿 -->
        <div
          v-if="currentUnsentAppends.length"
          class="mb-2 flex flex-col gap-1.5 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-xs leading-relaxed text-warning"
          role="region"
          aria-label="未送达的补充"
        >
          <p v-if="nudgeSaveFailed" role="alert">待确认补充未能写入浏览器会话缓存，刷新前请处理。</p>
          <div
            v-for="item in currentUnsentAppends"
            :key="item.messageId"
            class="flex flex-wrap items-center justify-between gap-2"
          >
            <span class="min-w-0 flex-1 break-all">
              {{ item.status === "unknown" ? "这条补充尚未确认是否送达：" : "有一句补充没送进去：" }}{{ item.text }}
            </span>
            <span class="flex shrink-0 items-center gap-2">
              <Button variant="outline" size="sm" @click="restoreUnsentAppend(item)">放回输入框</Button>
              <Button variant="ghost" size="sm" @click="discardUnsentAppend(item)">丢弃</Button>
            </span>
          </div>
        </div>

        <!-- 待确认附件：断线或未确认轮次的图片与配文，可恢复或丢弃 -->
        <div
          v-if="currentPendingRounds.length"
          class="mb-2 flex flex-col gap-2 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-xs leading-relaxed text-warning"
          role="region"
          aria-label="待确认附件"
        >
          <p v-if="pendingSaveFailed" role="alert">待确认附件未能保存，刷新前请处理。</p>
          <p v-if="pendingDiscardError" role="alert">{{ pendingDiscardError }}</p>
          <div
            v-for="entry in currentPendingRounds"
            :key="entry.clientId || String(entry.at)"
            class="flex flex-col gap-1.5"
          >
            <p>
              {{
                entry.images.length
                  ? '上次那一轮的 ' + entry.images.length + ' 张图还没确认'
                  : entry.text
                    ? '上次那一轮还剩一段配文可恢复'
                    : '上次那一轮的附件没确认，去历史里看看'
              }}{{ entry.images.length || entry.text ? '，点下面「恢复」或「丢弃」。' : '' }}
            </p>
            <p v-if="entry.imagesDegraded" class="text-[11px]">
              {{ entry.images.length ? '这一轮的图只在当前页面有效，刷新后无法恢复' : '这一轮的图未能保存，刷新后无法恢复' }}
            </p>
            <div v-if="entry.images.length" class="flex flex-wrap gap-1.5">
              <img
                v-for="img in entry.images"
                :key="img.id"
                :src="img.dataUrl"
                :alt="img.name || '待确认图片'"
                data-zoomable-image
                class="size-12 cursor-zoom-in rounded-md border border-border object-cover"
              />
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <Button v-if="entry.images.length || entry.text" variant="outline" size="sm" @click="restorePendingRound(entry)">恢复</Button>
              <Button variant="ghost" size="sm" @click="discardPendingRound(entry)">丢弃</Button>
            </div>
          </div>
        </div>

        <div v-if="attachments.length" class="mb-2 flex flex-wrap gap-2">
          <div v-for="att in attachments" :key="att.id" class="relative size-16 overflow-hidden rounded-lg border border-border bg-muted">
            <img :src="att.dataUrl" :alt="att.name" data-zoomable-image class="size-full cursor-zoom-in object-cover" />
            <button
              type="button"
              data-hit="compact"
              class="absolute right-0.5 top-0.5 grid size-5 place-items-center rounded-full bg-destructive text-destructive-foreground transition-opacity before:absolute before:left-1/2 before:top-1/2 before:size-11 before:-translate-x-1/2 before:-translate-y-1/2 before:content-[''] hover:opacity-90"
              :aria-label="'移除图片 ' + att.name"
              @click="removeAttachment(att.id)"
            >
              <Icon name="plus" class="size-3 rotate-45" />
            </button>
            <span class="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-foreground/70 px-1 text-[10px] leading-4 text-background">{{ att.name }}</span>
          </div>
        </div>

        <input :ref="setFileInput" type="file" class="hidden" accept="image/png,image/jpeg,image/webp" multiple @change="onFileInputChange" />

        <div
          class="rounded-lg transition-shadow"
          :class="dragActive ? 'ring-2 ring-ring ring-offset-2 ring-offset-card' : ''"
          @keydown="onComposerKeydown"
          @paste="onComposerPaste"
          @dragenter.prevent="onDragEnter"
          @dragover.prevent="onDragOver"
          @dragleave.prevent="onDragLeave"
          @drop.prevent="onDrop"
        >
          <Textarea
            v-model="composer"
            :rows="3"
            class="resize-none"
            :placeholder="composerPlaceholder"
          />
        </div>
        <div class="mt-2 flex flex-wrap items-center justify-between gap-2">
          <div class="flex min-w-0 items-center gap-2 text-[11px] leading-normal text-muted-foreground">
            <i :class="connectionDotClass" class="size-1.5 shrink-0 rounded-full" aria-hidden="true" />
            <span class="min-w-0 truncate">{{ connectionLabel }}</span>
            <span class="hidden shrink-0 sm:inline">{{ enterHint }}</span>
          </div>
          <div class="flex shrink-0 items-center gap-2">
            <Button variant="outline" size="sm" :disabled="!canAttach" @click="openFilePicker">
              <Icon name="plus" />图片
            </Button>
            <Button size="sm" :disabled="appendMode ? !canAppend : !canSend" @click="appendMode ? sendAppend() : send()">
              <Icon name="chevron-down" class="-rotate-90" />{{ appendMode ? "补充本轮" : "发送" }}
            </Button>
            <Button v-if="busy" variant="destructive" size="sm" @click="requestStop">停止</Button>
          </div>
        </div>
      </div>
    </section>
    <Teleport to="body">
      <div
        v-if="imagePreviewSrc"
        class="image-zoom fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-label="图片预览"
        @click.self="closeImagePreview"
      >
        <img :src="imagePreviewSrc" alt="图片预览" class="max-h-[88vh] max-w-[92vw] rounded-lg object-contain shadow-2xl" />
        <button
          type="button"
          aria-label="关闭图片预览"
          class="absolute right-3 top-3 grid size-9 place-items-center rounded-full bg-black/60 text-white hover:bg-black/80"
          @click="closeImagePreview"
        >
          <Icon name="plus" class="size-5 rotate-45" />
        </button>
      </div>
    </Teleport>
  </div>
</template>
