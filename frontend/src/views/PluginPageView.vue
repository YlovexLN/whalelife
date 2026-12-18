<script setup vapor lang="ts">
/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import PageHeader from '@/components/layout/PageHeader.vue'
import Alert from '@/components/ui/Alert.vue'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import CardContent from '@/components/ui/CardContent.vue'
import Icon from '@/components/ui/Icon.vue'
import { api, post } from '@/lib/api'
import { themeMode } from '@/lib/theme'

// 契约来源（均按源码核实）：
// - core/plugin-web.ts：页面路径必须位于 /plugins/<owner>/ 下，不能包含 ?、#、%、反斜杠或空白，
//   且经 URL 解析后 pathname 必须不变；pluginPages 条目字段为 owner/path/title/settings/navigation。
// - core/web.ts：GET /api/status 的 pluginPages 即 PluginWebRegistry.pages()；
//   /plugins/... 经 routes.serve 提供，继承控制台 Cookie 登录与来源校验，同源 iframe 自带 Cookie。
// - core/ui/extensions.js：旧入口为 #extension:<encodeURIComponent(path)> 与 #plugin:<encodeURIComponent(id)>，
//   插件入口优先打开 settings 页，否则打开首个 settings/navigation 页。
const props = withDefaults(defineProps<{ path?: string; title?: string }>(), {
  path: "",
  title: "",
})

type PluginPageEntry = {
  owner: string
  path: string
  title: string
  settings: boolean
  navigation: boolean
}
type HashTarget =
  | { kind: "extension"; path: string }
  | { kind: "plugin"; id: string }
  | { kind: "none" }
type FrameState = "loading" | "ready" | "failed"

const LOAD_TIMEOUT_MS = 15000

const hash = ref(typeof window === "undefined" ? "" : window.location.hash)
const entries = ref<PluginPageEntry[]>([])
// /api/status 的插件运行状态：页面所属插件未运行时不再加载失效页面，改为显示状态与启用入口。
const plugins = ref<any[]>([])
const pluginBusy = ref(false)
const pluginError = ref("")
const statusLoading = ref(true)
const statusError = ref("")
const frameState = ref<FrameState>("loading")
const frameError = ref("")
const reloadKey = ref(0)
let frameEl: HTMLIFrameElement | null = null
let statusSeq = 0
let loadTimer: ReturnType<typeof setTimeout> | undefined

function setFrameEl(value: unknown) {
  frameEl = value instanceof HTMLIFrameElement ? value : null
}

// 宿主主题同步协议：iframe 加载完成与主题变化时发送当前模式；插件可请求补发。
function currentDark() {
  if (themeMode.value === 'dark') return true
  if (themeMode.value === 'light') return false
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
}

function postThemeToFrame() {
  const target = frameEl?.contentWindow
  if (!target) return
  try {
    target.postMessage({ type: 'whalelife:theme', mode: themeMode.value, dark: currentDark() }, window.location.origin)
  } catch {
    // iframe 尚未导航或已销毁时忽略。
  }
}

function onPluginPageMessage(event: MessageEvent) {
  if (event.origin !== window.location.origin) return
  if (!frameEl?.contentWindow || event.source !== frameEl.contentWindow) return
  const data = event.data
  if (data && typeof data === 'object' && (data as { type?: unknown }).type === 'whalelife:theme-request') {
    postThemeToFrame()
  }
}

const systemThemeMedia = typeof window === 'undefined' ? null : window.matchMedia('(prefers-color-scheme: dark)')
function onSystemThemeChange() {
  postThemeToFrame()
}

function decodeHashValue(value: string) {
  try {
    return decodeURIComponent(value)
  } catch {
    return ""
  }
}

