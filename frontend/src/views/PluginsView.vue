<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import PageHeader from '@/components/layout/PageHeader.vue'
import Badge from '@/components/ui/Badge.vue'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import CardContent from '@/components/ui/CardContent.vue'
import CardDescription from '@/components/ui/CardDescription.vue'
import CardFooter from '@/components/ui/CardFooter.vue'
import CardHeader from '@/components/ui/CardHeader.vue'
import CardTitle from '@/components/ui/CardTitle.vue'
import Icon from '@/components/ui/Icon.vue'
import Select from '@/components/ui/Select.vue'
import { api, post } from '@/lib/api'
import {
  acceptMarketResponse,
  acknowledgeMarketGrant,
  applyMarketGrant,
  marketWriteEpoch,
  noteMarketWrite,
  marketActionLabels,
  marketConflictLabels,
  marketDecisionNotice,
  markMarketGrant,
  marketplaceTab,
  marketRequestPending,
  marketRequestStatus,
  marketServerGrant,
  mergeMarketGrants,
  startMarketResponse,
  type MarketGrantDraft,
  type MarketGrantKey,
  type MarketPermissionRequest,
  type MarketPermissionView,
} from '@/lib/marketplace'
import { navigate, navigateHash } from '@/lib/router'
import PluginTimeoutsDialog from '@/components/PluginTimeoutsDialog.vue'
import PluginHibernationDialog from '@/components/PluginHibernationDialog.vue'
import PackageProgressBar from '@/components/PackageProgressBar.vue'
import { hibernationMemoryLabel, hibernationStateLabel } from '@/lib/plugin-hibernation'
import { hibernationPluginOf, refreshHibernationState, sharedHibernation } from '@/lib/hibernation-state'

type CatalogCommunityEntry = {
  id: string
  repository?: string
  icon?: string
}

type CommunityPlanEntry = {
  id: string
  action?: string
  version?: string
  installedVersion?: string
  repository?: string
}

type PluginPageEntry = {
  owner: string
  path: string
  title?: string
  name?: string
  settings?: boolean
  navigation?: boolean
}

type PluginGroup = {
  plugin: any
  grouped: boolean
  children: any[]
}

const props = withDefaults(defineProps<{ status?: any }>(), { status: null })
const emit = defineEmits<{ (event: "refresh"): void }>()

const pending = ref<string>("")
const failure = ref<string>("")
const timeoutsOpen = ref(false)
const communityCatalog = ref<CatalogCommunityEntry[]>([])
const communityPlans = ref<CommunityPlanEntry[] | null>(null)
const brokenIcons = ref<Record<string, boolean>>({})
const expandedGroups = ref<Record<string, boolean>>({})

// 与 core/ui/community-icons.js + market/assets/catalog-validation.js 保持一致：
// 只接受合法的 SHA-256 审核图标路径（assets/community-icons/<sha>.png），经同源 /api/market-icons/<sha>.png 读取。
const REVIEWED_ICON_RE = /^(?:\/?market\/)?assets\/community-icons\/([0-9a-f]{64})\.png$/
const SAFE_ICON_ORIGIN = "https://raw.githubusercontent.com"
const SAFE_ICON_PATH_RE = /^\/iinukami\/whalelife\/main\/market\/assets\/community-icons\/([0-9a-f]{64})\.png$/

function safeCommunityIconUrl(raw: unknown): string {
  if (typeof raw !== "string") return ""
  const trimmed = raw.trim()
  const rel = REVIEWED_ICON_RE.exec(trimmed)
  if (rel) return "/api/market-icons/" + rel[1] + ".png"
  try {
    const url = new URL(trimmed)
    if (url.origin === SAFE_ICON_ORIGIN && !url.search && !url.hash) {
      const match = SAFE_ICON_PATH_RE.exec(url.pathname)
      if (match) return "/api/market-icons/" + match[1] + ".png"
    }
  } catch {
    return ""
  }
  return ""
}

function repositoryKey(value: unknown): string {
  return typeof value === "string" ? value.replace(/\/$/, "").toLowerCase() : ""
}

function belongs(id: string, parent: string): boolean {
  return id === parent || id.startsWith(parent + "/")
}

// builtin 为核心服务（models/personas/web…），不提供启停，也不与用户插件混排。
const allPlugins = computed<any[]>(() => (Array.isArray(props.status?.plugins) ? props.status.plugins : []))
const plugins = computed<any[]>(() => allPlugins.value.filter((plugin) => !plugin?.builtin))
const builtins = computed<any[]>(() => allPlugins.value.filter((plugin) => plugin?.builtin))
const pages = computed<PluginPageEntry[]>(() => (Array.isArray(props.status?.pluginPages) ? props.status.pluginPages : []))

