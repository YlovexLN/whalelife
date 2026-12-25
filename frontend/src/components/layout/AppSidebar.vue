<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed } from 'vue'
import Icon from '@/components/ui/Icon.vue'
import ThemeToggle from './ThemeToggle.vue'
import { navigation, navigate, routeId, pluginHash } from '@/lib/router'
import { cn } from '@/lib/utils'
import { requestConsoleSwitch } from '@/lib/console-switch'
import { sharedConsoleSwitch } from '@/lib/console-switch-state'
import { hasUnsentDrafts, NUDGE_STORAGE_KEY, pendingNudgesAtRisk, PENDING_SHARED_KEY, pendingRoundsAtRisk, sessionNudgesMemory, sessionPendingMemory } from '@/lib/chat-drafts'
import { sharedPersonaCreateDraft, sharedPersonaDrafts } from '@/lib/persona-drafts'

const props = withDefaults(defineProps<{ open?: boolean; status?: any }>(), { open: false, status: null })
const emit = defineEmits<{ (event: "close"): void }>()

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
  if (requestConsoleSwitch(sharedConsoleSwitch, '/', switchLoss)) {
    event.preventDefault()
    // 窄屏抽屉打开时先收起，避免挡住确认框之后的顶栏入口。
    emit('close')
  }
}

// 规范 4.1：桌面固定 w-[232px]，平板收窄，移动端整块抽屉。
const asideClass = computed(() =>
  cn(
    'fixed inset-y-0 left-0 z-40 flex w-[232px] flex-col overflow-y-auto border-r border-border bg-sidebar px-4 pb-5 pt-7 transition-transform duration-200 md:w-[208px] lg:w-[232px] lg:translate-x-0',
    props.open ? 'translate-x-0' : '-translate-x-full',
  ),
)

const modelCount = computed(() => {
  const models = props.status?.models
  return Array.isArray(models) ? models.length : 0
})

// 插件页面导航：只列出已注册且 navigation:true 的页面，与旧控制台一致。
// 声明了 console.groupChildren 的父插件会把子插件的页面收进父入口（见 core/ui/extensions.js extensionNavigation）。
function pluginList(): any[] {
  return (Array.isArray(props.status?.plugins) ? props.status.plugins : []).filter((plugin: any) => plugin && !plugin.builtin)
}
function belongs(id: string, parent: string) {
  return id === parent || id.startsWith(parent + "/")
}
function pluginGroupFor(id: string): any | null {
  return (
    pluginList()
      .filter((plugin: any) => plugin?.console?.groupChildren === true && typeof plugin.id === "string" && belongs(id, plugin.id))
      .sort((a: any, b: any) => String(a.id).length - String(b.id).length)[0] ?? null
  )
}
// 当前打开的子插件页面也归到父入口高亮（与旧控制台 extensionActiveKey 一致）。
function activeGroupId(): string {
  const current = pluginHash.value
  if (!current) return ""
  if (current.kind === "plugin") return pluginGroupFor(current.value)?.id ?? current.value
  if (current.kind === "extension") {
    const pages = Array.isArray(props.status?.pluginPages) ? props.status.pluginPages : []
    const entry = pages.find((page: any) => page?.path === current.value)
    const owner = entry?.owner || pluginList().filter((p: any) => typeof p.id === "string" && current.value.startsWith("/plugins/" + p.id + "/")).sort((a: any, b: any) => b.id.length - a.id.length)[0]?.id || ""
    return owner ? pluginGroupFor(owner)?.id ?? "" : ""
  }
  return ""
}
const pluginPages = computed<any[]>(() => {
  const pages = props.status?.pluginPages
  if (!Array.isArray(pages)) return []
  const active = new Set(pluginList().filter((plugin: any) => plugin.status === "active").map((plugin: any) => plugin.id))
  const activeGroup = activeGroupId()
  const seen = new Set<string>()
  const rows: any[] = []
  for (const page of pages) {
    if (!page || page.navigation !== true || !active.has(page.owner)) continue
    const root = pluginGroupFor(page.owner)
    const key = root ? "plugin:" + root.id : "extension:" + page.path
    if (seen.has(key)) continue
    seen.add(key)
    rows.push({
      key,
      href: root ? "#plugin:" + encodeURIComponent(root.id) : pageHref(page.path),
      title: (root && (root.name || root.id)) || page.title || page.path,
      active: root ? (pluginHash.value?.kind === "plugin" && pluginHash.value.value === root.id) || activeGroup === root.id : pluginHash.value?.kind === "extension" && pluginHash.value.value === page.path,
    })
  }
  return rows
})

