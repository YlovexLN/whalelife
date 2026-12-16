<script setup vapor lang="ts">
/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import PageHeader from '@/components/layout/PageHeader.vue'
import Badge from '@/components/ui/Badge.vue'
import Button from '@/components/ui/Button.vue'
import Icon from '@/components/ui/Icon.vue'
import Select from '@/components/ui/Select.vue'
import Textarea from '@/components/ui/Textarea.vue'
import { api, post } from '@/lib/api'

// 协议字段以 core/web.ts（/api/session、/api/session/list、/api/session/current、/ws/chat）
// 与 core/channel-history.ts 的 conversationRows 为准，不臆造源码中不存在的字段。
const PAGE_SIZE = 40
const DISCONNECT_NOTICE = '连接已断开，本次回复可能尚未完成。重新连接后会自动重新载入会话历史。'
const STOP_NOTICE = '当前对话协议不支持中途停止已开始的回复，请等待本轮完成。'
const READY_NOTICE = '连接尚未就绪，请稍候再发送。'

interface SessionItem { id: string; name: string; updatedAt: string }
interface HistoryRow { type?: string; role?: string; text?: string; ts?: string; id?: string }
interface HistoryPage {
  items?: HistoryRow[]
  total?: number
  start?: number
  end?: number
  hasMore?: boolean
}
interface ChatMessage { key: string; role: "user" | "assistant"; text: string; ts: string; reasoning?: string }
interface ReasoningRound { number: number; text: string; visible: boolean }
interface StreamState { sessionId: string; turn: string; text: string; rounds: ReasoningRound[]; clientMessageId: string }
interface PendingSend { clientMessageId: string; text: string; sessionId: string }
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
// 规范 6.1：对话页要占满剩余视口高度且不出现双滚动条。先给一个近似值，挂载后按实际页头/顶栏高度测量。
const panelHeight = ref("calc(100dvh - 11rem)")

// 非响应式的连接与 DOM 句柄，放在 setup 作用域内，每个实例各自独立。
let socket: WebSocket | null = null
let disposed = false
let reconnectAttempt = 0
let reconnectTimer: ReturnType<typeof setTimeout> | undefined
let historySeq = 0
let rafId = 0
let needsResync = false
let scrollArmed = false
let rootEl: HTMLElement | null = null
let panelEl: HTMLElement | null = null
let scrollEl: HTMLElement | null = null
let resizeObserver: ResizeObserver | undefined

const busy = computed(() => pendingSend.value !== null || stream.value !== null)
const streamText = computed(() => stream.value?.text ?? "")
const streamReasoning = computed(() => (stream.value ? reasoningText(stream.value.rounds) : ""))
const panelStyle = computed(() => ({ height: panelHeight.value }))
const sessionOptions = computed<SessionItem[]>(() => {
  const items = sessions.value
  const current = sessionId.value
  if (!current || items.some((item) => item.id === current)) return items
  return [{ id: current, name: current, updatedAt: "" }, ...items]
})
const canSend = computed(() =>
  composer.value.trim().length > 0 &&
  !busy.value &&
  !switching.value &&
  !loadingHistory.value &&
  connection.value === "open" &&
  sessionId.value !== "",
)
const composerPlaceholder = computed(() =>
  connection.value === "open" ? "输入消息…" : "正在连接对话服务…",
)
const connectionLabel = computed(() => {
  if (connection.value === "open") return "已连接"
  if (connection.value === "connecting") return "正在连接对话服务…"
  return "连接已断开，正在重连…"
})
const connectionDotClass = computed(() =>
  connection.value === "open" ? "bg-success" : connection.value === "connecting" ? "bg-warning" : "bg-destructive",
)
const errorBanner = computed(() => loadError.value || actionError.value)

function asElement(value: unknown) {
  return value instanceof HTMLElement ? value : null
}
function setRootEl(value: unknown) { rootEl = asElement(value) }
function setPanelEl(value: unknown) { panelEl = asElement(value) }
function setScrollEl(value: unknown) { scrollEl = asElement(value) }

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
  messages.value = rows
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

function handleSocketMessage(data: any) {
  if (data.type === "started") {
    if (stream.value) stream.value.turn = typeof data.turn === "string" ? data.turn : ""
    return
  }
  if (data.type === "context") {
    // core/channels.ts：排队时 onContext({ queued: true })；人格变化时带 contextReset。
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
  if (data.type === "done") {
    finishTurn(data)
    return
  }
  if (data.type === "error") {
    failTurn(data)
    return
  }
  // 其余类型（例如未发起的 append 回执）忽略。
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
  clearTurn()
  scheduleStick()
  void refreshSessions()
}

function failTurn(data: any) {
  const pending = pendingSend.value
  const message = typeof data.error === "string" && data.error ? data.error : "发送失败"
  if (!pending) {
    turnError.value = message
    return
  }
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
    turnError.value = message + " 这条消息已经写入会话历史，不会退回输入框，请不要重复发送。"
  } else {
    // 确认真没发出去：撤掉乐观上屏的气泡，把原文放回输入框。
    messages.value = messages.value.filter((item) => item.key !== pending.clientMessageId)
    if (!composer.value.trim()) composer.value = pending.text
    else if (!composer.value.includes(pending.text)) composer.value = pending.text + "\n" + composer.value
    turnError.value = message + " 原文已放回输入框。"
  }
  clearTurn()
  scheduleStick()
}