// 参考 core/ui/extensions.js：仅显式声明 console.groupChildren === true 的已存在祖先插件会收纳其子插件；
// 若 manifest 显式声明 parent 且父插件也存在，同样将其归入父插件下。
function pluginGroupOwner(id: string): any | null {
  const list = plugins.value
  const self = list.find((plugin) => plugin?.id === id)
  const declaredParentId = typeof self?.parent === "string" ? self.parent : typeof self?.parent?.id === "string" ? self.parent.id : ""
  const optedAncestor = list
    .filter((plugin) => plugin?.console?.groupChildren === true && typeof plugin.id === "string" && belongs(id, plugin.id))
    .sort((a, b) => String(a.id).length - String(b.id).length)[0] ?? null
  if (optedAncestor) return optedAncestor
  if (declaredParentId && declaredParentId !== id) {
    const parent = list.find((plugin) => plugin?.id === declaredParentId)
    if (parent) return parent
  }
  return null
}

const pluginGroups = computed<PluginGroup[]>(() => {
  const list = plugins.value
  const topLevel = list.filter((plugin) => {
    const owner = pluginGroupOwner(String(plugin?.id ?? ""))
    return !owner || owner.id === plugin.id
  })
  return topLevel.map((plugin) => {
    const id = String(plugin?.id ?? "")
    const children = list.filter((candidate) => {
      const cid = String(candidate?.id ?? "")
      if (!cid || cid === id) return false
      const owner = pluginGroupOwner(cid)
      return owner?.id === id
    })
    return {
      plugin,
      grouped: plugin?.console?.groupChildren === true || children.length > 0,
      children,
    }
  })
})

const activePluginIds = computed(() =>
  new Set(plugins.value.filter((plugin) => plugin?.status === "active").map((plugin) => String(plugin.id))),
)

function pagesForPlugin(pluginId: string): PluginPageEntry[] {
  return pages.value.filter((page) => page?.owner === pluginId && typeof page?.path === "string" && page.path.startsWith("/plugins/"))
}

function primaryPageForPlugin(plugin: any): PluginPageEntry | null {
  if (!plugin?.id) return null
  const own = pagesForPlugin(String(plugin.id))
  if (!own.length) return null
  return own.find((page) => page.settings) ?? own.find((page) => page.navigation) ?? own[0] ?? null
}

function pageHash(path: string): string {
  return "#extension:" + encodeURIComponent(path)
}

function pluginHashLink(id: string): string {
  return "#plugin:" + encodeURIComponent(id)
}

function openPage(path: string) {
  navigateHash(pageHash(path))
}

function openPluginPage(plugin: any) {
  const target = primaryPageForPlugin(plugin)
  if (target) {
    openPage(target.path)
    return
  }
  if (plugin?.id) navigateHash(pluginHashLink(String(plugin.id)))
}

function installedIconUrl(plugin: any): string {
  const id = String(plugin?.id ?? "")
  if (!id) return ""
  const entry = communityCatalog.value.find((item) => item.id === id)
  const url = entry ? safeCommunityIconUrl(entry.icon) : ""
  if (!url || brokenIcons.value[url]) return ""
  if (plugin?.repository != null) {
    return repositoryKey(plugin.repository) === repositoryKey(entry?.repository) ? url : ""
  }
  if (!communityPlans.value) return ""
  const matched = communityPlans.value.find(
    (item) =>
      item.id === id &&
      item.action === "installed" &&
      (item.installedVersion || item.version) === plugin?.version &&
      repositoryKey(item.repository) === repositoryKey(entry?.repository),
  )
  return matched ? url : ""
}

function markIconBroken(url: string) {
  if (!url || brokenIcons.value[url]) return
  brokenIcons.value = { ...brokenIcons.value, [url]: true }
}

function isGroupExpanded(id: string): boolean {
  return expandedGroups.value[id] !== false
}

function toggleGroup(id: string) {
  expandedGroups.value = { ...expandedGroups.value, [id]: !isGroupExpanded(id) }
}

async function loadCommunityIcons() {
  let entries: CatalogCommunityEntry[] = []
  try {
    const data = await api<{ community?: unknown }>("/api/market-catalog")
    if (Array.isArray(data?.community)) {
      entries = data.community.filter((item): item is CatalogCommunityEntry => !!item && typeof item === "object" && typeof (item as any).id === "string")
    }
  } catch {
    try {
      const fallback = await api<{ community?: unknown }>("/market/catalog.json")
      if (Array.isArray(fallback?.community)) {
        entries = fallback.community.filter((item): item is CatalogCommunityEntry => !!item && typeof item === "object" && typeof (item as any).id === "string")
      }
    } catch {
      return
    }
  }
  communityCatalog.value = entries
  const needsIdentity = plugins.value.some((plugin) => {
    const entry = entries.find((item) => item.id === plugin?.id)
    return !!entry && !!safeCommunityIconUrl(entry.icon) && plugin?.repository == null
  })
  if (!needsIdentity) return
  try {
    const data = await api<{ plugins?: unknown }>("/api/community-plugins")
    if (Array.isArray(data?.plugins)) {
      communityPlans.value = data.plugins.filter((item): item is CommunityPlanEntry => !!item && typeof item === "object" && typeof (item as any).id === "string")
    }
  } catch {
    // 图标为增强展示，社区目录核对失败静默降级为默认图标。
  }
}

