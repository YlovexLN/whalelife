<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed } from 'vue'
import Icon from '@/components/ui/Icon.vue'
import ThemeToggle from './ThemeToggle.vue'
import { route } from '@/lib/router'
import { requestConsoleSwitch } from '@/lib/console-switch'
import { sharedConsoleSwitch } from '@/lib/console-switch-state'
import { hasUnsentDrafts, NUDGE_STORAGE_KEY, pendingNudgesAtRisk, PENDING_SHARED_KEY, pendingRoundsAtRisk, sessionNudgesMemory, sessionPendingMemory } from '@/lib/chat-drafts'
import { sharedPersonaCreateDraft, sharedPersonaDrafts } from '@/lib/persona-drafts'

const props = withDefaults(defineProps<{ status?: any; degraded?: string }>(), {
  status: null,
  degraded: "",
})
const emit = defineEmits<{ (event: "toggle-sidebar"): void; (event: "refresh"): void }>()

const online = computed(() => props.status?.core === "running")
const connectionText = computed(() => {
  if (online.value) return "核心已连接"
  return props.degraded ? "离线预览" : "连接中…"
})

// 换版会丢什么：未发送的配文/图片（含纯图）、只在本页面的待确认附件或补充、未保存人格修改、未创建的新建草稿。
function switchLoss() {
  let stored: string | null = null
  let storedNudges: string | null = null
  try {
    stored = window.sessionStorage.getItem(PENDING_SHARED_KEY)
    storedNudges = window.sessionStorage.getItem(NUDGE_STORAGE_KEY)
  } catch {
    stored = null
  }
  const cd = sharedPersonaCreateDraft
  const hasCreate = cd.name.trim() !== '' || cd.model !== '' || cd.prompt.trim() !== ''
  return {
    chat: hasUnsentDrafts(),
    pending: pendingRoundsAtRisk(sessionPendingMemory.state, stored),
    persona: sharedPersonaDrafts.size > 0,
    nudge: pendingNudgesAtRisk(sessionNudgesMemory.list, storedNudges),
    create: hasCreate,
  }
}

// 有会丢失的内容时先明确提示并允许取消；没有内容则按默认链接直接跳转。
function switchLegacy(event: MouseEvent) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  if (requestConsoleSwitch(sharedConsoleSwitch, '/', switchLoss)) event.preventDefault()
}
</script>

<template>
  <header
    class="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-border bg-card/85 px-4 backdrop-blur-md lg:h-16 lg:px-6"
  >
    <div class="flex min-w-0 items-center gap-3">
      <button
        type="button"
        data-hit="compact"
        class="relative grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground transition-colors before:absolute before:left-1/2 before:top-1/2 before:size-11 before:-translate-x-1/2 before:-translate-y-1/2 before:content-[''] hover:bg-accent hover:text-accent-foreground lg:hidden"
        aria-label="切换导航栏"
        @click="emit('toggle-sidebar')"
      >
        <Icon name="menu" class="size-[18px]" />
      </button>
      <nav class="flex min-w-0 items-center gap-2 text-xs text-muted-foreground" aria-label="面包屑">
        <span class="hidden shrink-0 sm:inline">工作空间</span>
        <span class="hidden shrink-0 text-border sm:inline">/</span>
        <strong class="min-w-0 truncate font-medium text-foreground">{{ route.label }}</strong>
      </nav>
    </div>

    <div class="flex shrink-0 items-center gap-2">
      <span class="hidden items-center gap-1.5 text-[11px] text-muted-foreground md:flex">
        <i :class="online ? 'bg-success' : 'bg-warning'" class="size-1.5 rounded-full" />
        {{ connectionText }}
      </span>
      <a
        id="switch-legacy-console"
        href="/"
        aria-label="切回旧版控制台"
        title="切回旧版控制台"
        @click="switchLegacy"
        class="inline-flex h-8 shrink-0 items-center rounded-lg border border-border px-2.5 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
      >旧版控制台</a>
      <button
        type="button"
        data-hit="compact"
        class="relative grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground transition-colors before:absolute before:left-1/2 before:top-1/2 before:size-11 before:-translate-x-1/2 before:-translate-y-1/2 before:content-[''] hover:bg-accent hover:text-accent-foreground"
        aria-label="刷新状态"
        title="刷新状态"
        @click="emit('refresh')"
      >
        <Icon name="refresh" />
      </button>
      <div class="lg:hidden">
        <ThemeToggle />
      </div>
      <span
        class="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-[12px] font-medium text-accent-foreground"
        aria-hidden="true"
      >鲸</span>
    </div>
  </header>
</template>