// 与 PluginWebRegistry.register 的路径限制保持一致，避免从 hash 加载任意 URL。
function validPluginPath(value: string) {
  if (!value.startsWith("/plugins/")) return false
  const rest = value.slice("/plugins/".length)
  if (!rest || rest.startsWith("/") || !rest.includes("/")) return false
  if (/[?#%\\\s]/.test(value)) return false
  try {
    return new URL(value, "http://local").pathname === value
  } catch {
    return false
  }
}

const hashTarget = computed<HashTarget>(() => {
  const raw = hash.value.replace(/^#\/?/, "")
  if (raw.startsWith("extension:")) {
    const value = decodeHashValue(raw.slice("extension:".length))
    return value ? { kind: "extension", path: value } : { kind: "none" }
  }
  if (raw.startsWith("plugin:")) {
    const id = decodeHashValue(raw.slice("plugin:".length))
    return id ? { kind: "plugin", id } : { kind: "none" }
  }
  return { kind: "none" }
})

const usingOverride = computed(() => props.path.trim() !== "")

// #plugin:<id>：优先设置页，其次首个声明为设置或导航的页面（与旧控制台 selection 一致）。
const pluginTargetPage = computed<PluginPageEntry | null>(() => {
  const target = hashTarget.value
  if (target.kind !== "plugin") return null
  const own = entries.value.filter((entry) => entry.owner === target.id && (entry.settings || entry.navigation))
  return own.find((entry) => entry.settings) ?? own[0] ?? null
})

const resolvedPath = computed(() => {
  const override = props.path.trim()
  if (override) return validPluginPath(override) ? override : ""
  const target = hashTarget.value
  if (target.kind === "extension") return validPluginPath(target.path) ? target.path : ""
  if (target.kind === "plugin") {
    const entry = pluginTargetPage.value
    return entry && validPluginPath(entry.path) ? entry.path : ""
  }
  return ""
})

const matchedEntry = computed<PluginPageEntry | null>(() => {
  const path = resolvedPath.value
  if (!path) return null
  return entries.value.find((entry) => entry.path === path) ?? null
})

const pageTitle = computed(() => {
  const override = props.title.trim()
  if (override) return override
  return matchedEntry.value?.title || pluginTargetPage.value?.title || ownerPlugin.value?.name || "插件页面"
})

const statusReady = computed(() => !statusLoading.value && !statusError.value)
const revoked = computed(
  () => !!resolvedPath.value && statusReady.value && !entries.value.some((entry) => entry.path === resolvedPath.value),
)

// 页面归属插件：优先取页面列表里的 owner；页面被撤销时按 /plugins/<id>/ 前缀推断。
const ownerId = computed(() => {
  const entry = matchedEntry.value
  if (entry?.owner) return entry.owner
  // #plugin:<id> 时插件可能已停用、页面未注册：按 hash 里的 id 判断插件状态。
  if (hashTarget.value.kind === "plugin") return hashTarget.value.id
  const path = resolvedPath.value
  if (!path) return ""
  const prefix = path.startsWith("/plugins/") ? path.slice("/plugins/".length) : ""
  const candidates = plugins.value.filter((plugin: any) => typeof plugin?.id === "string" && prefix.startsWith(plugin.id + "/"))
  candidates.sort((a: any, b: any) => b.id.length - a.id.length)
  return candidates[0]?.id ?? ""
})
const ownerPlugin = computed<any | null>(() => {
  const id = ownerId.value
  if (!id) return null
  return plugins.value.find((plugin: any) => plugin?.id === id) ?? null
})
const ownerActive = computed(() => ownerPlugin.value?.status === "active")
function belongsToPlugin(id: string, parent: string) {
  return id === parent || id.startsWith(parent + "/")
}

// 当前插件归属的父分组根（声明 console.groupChildren === true 的最外层祖先或自身）。
const groupRootPlugin = computed<any | null>(() => {
  const id = ownerId.value
  if (!id) return null
  return (
    plugins.value
      .filter((plugin: any) => plugin?.console?.groupChildren === true && typeof plugin.id === "string" && belongsToPlugin(id, plugin.id))
      .sort((a: any, b: any) => a.id.length - b.id.length)[0] ?? null
  )
})
// 属于声明 console.groupChildren 的父插件的子插件：用于提示来源。
const parentPlugin = computed<any | null>(() => {
  const root = groupRootPlugin.value
  if (!root || root.id === ownerId.value) return null
  return root
})
// 同组父子插件成员列表（用于父插件入口内的二级标签切换，对齐 core/ui/extensions.js familyNavigation）。
const familyMembers = computed<any[]>(() => {
  const root = groupRootPlugin.value
  if (!root) return []
  return plugins.value.filter((plugin: any) => typeof plugin?.id === "string" && belongsToPlugin(plugin.id, root.id))
})
const familyChildren = computed<any[]>(() => {
  const root = groupRootPlugin.value
  if (!root) return []
  return familyMembers.value.filter((plugin: any) => plugin.id !== root.id)
})
function familyMemberLabel(plugin: any) {
  const root = groupRootPlugin.value
  if (!root || plugin.id === root.id) return String(plugin?.name || plugin?.id || "") + " 设置"
  const parts = familyMembers.value
    .filter((ancestor: any) => ancestor.id !== root.id && belongsToPlugin(plugin.id, ancestor.id))
    .sort((a: any, b: any) => a.id.length - b.id.length)
    .map((ancestor: any) => String(ancestor.name || ancestor.id))
  return parts.join(" / ") || String(plugin?.name || plugin?.id || "")
}
function familyDotClass(status: unknown) {
  if (status === "active") return "bg-success"
  if (status === "failed") return "bg-destructive"
  return "bg-muted-foreground/45"
}
// 当前插件注册了多个设置/导航页面时，展示页面切换链接条。
const ownerPages = computed<PluginPageEntry[]>(() => {
  const id = ownerId.value
  if (!id) return []
  return entries.value.filter((entry) => entry.owner === id && (entry.settings || entry.navigation))
})
const pluginStatusLabels: Record<string, string> = {
  active: "运行中",
  stopped: "已停用",
  blocked: "等待依赖",
  failed: "加载失败",
  loading: "加载中",
}
const ownerStatusLabel = computed(() => pluginStatusLabels[String(ownerPlugin.value?.status ?? "")] ?? String(ownerPlugin.value?.status ?? ""))
const pageBlocked = computed(() => statusReady.value && !!ownerPlugin.value && !ownerActive.value)
const pageLoadable = computed(() => !!resolvedPath.value && !pageBlocked.value)

async function startOwnerPlugin() {
  const owner = ownerPlugin.value
  if (!owner || pluginBusy.value) return
  pluginBusy.value = true
  pluginError.value = ""
  try {
    await post("/api/plugin", { id: owner.id, action: "start" })
    await loadStatus()
  } catch (caught: any) {
    pluginError.value = String(caught?.message ?? "启用插件失败")
  } finally {
    pluginBusy.value = false
  }
}
const pendingLookup = computed(
  () => !usingOverride.value && hashTarget.value.kind === "plugin" && !resolvedPath.value && statusLoading.value,
)
const pluginPageMissing = computed(
  () => !usingOverride.value && hashTarget.value.kind === "plugin" && !resolvedPath.value && !statusLoading.value && !statusError.value,
)

// :key 同时包含 hash、解析后的路径与重载序号：任何 hash 切换都会重建 iframe，避免残留旧页面。
const frameKey = computed(() => JSON.stringify([hash.value, resolvedPath.value, reloadKey.value]))

function clearLoadTimer() {
  if (loadTimer !== undefined) {
    clearTimeout(loadTimer)
    loadTimer = undefined
  }
}

function beginFrame() {
  clearLoadTimer()
  frameError.value = ""
  frameState.value = "loading"
  if (!resolvedPath.value || pageBlocked.value) return
  loadTimer = setTimeout(() => {
    loadTimer = undefined
    if (frameState.value === "loading") {
      frameState.value = "failed"
      frameError.value = "插件页面在 15 秒内没有完成加载，请确认插件正在运行后重试。"
    }
  }, LOAD_TIMEOUT_MS)
}

function onFrameLoad() {
  if (frameState.value === "failed") return
  clearLoadTimer()
  frameError.value = ""
  frameState.value = "ready"
  postThemeToFrame()
}

function onFrameError() {
  clearLoadTimer()
  frameState.value = "failed"
  frameError.value = "插件页面加载失败，请确认插件正在运行后重试。"
}

function toPageEntries(value: unknown): PluginPageEntry[] {
  if (!Array.isArray(value)) return []
  const result: PluginPageEntry[] = []
  for (const item of value) {
    if (!item || typeof item !== "object") continue
    const row = item as Record<string, unknown>
    if (typeof row.owner !== "string" || typeof row.path !== "string") continue
    result.push({
      owner: row.owner,
      path: row.path,
      title: typeof row.title === "string" ? row.title : "",
      settings: row.settings === true,
      navigation: row.navigation === true,
    })
  }
  return result
}

async function loadStatus() {
  const seq = ++statusSeq
  statusLoading.value = true
  try {
    const data = await api<{ pluginPages?: unknown; plugins?: unknown }>("/api/status")
    if (seq !== statusSeq) return
    entries.value = toPageEntries(data?.pluginPages)
    plugins.value = Array.isArray(data?.plugins) ? (data.plugins as any[]).filter((plugin: any) => plugin && !plugin.builtin) : []
    statusError.value = ""
  } catch (caught: any) {
    if (seq !== statusSeq) return
    statusError.value = String(caught?.message ?? "无法读取插件页面列表")
  } finally {
    if (seq === statusSeq) statusLoading.value = false
  }
}

function reload() {
  reloadKey.value += 1
  beginFrame()
  loadStatus()
}

function syncHash() {
  const next = window.location.hash
  if (next === hash.value) return
  hash.value = next
  loadStatus()
}

watch(frameKey, beginFrame, { immediate: true })
watch([pageBlocked, pageLoadable], () => {
  if (pageLoadable.value) beginFrame()
  else clearLoadTimer()
})
watch(themeMode, () => postThemeToFrame())

onMounted(() => {
  window.addEventListener("hashchange", syncHash)
  window.addEventListener("message", onPluginPageMessage)
  if (systemThemeMedia?.addEventListener) systemThemeMedia.addEventListener('change', onSystemThemeChange)
  else if (systemThemeMedia?.addListener) systemThemeMedia.addListener(onSystemThemeChange)
  loadStatus()
})

onUnmounted(() => {
  statusSeq += 1
  clearLoadTimer()
  window.removeEventListener("hashchange", syncHash)
  window.removeEventListener("message", onPluginPageMessage)
  if (systemThemeMedia?.removeEventListener) systemThemeMedia.removeEventListener('change', onSystemThemeChange)
  else if (systemThemeMedia?.removeListener) systemThemeMedia.removeListener(onSystemThemeChange)
})
</script>

<template>
  <PageHeader
    eyebrow="管理"
    :title="pageTitle"
    description="页面内容由插件进程提供，以 iframe 挂载；登录态与来源校验沿用控制台。"
  >
    <template #actions>
      <Button variant="outline" size="sm" :disabled="!resolvedPath" @click="reload">
        <Icon name="refresh" />重新加载
      </Button>
    </template>
  </PageHeader>

  <!-- PageHeader 的 description 不支持等宽与强制断行，路径紧跟标题显示。 -->
  <div v-if="resolvedPath" class="mb-4 flex min-w-0 items-start gap-2">
    <Icon name="puzzle" class="mt-0.5" />
    <p class="min-w-0 break-all font-mono text-xs leading-relaxed text-muted-foreground">{{ resolvedPath }}</p>
  </div>
  <!-- 父子插件组内标签栏：在父插件与各子插件之间直接切换（与旧控制台 familyNavigation 一致）。 -->
  <nav
    v-if="groupRootPlugin && familyChildren.length"
    aria-label="父子插件"
    class="mb-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-card px-2.5 py-2"
  >
    <a
      :href="'#plugin:' + encodeURIComponent(groupRootPlugin.id)"
      :aria-current="ownerId === groupRootPlugin.id ? 'page' : undefined"
      class="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      :class="ownerId === groupRootPlugin.id ? 'bg-primary-soft text-accent-foreground' : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'"
    >
      <span class="size-1.5 shrink-0 rounded-full" :class="familyDotClass(groupRootPlugin.status)" aria-hidden="true" />
      <span>{{ familyMemberLabel(groupRootPlugin) }}</span>
    </a>
    <span class="px-1 text-[11px] text-muted-foreground">子插件</span>
    <a
      v-for="child in familyChildren"
      :key="child.id"
      :href="'#plugin:' + encodeURIComponent(child.id)"
      :aria-current="ownerId === child.id ? 'page' : undefined"
      class="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      :class="ownerId === child.id ? 'bg-primary-soft text-accent-foreground' : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'"
    >
      <span class="size-1.5 shrink-0 rounded-full" :class="familyDotClass(child.status)" aria-hidden="true" />
      <span>{{ familyMemberLabel(child) }}</span>
    </a>
  </nav>
  <p v-else-if="parentPlugin" class="mb-3 text-xs text-muted-foreground">
    属于父插件「{{ parentPlugin.name || parentPlugin.id }}」<a :href="'#plugin:' + encodeURIComponent(parentPlugin.id)" class="ml-1 text-accent-foreground underline-offset-4 hover:underline">打开父插件设置</a>
  </p>

  <!-- 同一插件有多个入口页面时的快捷切换条 -->
  <nav
    v-if="ownerPages.length > 1 && !pageBlocked"
    aria-label="插件页面"
    class="mb-3 flex flex-wrap items-center gap-1.5"
  >
    <a
      v-for="page in ownerPages"
      :key="page.path"
      :href="'#extension:' + encodeURIComponent(page.path)"
      :aria-current="page.path === resolvedPath ? 'page' : undefined"
      class="inline-flex min-h-8 items-center rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      :class="page.path === resolvedPath ? 'border-primary/40 bg-primary-soft text-accent-foreground' : 'border-border bg-card text-muted-foreground hover:bg-accent hover:text-accent-foreground'"
    >
      {{ page.title || page.path }}
    </a>
  </nav>

  <Alert v-if="statusError && resolvedPath" tone="muted" class="mb-3 break-all">
    无法读取插件页面列表（{{ statusError }}），无法确认该页面是否仍然有效；仍会尝试加载。
  </Alert>
  <Alert v-if="revoked && !pageBlocked" tone="warning" class="mb-3 break-all">
    当前插件页面列表中没有该路径，页面可能已被撤销或插件已停用；仍会尝试加载，若无法打开请返回插件管理页确认状态。
  </Alert>

  <!-- 所属插件未运行：不再加载失效页面，直接显示状态与启用入口（与旧控制台一致）。 -->
  <Card v-if="pageBlocked">
    <CardContent class="flex flex-col items-center gap-2 py-12 text-center">
      <span class="grid size-11 place-items-center rounded-lg bg-muted text-muted-foreground">
        <Icon name="puzzle" class="size-5" />
      </span>
      <p class="text-sm font-semibold">{{ ownerPlugin.name || ownerPlugin.id }} 当前{{ ownerStatusLabel }}</p>
      <p class="max-w-[46ch] text-xs leading-relaxed text-muted-foreground">
        插件页面需要插件运行后才能打开。启用或重载插件后，已有设置会保留。
      </p>
      <Alert v-if="ownerPlugin.error" tone="danger" class="mt-1 w-full max-w-[56ch] break-all">{{ ownerPlugin.error }}</Alert>
      <Alert v-if="pluginError" tone="danger" class="mt-1 w-full max-w-[56ch] break-all">{{ pluginError }}</Alert>
      <div class="mt-1 flex flex-wrap items-center justify-center gap-2">
        <Button size="sm" :disabled="pluginBusy" @click="startOwnerPlugin">
          <Icon name="refresh" />{{ pluginBusy ? '正在启用…' : '启用插件' }}
        </Button>
        <a
          href="#plugins"
          class="inline-flex h-8 items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
        >
          <Icon name="puzzle" />前往插件管理
        </a>
      </div>
    </CardContent>
  </Card>

  <template v-else-if="resolvedPath">
    <div
      v-if="frameState === 'failed'"
      class="flex h-[calc(100dvh-13rem)] w-full flex-col items-center justify-center gap-3 rounded-xl border border-border bg-card p-5 text-center"
    >
      <Alert tone="danger" role="alert" class="w-full max-w-[56ch] break-all">{{ frameError }}</Alert>
      <Button variant="outline" size="sm" @click="reload"><Icon name="refresh" />重新加载</Button>
    </div>
    <div v-else class="relative min-w-0">
      <iframe
        :ref="setFrameEl"
        :key="frameKey"
        :src="resolvedPath"
        :title="pageTitle"
        class="h-[calc(100dvh-13rem)] w-full rounded-xl border border-border bg-card"
        @load="onFrameLoad"
        @error="onFrameError"
      />
      <div
        v-if="frameState === 'loading'"
        class="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-xl border border-border bg-card p-6"
        role="status"
        aria-live="polite"
      >
        <div class="flex w-full max-w-md flex-col gap-2" aria-hidden="true">
          <div class="h-4 w-1/3 animate-pulse rounded-md bg-muted"></div>
          <div class="h-3 w-2/3 animate-pulse rounded-md bg-muted"></div>
          <div class="h-28 w-full animate-pulse rounded-lg bg-muted"></div>
        </div>
        <p class="text-xs text-muted-foreground">正在加载插件页面…</p>
      </div>
    </div>
  </template>

  <Card v-else-if="pendingLookup">
    <CardContent class="flex flex-col items-center gap-2 py-12 text-center">
      <span class="grid size-11 place-items-center rounded-lg bg-muted text-muted-foreground">
        <Icon name="puzzle" class="size-5" />
      </span>
      <p class="text-sm font-semibold">正在查找插件页面</p>
      <p class="max-w-[40ch] text-xs leading-relaxed text-muted-foreground">正在读取已注册的插件页面列表…</p>
    </CardContent>
  </Card>

  <template v-else>
    <Alert v-if="statusError" tone="muted" class="mb-3 break-all">
      无法读取插件页面列表：{{ statusError }}。
    </Alert>
    <Card>
      <CardContent class="flex flex-col items-center gap-2 py-12 text-center">
        <span class="grid size-11 place-items-center rounded-lg bg-muted text-muted-foreground">
          <Icon name="puzzle" class="size-5" />
        </span>
        <p class="text-sm font-semibold">没有可显示的插件页面</p>
        <p class="max-w-[40ch] text-xs leading-relaxed text-muted-foreground">请从插件管理页打开插件页面。</p>
        <p v-if="pluginPageMissing" class="max-w-[40ch] text-xs leading-relaxed text-muted-foreground">
          该插件没有注册可打开的设置或导航页面，可能已停用或页面已移除。
        </p>
        <a
          href="#plugins"
          class="mt-1 inline-flex h-8 items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
        >
          <Icon name="puzzle" />前往插件管理
        </a>
      </CardContent>
    </Card>
  </template>
</template>