// 与主干 runtime.ts 的状态枚举保持一致：loading / active / stopped / failed / blocked。
const stateLabels: Record<string, string> = {
  loading: "加载中",
  active: "运行中",
  stopped: "已停止",
  failed: "故障",
  blocked: "被阻止",
}

function label(plugin: any) {
  return stateLabels[String(plugin?.status ?? "unknown")] ?? "未知"
}

function tone(plugin: any) {
  const state = String(plugin?.status ?? "")
  if (state === "active") return "success"
  if (state === "failed" || state === "blocked") return "destructive"
  return "outline"
}

function canManage(plugin: any) {
  return !plugin?.builtin
}

function isEnabled(plugin: any) {
  return plugin?.enabled ?? plugin?.status === "active"
}

async function act(plugin: any, action: "start" | "stop" | "reload") {
  if (pending.value) return
  pending.value = plugin.id + ":" + action
  failure.value = ""
  try {
    await post("/api/plugin", { id: plugin.id, action })
    emit("refresh")
  } catch (caught: any) {
    failure.value = String(caught?.message ?? "操作失败")
  } finally {
    pending.value = ""
  }
}

// ---- AI 商店权限：沿用主干 /api/marketplace 的按插件授权与逐次确认流程 ----
const marketOpen = ref(false)
const marketLoading = ref(false)
const marketBusy = ref('')
const marketError = ref('')
const marketNotice = ref('')
const marketView = ref<MarketPermissionView | null>(null)
const marketDrafts = ref<Record<string, MarketGrantDraft>>({})
const marketReviewId = ref('')
const marketReview = computed<MarketPermissionRequest | null>(() => {
  if (!marketReviewId.value) return null
  return marketView.value?.requests.find((item) => item.requestId === marketReviewId.value) ?? null
})
const marketReviewPending = computed(() => !!marketReview.value && marketRequestPending(marketReview.value))

// 面板读取、保存与决定都会带回整份授权视图，响应可能乱序到达：只接受不比已应用结果更早的视图。
const marketOrder = { started: 0, applied: 0 }

/**
 * 应用一份服务端视图：未编辑字段跟随最新授权，改过未保存的字段保留并核对冲突。
 * 传入 pluginId 表示这是该插件的保存回执：再把这一行重置为服务端值（其他行的未保存选择不受影响）。
 */
function applyMarketView(view: MarketPermissionView | null, pluginId = '') {
  marketView.value = view
  const merged = mergeMarketGrants(marketDrafts.value, view)
  marketDrafts.value = pluginId ? applyMarketGrant(merged, view, pluginId) : merged
  syncMarketReview(view)
}

function marketConflictFields(pluginId: string): string[] {
  return marketConflictLabels(marketDrafts.value[pluginId])
}

function syncMarketReview(view: MarketPermissionView | null) {
  if (!marketReviewId.value) return
  const request = view?.requests.find((item) => item.requestId === marketReviewId.value)
  if (!request || !marketRequestPending(request)) marketReviewId.value = ''
}

async function refreshMarketplaceView() {
  try {
    for (;;) {
      const seq = startMarketResponse(marketOrder)
      const epoch = marketWriteEpoch(marketOrder)
      const view = await api<MarketPermissionView>('/api/marketplace')
      // 读取发出后本次保存/决定已成功写入：这份读取可能在写入前完成，也可能已读到写入后的新授权，
      // 不能只凭发起顺序丢弃或直接采用；在写入之后重新读取一次再应用，两种顺序都得到服务端最新值。
      if (marketWriteEpoch(marketOrder) !== epoch) continue
      // 更早发起、更晚返回的旧视图（例如撤销前发出的顶栏刷新）不得覆盖已应用的新授权。
      if (!acceptMarketResponse(seq, marketOrder)) return
      applyMarketView(view)
      return
    }
  } catch {
    // 保留上层错误提示，刷新失败不覆盖。
  }
}

async function loadMarketplace() {
  if (marketLoading.value) return
  marketLoading.value = true
  marketError.value = ''
  try {
    for (;;) {
      const seq = startMarketResponse(marketOrder)
      const epoch = marketWriteEpoch(marketOrder)
      const view = await api<MarketPermissionView>('/api/marketplace')
      // 同上：跨过成功写入的读取在写入之后重读，避免把写入前的旧授权或写入后的最新授权一律丢掉。
      if (marketWriteEpoch(marketOrder) !== epoch) continue
      if (!acceptMarketResponse(seq, marketOrder)) return
      applyMarketView(view)
      return
    }
  } catch (caught: any) {
    marketError.value = String(caught?.message ?? '无法读取 AI 商店权限')
  } finally {
    marketLoading.value = false
  }
}

function toggleMarketplace() {
  marketOpen.value = !marketOpen.value
  if (marketOpen.value) void loadMarketplace()
}

