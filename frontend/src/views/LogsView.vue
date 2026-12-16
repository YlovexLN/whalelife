<script setup vapor lang="ts">
/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import PageHeader from '@/components/layout/PageHeader.vue'
import Alert from '@/components/ui/Alert.vue'
import Badge from '@/components/ui/Badge.vue'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import CardContent from '@/components/ui/CardContent.vue'
import ConfirmBar from '@/components/ui/ConfirmBar.vue'
import Icon from '@/components/ui/Icon.vue'
import Input from '@/components/ui/Input.vue'
import Switch from '@/components/ui/Switch.vue'

// 协议以 core/web.ts 的 /ws/logs（约 842-877 行）为准：连接后先把 logger.lines 的历史逐条
// 回放，随后每条新日志推送 { type: "log", line }；客户端缓冲超过 1MiB 时服务端会主动断开。
// 鉴权只靠同源 Cookie，地址固定为当前主机的 /ws/logs。

const MAX_LINES = 2000
const BASE_DELAY = 1000
const MAX_DELAY = 10000
const STICK_THRESHOLD = 48
const LOG_BOX_ID = "whalelife-log-box"

type ConnectionState = "connecting" | "open" | "closed"

const lines = ref<string[]>([])
const shown = ref<string[]>([])
const filter = ref("")
const autoRefresh = ref(true)
const connection = ref<ConnectionState>("connecting")
const everConnected = ref(false)
const failedAttempts = ref(0)
const clearConfirm = ref(false)
const stick = ref(true)

// 去重状态不参与渲染：seen 记录「行内容 -> 当前列表里的份数」，seenThisConnection 记录
// 「行内容 -> 本次连接已收到的序号」。服务端每次连接都重发整段历史，用序号比对即可只
// 保留本地没有的新行，断线期间漏掉的行也会在回放时补回来。
const seen = new Map<string, number>()
let seenThisConnection = new Map<string, number>()
let socket: WebSocket | null = null
let disposed = false
let reconnectTimer: ReturnType<typeof setTimeout> | undefined
let flushRaf = 0
let pending: string[] = []

const filtered = computed(() => {
  const keyword = filter.value.trim().toLowerCase()
  if (!keyword) return shown.value
  return shown.value.filter((line) => line.toLowerCase().includes(keyword))
})
const pausedCount = computed(() => Math.max(lines.value.length - shown.value.length, 0))
const connectionLabel = computed(() => {
  if (connection.value === "open") return "已连接"
  if (connection.value === "connecting") return everConnected.value ? "重连中" : "正在连接"
  return "已断开"
})
const connectionVariant = computed<"success" | "warning" | "destructive">(() => {
  if (connection.value === "open") return "success"
  if (connection.value === "connecting") return "warning"
  return "destructive"
})
const connectionDot = computed(() => {
  if (connection.value === "open") return "bg-success"
  if (connection.value === "connecting") return "bg-warning"
  return "bg-destructive"
})
const emptyText = computed(() => {
  if (shown.value.length) return "没有匹配该关键字的日志。"
  if (lines.value.length) return "已暂停追加，点击「继续」查看缓存的日志。"
  return "暂无日志，等待主干写入…"
})
const streamError = computed(() => {
  if (connection.value === "open" || failedAttempts.value < 2) return ""
  return "日志实时流连接失败（后端不可用或未通过鉴权），正在按 1 秒到 10 秒退避自动重连；本地已缓存的日志仍可查看。"
})

function logBox(): HTMLElement | null {
  return document.getElementById(LOG_BOX_ID)
}

function scrollToBottom(force = false) {
  if (!force && !stick.value) return
  const box = logBox()
  if (box) box.scrollTop = box.scrollHeight
}

function onScroll() {
  const box = logBox()
  if (!box) return
  stick.value = box.scrollHeight - box.scrollTop - box.clientHeight <= STICK_THRESHOLD
}

function jumpToBottom() {
  stick.value = true
  scrollToBottom(true)
}

function acceptLine(line: string) {
  const occurrence = (seenThisConnection.get(line) ?? 0) + 1
  seenThisConnection.set(line, occurrence)
  const kept = seen.get(line) ?? 0
  if (occurrence <= kept) return false
  seen.set(line, occurrence)
  return true
}

function trimBuffer(target: string[], tracked: boolean) {
  const removed = target.splice(0, target.length - MAX_LINES)
  if (!tracked) return
  for (const line of removed) {
    const count = seen.get(line) ?? 0
    if (count <= 1) seen.delete(line)
    else seen.set(line, count - 1)
  }
}

function appendLine(line: string) {
  lines.value.push(line)
  if (lines.value.length > MAX_LINES) trimBuffer(lines.value, true)
  if (!autoRefresh.value) return
  shown.value.push(line)
  if (shown.value.length > MAX_LINES) trimBuffer(shown.value, false)
}

function flushPending() {
  flushRaf = 0
  if (disposed || !pending.length) return
  const batch = pending
  pending = []
  for (const line of batch) appendLine(line)
  void nextTick(() => {
    if (!disposed) scrollToBottom()
  })
}

function scheduleFlush() {
  if (disposed || flushRaf) return
  flushRaf = requestAnimationFrame(flushPending)
}

function scheduleReconnect() {
  if (disposed || reconnectTimer !== undefined) return
  const delay = Math.min(BASE_DELAY * 2 ** Math.max(failedAttempts.value - 1, 0), MAX_DELAY)
  reconnectTimer = setTimeout(() => {
    reconnectTimer = undefined
    connect()
  }, delay)
}