function pageHref(path: string) {
  return "#extension:" + encodeURIComponent(path)
}
</script>

<template>
  <div
    v-if="open"
    class="fixed inset-0 z-30 bg-foreground/30 backdrop-blur-[2px] lg:hidden"
    @click="emit('close')"
  />
  <aside :class="asideClass" aria-label="主要导航">
    <a href="#overview" class="mb-7 flex items-center gap-2.5 px-2" @click="navigate('overview')">
      <span class="inline-grid size-10 shrink-0 place-items-center rounded-lg bg-primary-soft text-accent-foreground">
        <svg viewBox="0 0 24 24" class="size-6" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
          <path d="M3 13c2.5 0 3.5-2 6-2s3.5 2 6 2 3.5-2 6-2v5c0 2-2.5 3.5-6 3.5h-6C5.5 19.5 3 18 3 16z" stroke-linejoin="round" />
          <path d="M8 11V8M12 11V7M16 11V8" stroke-linecap="round" />
        </svg>
      </span>
      <span class="flex min-w-0 flex-col">
        <span class="text-[17px] font-semibold leading-tight tracking-tight">WhaleLife</span>
        <span class="text-[10px] leading-none tracking-[0.08em] text-muted-foreground">鲸鲸的工作空间</span>
      </span>
    </a>

    <template v-for="group in navigation">
      <p class="px-3 pb-1.5 pt-3 text-[11px] font-semibold uppercase leading-4 tracking-wider text-muted-foreground">
        {{ group.label }}
      </p>
      <nav class="grid gap-1" :aria-label="group.label + '导航'">
        <a
          v-for="item in group.items"
          :key="item.id"
          :href="'#' + item.id"
          :aria-current="routeId === item.id ? 'page' : undefined"
          :class="cn('flex min-w-0 items-center gap-3 rounded-lg px-3 py-2.5 text-[13px] transition-colors', routeId === item.id ? 'bg-primary-soft font-semibold text-accent-foreground' : 'font-normal text-muted-foreground hover:bg-accent hover:text-accent-foreground')"
          @click="navigate(item.id); emit('close')"
        >
          <Icon :name="item.icon" class="size-[18px]" />
          <span class="truncate">{{ item.label }}</span>
          <span
            v-if="item.id === 'models' && modelCount > 0"
            class="ml-auto rounded-md bg-secondary px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-secondary-foreground"
          >{{ modelCount }}</span>
        </a>
      </nav>
    </template>

    <template v-if="pluginPages.length">
      <p class="px-3 pb-1.5 pt-3 text-[11px] font-semibold uppercase leading-4 tracking-wider text-muted-foreground">
        插件页面
      </p>
      <nav class="grid gap-1" aria-label="插件页面导航">
        <a
          v-for="page in pluginPages"
          :key="page.key"
          :href="page.href"
          :aria-current="page.active ? 'page' : undefined"
          :class="cn('flex min-w-0 items-center gap-3 rounded-lg px-3 py-2.5 text-[13px] transition-colors', page.active ? 'bg-primary-soft font-semibold text-accent-foreground' : 'font-normal text-muted-foreground hover:bg-accent hover:text-accent-foreground')"
          @click="emit('close')"
        >
          <Icon name="puzzle" class="size-[18px]" />
          <span class="truncate">{{ page.title }}</span>
        </a>
      </nav>
    </template>

    <div class="mt-auto flex flex-col gap-3 border-t border-border pt-4">
      <a
        id="switch-legacy-console-sidebar"
        href="/"
        @click="switchLegacy"
        class="flex items-center gap-2 rounded-lg px-2 py-2 text-[12px] text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
      >返回旧版控制台</a>
      <ThemeToggle />
      <div class="flex items-center gap-2.5 px-1 text-[11px] leading-none text-muted-foreground">
        <span class="size-1.5 shrink-0 rounded-full bg-success" />
        <span class="flex min-w-0 flex-col gap-1">
          <span class="truncate">本地工作空间</span>
          <span class="truncate text-[10px]">WhaleLife · 控制台</span>
        </span>
        <Icon name="lock" class="ml-auto size-3.5" />
      </div>
    </div>
  </aside>
</template>