function marketDraftFor(pluginId: string): MarketGrantDraft {
  return (
    marketDrafts.value[pluginId] ?? {
      version: '',
      identity: '',
      install: false,
      update: false,
      dirty: { install: false, update: false },
      base: { install: false, update: false },
      conflict: { install: false, update: false },
    }
  )
}

function setMarketDraft(pluginId: string, key: MarketGrantKey, value: string) {
  marketDrafts.value = {
    ...marketDrafts.value,
    // 重新选择按当前服务端授权核对冲突基线，避免刷新后同一冲突反复出现或旧冲突残留。
    [pluginId]: markMarketGrant(marketDraftFor(pluginId), key, value, marketServerGrant(marketView.value, pluginId)),
  }
}

/** 保存成功但回执被更晚的视图超过时，重新读取当前授权并确认这次提交的字段。 */
async function reconcileAfterSave(
  pluginId: string,
  receipt: MarketPermissionView,
  submitted: { install: boolean; update: boolean },
) {
  const seq = startMarketResponse(marketOrder)
  let latest: MarketPermissionView | null = null
  try {
    latest = await api<MarketPermissionView>('/api/marketplace')
  } catch {
    // 重读失败：至少按回执确认已保存字段，不覆盖最新的用户选择。
    marketDrafts.value = acknowledgeMarketGrant(marketDrafts.value, marketView.value, receipt, pluginId, submitted)
    return
  }
  if (!acceptMarketResponse(seq, marketOrder)) {
    marketDrafts.value = acknowledgeMarketGrant(marketDrafts.value, marketView.value, receipt, pluginId, submitted)
    return
  }
  applyMarketView(latest)
  marketDrafts.value = acknowledgeMarketGrant(marketDrafts.value, latest, receipt, pluginId, submitted)
}

async function saveMarketPermission(pluginId: string) {
  const view = marketView.value
  const plugin = view?.plugins.find((item) => item.id === pluginId)
  if (!plugin || !view || !marketplaceTab || marketBusy.value) return
  if (marketConflictFields(pluginId).length) {
    marketError.value = '「' + (plugin.name || pluginId) + '」的权限已被其他窗口修改，请重新选择后再保存。'
    return
  }
  const draft = marketDraftFor(pluginId)
  const submitted = { install: draft.install, update: draft.update }
  const seq = startMarketResponse(marketOrder)
  marketBusy.value = 'save:' + pluginId
  marketError.value = ''
  marketNotice.value = ''
  try {
    const next = await post<MarketPermissionView>('/api/marketplace/settings', {
      tab: marketplaceTab,
      plugin: pluginId,
      version: plugin.version,
      install: draft.install,
      update: draft.update,
      revision: view.revision,
    })
    // 写入成功：此后到达的旧读取不能覆盖本次写入的授权。
    noteMarketWrite(marketOrder)
    if (!acceptMarketResponse(seq, marketOrder)) {
      // 保存已经写入，只是有更晚发起的读取/操作先被应用：旧回执的授权可能早于最近的读取，
      // 也可能晚于它（读取先读到了写入前的值）。重新读取一次，用服务端当前状态确认这次提交。
      await reconcileAfterSave(pluginId, next, submitted)
      marketNotice.value = '已保存「' + (plugin.name || pluginId) + '」的 AI 商店权限。'
      return
    }
    // 回填保存结果：本行重置为服务端值，其他行未编辑字段跟随最新授权、未保存选择与冲突按字段合并。
    applyMarketView(next, pluginId)
    marketNotice.value = '已保存「' + (plugin.name || pluginId) + '」的 AI 商店权限。'
  } catch (caught: any) {
    const message = String(caught?.message ?? '保存权限失败')
    await refreshMarketplaceView()
    marketError.value = message
  } finally {
    marketBusy.value = ''
  }
}

async function decideMarketRequest(requestId: string, approve: boolean) {
  if (!marketplaceTab || marketBusy.value) return
  const seq = startMarketResponse(marketOrder)
  marketBusy.value = 'decide:' + requestId
  marketError.value = ''
  marketNotice.value = ''
  try {
    const next = await post<MarketPermissionView>('/api/marketplace/decide', {
      tab: marketplaceTab,
      requestId,
      approve,
    })
    // 按本次申请 ID 的实际状态与消息提示，失败/完成不能继续显示「正在执行」。
    // 即使视图本身已被更晚发起的读取覆盖，这次决定的实际结果仍需显示，不能因为跳过视图而丢掉失败提示。
    const decided = next.requests?.find((item) => item.requestId === requestId)
    noteMarketWrite(marketOrder)
    if (acceptMarketResponse(seq, marketOrder)) {
      // 决定回执带回了最新授权：未编辑字段跟随服务端（撤销的权限不会被旧草稿重新提交），改过未保存的字段保留并核对冲突。
      applyMarketView(next)
    } else {
      void refreshMarketplaceView()
    }
    marketNotice.value = marketDecisionNotice(decided, approve)
    marketReviewId.value = ''
  } catch (caught: any) {
    const message = String(caught?.message ?? '处理申请失败')
    // 申请可能已被其他窗口处理或过期：重读列表，旧确认条随之失效。
    await refreshMarketplaceView()
    marketError.value = message
  } finally {
    marketBusy.value = ''
  }
}