function connect() {
  if (disposed) return
  connection.value = "connecting"
  seenThisConnection = new Map()
  const scheme = location.protocol === "https:" ? "wss:" : "ws:"
  let ws: WebSocket
  try {
    ws = new WebSocket(scheme + "//" + location.host + "/ws/logs")
  } catch {
    connection.value = "closed"
    failedAttempts.value += 1
    scheduleReconnect()
    return
  }
  socket = ws
  ws.onopen = () => {
    if (disposed || socket !== ws) return
    connection.value = "open"
    everConnected.value = true
    failedAttempts.value = 0
  }
  ws.onmessage = (event) => {
    if (disposed || socket !== ws) return
    let data: any
    try {
      data = JSON.parse(String(event.data))
    } catch {
      return
    }
    if (!data || typeof data !== "object" || data.type !== "log") return
    if (typeof data.line !== "string" || !data.line) return
    if (!acceptLine(data.line)) return
    pending.push(data.line)
    scheduleFlush()
  }
  ws.onerror = () => {
    // 浏览器随后会触发 onclose，连接状态与重连统一在那里处理。
  }
  ws.onclose = () => {
    if (socket !== ws) return
    socket = null
    connection.value = "closed"
    failedAttempts.value += 1
    scheduleReconnect()
  }
}

function setAutoRefresh(value: boolean) {
  autoRefresh.value = value
  if (!value) return
  // 重新打开：把暂停期间缓存的日志一次性补齐并滚到底。
  shown.value = lines.value.slice()
  stick.value = true
  void nextTick(() => {
    if (!disposed) scrollToBottom(true)
  })
}

function clearView() {
  lines.value = []
  shown.value = []
  pending = []
  clearConfirm.value = false
  stick.value = true
  // 故意保留 seen：重连时服务端会重发历史，保留份数才能让已清空的行继续被判重丢弃。
}

function onFilterChange() {
  void nextTick(() => {
    if (!disposed) scrollToBottom(true)
  })
}

onMounted(() => {
  connect()
})

onUnmounted(() => {
  disposed = true
  if (reconnectTimer !== undefined) {
    clearTimeout(reconnectTimer)
    reconnectTimer = undefined
  }
  if (flushRaf) {
    cancelAnimationFrame(flushRaf)
    flushRaf = 0
  }
  pending = []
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
      // 关闭时的异常忽略
    }
  }
})
</script>

<template>
  <PageHeader
    eyebrow="管理"
    title="运行日志"
    description="主干与插件的运行记录通过 /ws/logs 实时推送；断线后按 1 秒到 10 秒退避自动重连。"
  >
    <template #actions>
      <Badge :variant="connectionVariant">
        <i :class="connectionDot" class="size-1.5 shrink-0 rounded-full" aria-hidden="true" />
        {{ connectionLabel }}
      </Badge>
      <Badge v-if="pausedCount" variant="warning" class="tabular-nums">暂停中 · 缓存 {{ pausedCount }} 条</Badge>
      <Badge variant="secondary" class="tabular-nums">{{ filtered.length }} / {{ shown.length }} 行</Badge>
      <Button variant="outline" size="sm" @click="setAutoRefresh(!autoRefresh)">
        {{ autoRefresh ? "暂停" : "继续" }}
      </Button>
      <Button variant="outline" size="sm" :disabled="!lines.length" @click="clearConfirm = true">清空显示</Button>
    </template>
  </PageHeader>

  <Card>
    <CardContent class="flex flex-col gap-3 pt-5">
      <div class="flex flex-wrap items-center gap-3">
        <div class="min-w-[200px] flex-1">
          <Input
            v-model="filter"
            type="search"
            placeholder="筛选日志关键字…"
            class="h-8 text-xs"
            @update:model-value="onFilterChange"
          />
        </div>
        <label class="flex shrink-0 cursor-pointer items-center gap-2 text-xs text-muted-foreground">
          <Switch :model-value="autoRefresh" @update:model-value="setAutoRefresh" />
          <span>自动刷新</span>
        </label>
      </div>

      <p class="text-[11px] leading-normal text-muted-foreground">
        关闭自动刷新后暂停追加但继续在后台缓存，重新打开会补齐并滚到底；本地最多保留最近 2000 行。
      </p>

      <ConfirmBar
        v-if="clearConfirm"
        message="清空只影响当前页面的本地显示，不会删除服务端日志文件或磁盘日志。确定清空？"
        confirm-label="清空显示"
        cancel-label="取消"
        @confirm="clearView"
        @cancel="clearConfirm = false"
      />

      <Alert v-if="streamError" tone="danger" role="alert" class="break-all">{{ streamError }}</Alert>

      <div class="relative">
        <div
          :id="LOG_BOX_ID"
          class="max-h-[60vh] min-h-[240px] overflow-auto overscroll-contain rounded-lg border border-border bg-muted/50 p-3 font-mono text-[11px] leading-relaxed text-foreground"
          role="log"
          tabindex="0"
          aria-label="运行日志"
          @scroll="onScroll"
        >
          <p v-if="!filtered.length" class="text-muted-foreground">{{ emptyText }}</p>
          <p v-for="(line, index) in filtered" :key="index" class="whitespace-pre-wrap break-all tabular-nums">
            {{ line }}
          </p>
        </div>
        <Button
          v-if="!stick && filtered.length"
          variant="secondary"
          size="sm"
          class="absolute bottom-3 right-3 shadow-sm"
          @click="jumpToBottom"
        >
          <Icon name="chevron-down" />回到底部
        </Button>
      </div>
    </CardContent>
  </Card>
</template>