function handleSocketClosed() {
  const pending = pendingSend.value
  if (!pending) return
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

async function bootstrap() {
  actionError.value = ""
  loadError.value = ""
  olderError.value = ""
  turnError.value = ""
  hint.value = ""
  try {
    const current = await api<{ id?: string }>("/api/session/current")
    if (disposed) return
    if (current && typeof current.id === "string" && current.id) sessionId.value = current.id
  } catch (caught: any) {
    if (!disposed) actionError.value = "无法读取当前会话：" + errorText(caught, "请求失败")
  }
  if (disposed) return
  await refreshSessions()
  if (disposed) return
  await loadHistory()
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
}

// 失败后把原生 select 的显示值拉回当前会话（modelValue 未变时不会自动回写 DOM）。
async function resetSessionSelect() {
  const keep = sessionId.value
  sessionId.value = ""
  await nextTick()
  if (!disposed) sessionId.value = keep
}

async function selectSession(nextId: string) {
  if (!nextId || nextId === sessionId.value || busy.value || switching.value) return
  switching.value = true
  actionError.value = ""
  olderError.value = ""
  turnError.value = ""
  hint.value = ""
  try {
    // POST /api/session/current { id } 会校验会话存在且未删除，并把它设为服务端当前会话（core/memory.ts currentSession）。
    const result = await post<{ id?: string }>("/api/session/current", { id: nextId })
    if (disposed) return
    const id = result && typeof result.id === "string" && result.id ? result.id : nextId
    sessionId.value = id
    stream.value = null
    messages.value = []
    paging.value = { start: 0, end: 0, total: 0, hasMore: false }
    await loadHistory()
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
  actionError.value = ""
  olderError.value = ""
  turnError.value = ""
  hint.value = ""
  try {
    // { create: true } 新建会话并设为当前会话（core/web.ts /api/session/current）。
    const result = await post<{ id?: string }>("/api/session/current", { create: true })
    if (disposed) return
    const id = result && typeof result.id === "string" ? result.id : ""
    if (!id) throw new Error("服务未返回新会话 ID")
    sessionId.value = id
    stream.value = null
    messages.value = []
    paging.value = { start: 0, end: 0, total: 0, hasMore: false }
    await refreshSessions()
    await loadHistory()
  } catch (caught: any) {
    if (!disposed) actionError.value = "新建会话失败：" + errorText(caught, "请求失败")
  } finally {
    if (!disposed) switching.value = false
  }
}

function send() {
  const text = composer.value.trim()
  if (!text || !canSend.value) return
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
  // clientMessageId 必须匹配服务端的 /^web_[A-Za-z0-9_-]{4,40}$/，否则 done 回执对不上。
  const clientMessageId = "web_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10)
  messages.value.push({ key: clientMessageId, role: "user", text, ts: new Date().toISOString() })
  composer.value = ""
  turnError.value = ""
  hint.value = ""
  pendingSend.value = { clientMessageId, text, sessionId: sid }
  stream.value = { sessionId: sid, turn: "", text: "", rounds: [], clientMessageId }
  nearBottom.value = true
  try {
    ws.send(JSON.stringify({ session: sid, expectedSession: sid, clientMessageId, text }))
  } catch (caught: any) {
    messages.value = messages.value.filter((item) => item.key !== clientMessageId)
    composer.value = text
    pendingSend.value = null
    stream.value = null
    turnError.value = "发送失败：" + errorText(caught, "连接异常") + " 原文已放回输入框。"
    return
  }
  scheduleStick()
}

function requestStop() {
  // 协议没有取消本轮的消息类型：不臆造接口，明确告知不支持。
  if (busy.value) hint.value = STOP_NOTICE
}

function onComposerKeydown(event: KeyboardEvent) {
  if (event.key !== "Enter" || event.shiftKey) return
  if (event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  if (busy.value) {
    hint.value = "上一轮回复还在进行中，请稍候。"
    return
  }
  if (canSend.value) send()
}

onMounted(() => {
  window.addEventListener("resize", onResize)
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
  <div :ref="setRootEl" class="flex min-w-0 flex-col">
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
          <Button variant="outline" size="sm" :disabled="busy || switching" @click="createSession">
            <Icon name="plus" />新会话
          </Button>
        </div>
      </template>
    </PageHeader>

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
              <div class="whitespace-pre-wrap break-words">
                <template v-for="(part, partIndex) in messageParts(message.text)" :key="partIndex">
                  <img v-if="part.kind === 'img'" :src="mediaUrl(part.value)" alt="图片" loading="lazy" class="my-1 block max-h-72 max-w-full rounded-lg border border-border object-contain" />
                  <audio v-else-if="part.kind === 'voice'" :src="mediaUrl(part.value)" controls preload="none" class="my-1 block w-full min-w-0" />
                  <span v-else>{{ part.value }}</span>
                </template>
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
              <div v-if="streamText" class="whitespace-pre-wrap break-words">
                <template v-for="(part, partIndex) in messageParts(streamText)" :key="partIndex">
                  <img v-if="part.kind === 'img'" :src="mediaUrl(part.value)" alt="图片" loading="lazy" class="my-1 block max-h-72 max-w-full rounded-lg border border-border object-contain" />
                  <audio v-else-if="part.kind === 'voice'" :src="mediaUrl(part.value)" controls preload="none" class="my-1 block w-full min-w-0" />
                  <span v-else>{{ part.value }}</span>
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
        <div @keydown="onComposerKeydown">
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
            <span class="hidden shrink-0 sm:inline">· Enter 发送，Shift+Enter 换行</span>
          </div>
          <div class="flex shrink-0 items-center gap-2">
            <Button size="sm" :disabled="!canSend" @click="send">
              <Icon name="chevron-down" class="-rotate-90" />发送
            </Button>
            <Button v-if="busy" variant="destructive" size="sm" @click="requestStop">停止</Button>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