// 顶栏「刷新」会替换 status 快照：权限面板打开时同时重读申请和授权。
watch(
  () => props.status,
  () => {
    if (marketOpen.value) void refreshMarketplaceView()
  },
)

onMounted(() => {
  void loadCommunityIcons()
  void refreshHibernationState()
})

function pluginBadgeLabel(plugin: any) {
  return hibernationStateLabel(hibernationPluginOf(plugin.id), label(plugin))
}
function pluginBadgeTone(plugin: any) {
  const hibState = hibernationPluginOf(plugin.id)?.state
  if (hibState === 'sleeping' || hibState === 'waking' || hibState === 'sleeping-pending') return 'secondary'
  return tone(plugin)
}
function pluginMemoryText(id: string) {
  if (!sharedHibernation.loaded || !sharedHibernation.data) return ''
  return hibernationMemoryLabel(hibernationPluginOf(id))
}
</script>

<template>
  <PageHeader
    eyebrow="管理"
    title="插件管理"
    description="每个插件在独立子进程中运行；停用或故障只切割自身，不影响核心聊天与记忆。"
  >
    <template #actions>
      <Badge variant="secondary">
        <span class="tabular-nums">{{ plugins.length }}</span> 个插件
      </Badge>
      <Button variant="outline" size="sm" @click="emit('refresh'); void refreshHibernationState()"><Icon name="refresh" />刷新</Button>
      <PluginHibernationDialog :status="status" @saved="emit('refresh'); void refreshHibernationState()" />
      <Button
        id="plugin-timeouts-open"
        variant="outline"
        size="sm"
        title="高级设置：插件调用时长（超时会切割该插件）"
        @click="timeoutsOpen = true"
      ><Icon name="bolt" />调用超时（高级）</Button>
      <Button size="sm" @click="navigate('store')"><Icon name="spark" />插件商店</Button>
    </template>
  </PageHeader>

  <PackageProgressBar />
  <p v-if="failure" role="alert" class="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive break-all">
    {{ failure }}
  </p>

  <section class="@container mb-6">
    <Card>
      <CardHeader>
        <div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <div class="min-w-0">
            <CardTitle>AI 商店权限</CardTitle>
            <CardDescription>
              按申请插件分别设置自主安装与自主更新授权；默认每次确认。AI 商店的申请在这里查看并处理，手动插件商店保持不变。
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            :aria-expanded="marketOpen"
            @click="toggleMarketplace"
          >
            <Icon name="lock" />{{ marketOpen ? '收起权限面板' : 'AI 商店权限' }}
            <span
              v-if="marketView?.requests?.filter((item) => marketRequestPending(item)).length"
              class="ml-1 rounded-full bg-destructive px-1.5 text-[11px] leading-4 text-white tabular-nums"
            >{{ marketView.requests.filter((item) => marketRequestPending(item)).length }}</span>
          </Button>
        </div>
      </CardHeader>
      <CardContent v-if="marketOpen" class="grid gap-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-xs text-muted-foreground">申请与授权以主干返回的当前状态为准。</p>
          <Button variant="outline" size="sm" :disabled="marketLoading" @click="loadMarketplace">
            <Icon name="refresh" />{{ marketLoading ? '刷新中…' : '刷新申请' }}
          </Button>
        </div>
        <p v-if="marketError" role="alert" class="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive break-all">
          {{ marketError }}
        </p>
        <p v-if="marketNotice" role="status" class="rounded-lg border border-border bg-muted/50 px-3 py-2 text-xs leading-relaxed text-foreground">
          {{ marketNotice }}
        </p>
        <p v-if="marketLoading" class="text-xs text-muted-foreground">正在读取商店权限…</p>
        <template v-else-if="marketView">
          <div class="grid gap-2">
            <p class="text-[13px] font-medium">待处理申请</p>
            <p v-if="!marketView.requests.length" class="text-xs text-muted-foreground">当前没有商店申请。</p>
            <ul v-else class="grid gap-2">
              <li
                v-for="request in marketView.requests"
                :key="request.requestId"
                class="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border px-3 py-2.5"
              >
                <div class="min-w-0 grid gap-0.5 text-xs">
                  <p class="text-[13px] font-medium text-foreground">
                    {{ marketActionLabels[request.action] || request.action }}「{{ request.name }}」v{{ request.version }}
                    <span class="font-mono text-[11px] text-muted-foreground">{{ request.id }}</span>
                  </p>
                  <p class="text-muted-foreground">
                    申请方 {{ request.plugin }} v{{ request.pluginVersion }} · {{ request.source === 'official' ? '官方' : '社区' }}
                  </p>
                  <p v-if="marketRequestPending(request)" class="text-muted-foreground">
                    请在 {{ new Date(request.expiresAt).toLocaleString() }} 前处理
                  </p>
                  <p v-else-if="request.message" class="text-muted-foreground break-all">{{ request.message }}</p>
                </div>
                <div class="flex shrink-0 flex-wrap items-center gap-1.5">
                  <template v-if="marketRequestPending(request)">
                    <Button
                      variant="outline"
                      size="sm"
                      :disabled="marketBusy !== ''"
                      @click="decideMarketRequest(request.requestId, false)"
                    >拒绝</Button>
                    <Button
                      size="sm"
                      :disabled="marketBusy !== ''"
                      @click="marketReviewId = request.requestId"
                    >查看并确认</Button>
                  </template>
                  <Badge v-else :variant="request.status === 'applied' ? 'success' : request.status === 'failed' ? 'destructive' : 'outline'">
                    {{ marketRequestStatus(request) }}
                  </Badge>
                </div>
              </li>
            </ul>
          </div>

          <div v-if="marketReview" class="rounded-lg border border-warning/30 bg-warning-soft/40 px-3 py-2.5 text-xs leading-relaxed">
            <p class="font-medium text-foreground">
              确认执行：{{ marketActionLabels[marketReview.action] || marketReview.action }}
              「{{ marketReview.name }}」v{{ marketReview.version }}（{{ marketReview.id }}）
            </p>
            <p class="mt-1 text-muted-foreground">
              申请方 {{ marketReview.plugin }} v{{ marketReview.pluginVersion }}。安装会启用新插件，更新可能重启插件；只批准这一次操作，保留原有权限设置。
            </p>
            <ol v-if="marketReview.steps?.length" class="mt-1 list-decimal pl-5 text-muted-foreground">
              <li v-for="step in marketReview.steps" :key="step.id + ':' + step.action">
                {{ marketActionLabels[step.action] || step.action }} {{ step.name }} v{{ step.version }}（{{ step.id }}）
              </li>
            </ol>
            <div v-if="marketReviewPending" class="mt-2 flex flex-wrap items-center gap-1.5">
              <Button size="sm" :disabled="marketBusy !== ''" @click="decideMarketRequest(marketReview.requestId, true)">
                {{ marketBusy.startsWith('decide:') ? '正在处理…' : '仅允许这一次' }}
              </Button>
              <Button variant="ghost" size="sm" :disabled="marketBusy !== ''" @click="marketReviewId = ''">取消</Button>
            </div>
            <div v-else class="mt-2 flex flex-wrap items-center gap-2 text-muted-foreground">
              <span>该申请已处理或失效：{{ marketRequestStatus(marketReview) }}</span>
              <Button variant="ghost" size="sm" @click="marketReviewId = ''">关闭</Button>
            </div>
          </div>

          <div class="grid gap-2">
            <p class="text-[13px] font-medium">各插件权限</p>
            <p v-if="!marketView.plugins.length" class="text-xs text-muted-foreground">
              没有可授权的已启用插件。只有已启用且非内置的插件才能代表 AI 操作商店。
            </p>
            <ul v-else class="grid gap-2">
              <li
                v-for="plugin in marketView.plugins"
                :key="plugin.id"
                class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5"
              >
                <div class="min-w-0 grid gap-0.5 text-xs">
                  <p class="text-[13px] font-medium text-foreground">
                    {{ plugin.name || plugin.id }}
                    <span class="font-mono text-[11px] text-muted-foreground">v{{ plugin.version }} · {{ plugin.id }}</span>
                  </p>
                  <p class="text-muted-foreground">
                    未授权时每次操作都需要确认；申请方升级后需重新授权。
                  </p>
                  <p v-if="marketConflictFields(plugin.id).length" role="alert" class="text-destructive">
                    {{ marketConflictFields(plugin.id).join('、') }}已被其他窗口修改，请重新选择后再保存。
                  </p>
                </div>
                <div class="flex flex-wrap items-end gap-2">
                  <label class="grid gap-1 text-[11px] text-muted-foreground">
                    自主安装
                    <Select
                      :model-value="marketDraftFor(plugin.id).install ? 'allow' : 'confirm'"
                      :disabled="marketBusy !== ''"
                      class="h-8 w-32"
                      @update:model-value="(value: string) => setMarketDraft(plugin.id, 'install', value)"
                    >
                      <option value="confirm">每次确认</option>
                      <option value="allow">允许自动执行</option>
                    </Select>
                  </label>
                  <label class="grid gap-1 text-[11px] text-muted-foreground">
                    自主更新
                    <Select
                      :model-value="marketDraftFor(plugin.id).update ? 'allow' : 'confirm'"
                      :disabled="marketBusy !== ''"
                      class="h-8 w-32"
                      @update:model-value="(value: string) => setMarketDraft(plugin.id, 'update', value)"
                    >
                      <option value="confirm">每次确认</option>
                      <option value="allow">允许自动执行</option>
                    </Select>
                  </label>
                  <Button
                    size="sm"
                    :disabled="marketBusy !== '' || marketConflictFields(plugin.id).length > 0"
                    @click="saveMarketPermission(plugin.id)"
                  >{{ marketBusy === 'save:' + plugin.id ? '保存中…' : '保存权限' }}</Button>
                </div>
              </li>
            </ul>
          </div>
        </template>
      </CardContent>
    </Card>
  </section>

  <section class="@container">
    <div v-if="pluginGroups.length" class="grid grid-cols-1 gap-4 @xl:grid-cols-2 @5xl:grid-cols-3">
      <Card v-for="group in pluginGroups" :key="group.plugin.id" class="flex flex-col">
        <CardHeader>
          <div class="flex min-w-0 items-start justify-between gap-2">
            <div class="flex min-w-0 items-center gap-2.5">
              <span class="grid size-8 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-muted text-muted-foreground dark:bg-white/95 dark:text-slate-700">
                <img
                  v-if="installedIconUrl(group.plugin)"
                  :src="installedIconUrl(group.plugin)"
                  alt=""
                  class="size-full object-cover"
                  decoding="async"
                  referrerpolicy="no-referrer"
                  @error="markIconBroken(installedIconUrl(group.plugin))"
                />
                <Icon v-else name="puzzle" class="size-4" />
              </span>
              <CardTitle class="min-w-0 truncate">{{ group.plugin.name || group.plugin.id }}</CardTitle>
            </div>
            <Badge :variant="pluginBadgeTone(group.plugin)" class="shrink-0">{{ pluginBadgeLabel(group.plugin) }}</Badge>
          </div>
          <CardDescription class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span class="break-all font-mono">{{ group.plugin.id }}</span>
            <span v-if="group.plugin.version" class="font-mono tabular-nums">v{{ group.plugin.version }}</span>
            <span v-if="canManage(group.plugin)" :data-plugin-rss="group.plugin.id" class="text-[11px] tabular-nums text-muted-foreground">{{ pluginMemoryText(group.plugin.id) }}</span>
            <Badge v-if="group.plugin.builtin" variant="outline">内置</Badge>
            <Badge v-if="group.children.length" variant="secondary">
              <span class="tabular-nums">{{ group.children.length }}</span> 个子插件
            </Badge>
          </CardDescription>
        </CardHeader>
        <CardContent class="flex-1">
          <p class="text-xs leading-relaxed text-muted-foreground break-words">
            {{ group.plugin.description || "该插件没有提供说明。" }}
          </p>
          <p
            v-if="group.plugin.error"
            class="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-2 text-[11px] leading-relaxed text-destructive break-all"
          >
            {{ group.plugin.error }}
          </p>

          <div v-if="group.children.length" class="mt-4 rounded-lg border border-border bg-muted/40">
            <button
              type="button"
              class="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-accent/60 rounded-lg"
              :aria-expanded="isGroupExpanded(group.plugin.id)"
              @click="toggleGroup(group.plugin.id)"
            >
              <span>子插件（<span class="tabular-nums">{{ group.children.length }}</span>）</span>
              <Icon
                name="chevron-down"
                class="size-4 shrink-0 text-muted-foreground transition-transform"
                :class="isGroupExpanded(group.plugin.id) ? 'rotate-180' : ''"
              />
            </button>
            <ul v-if="isGroupExpanded(group.plugin.id)" class="divide-y divide-border border-t border-border">
              <li
                v-for="child in group.children"
                :key="child.id"
                class="flex flex-col gap-2 px-3 py-2.5"
              >
                <div class="flex min-w-0 items-center justify-between gap-2">
                  <div class="flex min-w-0 items-center gap-2">
                    <span
                      v-if="installedIconUrl(child)"
                      class="grid size-5 shrink-0 place-items-center overflow-hidden rounded-md border border-border bg-muted dark:bg-white/95"
                    >
                      <img
                        :src="installedIconUrl(child)"
                        alt=""
                        class="size-full object-cover"
                        decoding="async"
                        referrerpolicy="no-referrer"
                        @error="markIconBroken(installedIconUrl(child))"
                      />
                    </span>
                    <span class="min-w-0 truncate text-xs font-medium text-foreground">{{ child.name || child.id }}</span>
                  </div>
                  <Badge :variant="tone(child)" class="shrink-0">{{ label(child) }}</Badge>
                </div>
                <p class="break-all font-mono text-[11px] text-muted-foreground">
                  {{ child.id }}<span v-if="child.version" class="ml-1.5 tabular-nums">v{{ child.version }}</span>
                </p>
                <p
                  v-if="child.error"
                  class="rounded-md border border-destructive/30 bg-destructive/10 px-2 py-1.5 text-[11px] leading-relaxed text-destructive break-all"
                >
                  {{ child.error }}
                </p>
                <div v-if="canManage(child)" class="flex flex-wrap items-center gap-1.5">
                  <Button
                    v-if="primaryPageForPlugin(child)"
                    variant="secondary"
                    size="sm"
                    @click="openPluginPage(child)"
                  ><Icon name="sliders" />打开页面</Button>
                  <Button
                    v-if="isEnabled(child)"
                    variant="outline"
                    size="sm"
                    :disabled="pending !== ''"
                    @click="act(child, 'stop')"
                  >{{ pending === child.id + ":stop" ? "正在停用…" : "停用" }}</Button>
                  <Button
                    v-else
                    size="sm"
                    :disabled="pending !== ''"
                    @click="act(child, 'start')"
                  >{{ pending === child.id + ":start" ? "正在启用…" : "启用" }}</Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    :disabled="pending !== ''"
                    @click="act(child, 'reload')"
                  ><Icon name="refresh" />{{ pending === child.id + ":reload" ? "重载中…" : "重载" }}</Button>
                </div>
              </li>
            </ul>
          </div>
        </CardContent>
        <CardFooter v-if="canManage(group.plugin)" class="flex-wrap">
          <Button
            v-if="primaryPageForPlugin(group.plugin)"
            variant="secondary"
            size="sm"
            @click="openPluginPage(group.plugin)"
          ><Icon name="sliders" />打开页面</Button>
          <Button
            v-if="isEnabled(group.plugin)"
            variant="outline"
            size="sm"
            :disabled="pending !== ''"
            @click="act(group.plugin, 'stop')"
          >{{ pending === group.plugin.id + ":stop" ? "正在停用…" : "停用" }}</Button>
          <Button
            v-else
            size="sm"
            :disabled="pending !== ''"
            @click="act(group.plugin, 'start')"
          >{{ pending === group.plugin.id + ":start" ? "正在启用…" : "启用" }}</Button>
          <Button
            variant="ghost"
            size="sm"
            :disabled="pending !== ''"
            @click="act(group.plugin, 'reload')"
          ><Icon name="refresh" />{{ pending === group.plugin.id + ":reload" ? "重载中…" : "重载" }}</Button>
        </CardFooter>
      </Card>
    </div>

    <Card v-else>
      <CardContent class="flex flex-col items-center gap-3 py-12 text-center">
        <span class="grid size-11 place-items-center rounded-lg bg-muted text-muted-foreground">
          <Icon name="puzzle" class="size-5" />
        </span>
        <p class="text-sm font-semibold">尚未安装插件</p>
        <p class="max-w-[42ch] text-xs leading-relaxed text-muted-foreground text-pretty">
          前往插件商店浏览官方与社区收录的插件，按需安装并管理它们的运行状态。
        </p>
        <Button size="sm" @click="navigate('store')">
          <Icon name="spark" />前往插件商店
        </Button>
      </CardContent>
    </Card>
  </section>

  <section class="@container mt-6">
    <Card>
      <CardHeader>
        <CardTitle>插件页面</CardTitle>
        <CardDescription>插件经 ctx.web.page 注册的页面，以 iframe 挂载在控制台内，点击可直接打开。</CardDescription>
      </CardHeader>
      <CardContent>
        <p v-if="!pages.length" class="text-xs text-muted-foreground">没有注册任何插件页面。</p>
        <ul v-else class="divide-y divide-border">
          <li
            v-for="page in pages"
            :key="page.path"
            class="py-1.5 first:pt-0 last:pb-0"
          >
            <a
              :href="pageHash(page.path)"
              class="flex min-w-0 items-center justify-between gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              @click.prevent="openPage(page.path)"
            >
              <div class="min-w-0">
                <p class="truncate text-[13px] font-medium text-foreground">{{ page.title || page.name || page.path }}</p>
                <p class="break-all font-mono text-[11px] text-muted-foreground">{{ page.path }}</p>
              </div>
              <div class="flex shrink-0 items-center gap-1.5">
                <Badge v-if="page.settings" variant="secondary">设置</Badge>
                <Badge v-if="page.navigation" variant="outline">导航</Badge>
                <Badge v-if="!activePluginIds.has(page.owner)" variant="outline">未运行</Badge>
                <Icon name="chevron-down" class="size-4 -rotate-90 text-muted-foreground" />
              </div>
            </a>
          </li>
        </ul>
      </CardContent>
    </Card>
  </section>

  <section v-if="builtins.length" class="mt-6">
    <Card>
      <CardHeader>
        <CardTitle>内置核心服务</CardTitle>
        <CardDescription>由主干提供、不可停用，仅作状态展示。</CardDescription>
      </CardHeader>
      <CardContent>
        <div class="flex flex-wrap gap-2">
          <Badge v-for="service in builtins" :key="service.id" :variant="service.status === 'active' ? 'secondary' : 'outline'">
            {{ service.name || service.id }}
          </Badge>
        </div>
      </CardContent>
    </Card>
  </section>
  <PluginTimeoutsDialog :open="timeoutsOpen" :status="status" @close="timeoutsOpen = false" @refresh="emit('refresh')" />
</template>
