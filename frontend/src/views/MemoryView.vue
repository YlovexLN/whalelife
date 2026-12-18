<script setup vapor lang="ts">
/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { computed, onMounted, ref } from 'vue'
import PageHeader from '@/components/layout/PageHeader.vue'
import StatCard from '@/components/layout/StatCard.vue'
import Badge from '@/components/ui/Badge.vue'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import CardContent from '@/components/ui/CardContent.vue'
import CardDescription from '@/components/ui/CardDescription.vue'
import CardFooter from '@/components/ui/CardFooter.vue'
import CardHeader from '@/components/ui/CardHeader.vue'
import CardTitle from '@/components/ui/CardTitle.vue'
import Icon from '@/components/ui/Icon.vue'
import Input from '@/components/ui/Input.vue'
import Select from '@/components/ui/Select.vue'
import Textarea from '@/components/ui/Textarea.vue'
import MemoryContextPanel from '@/components/memory-panels/MemoryContextPanel.vue'
import MemoryLocalFactsPanel from '@/components/memory-panels/MemoryLocalFactsPanel.vue'
import MemoryKnowledgePanel from '@/components/memory-panels/MemoryKnowledgePanel.vue'
import MemorySummariesPanel from '@/components/memory-panels/MemorySummariesPanel.vue'
import { api, post } from '@/lib/api'
import type { ContextStatus } from '@/lib/context-format'

// 接口字段均按 core/memory-admin.ts 的 catalog()/session()/facts()/backups()/backup()/restore() 实际返回核实。
type SessionSummary = {
  id: string
  name: string | null
  last_persona: { id: string | null; name: string } | null
  bytes: number
  updated_at: string
}
type Catalog = {
  root: string
  files: number
  bytes: number
  updated_at: string | null
  facts: { count: number; bytes: number; updated_at: string }
  sessions: {
    count: number
    bytes: number
    updated_at: string | null
    total: number
    offset: number
    limit: number
    items: SessionSummary[]
  }
  summaries: { count: number; bytes: number; updated_at: string | null }
  busy: boolean
  restoring: boolean
}
type SessionRow = Record<string, any>
type ToolProjection = { record_id: string; text: string; revision: string; enabled: boolean }
type SessionDetail = {
  id: string
  name: string | null
  items: SessionRow[]
  tool_projections: ToolProjection[]
  total: number
  offset: number
  limit: number
  bytes: number
  updated_at: string
  warnings: string[]
}
type FactsData = { text: string; revision: string; count: number; bytes: number; updated_at: string }
type BackupItem = {
  id: string
  valid: boolean
  created_at?: string
  kind?: string
  files?: number
  bytes?: number
  includes_personas?: boolean
  error?: string
}
type BackupList = { directory: string; items: BackupItem[] }
type BackupInfo = {
  id: string
  created_at: string
  kind: string
  files: number
  bytes: number
  includes_personas: boolean
  valid: boolean
}
type RestoreResult = {
  ok: boolean
  restored_from: string
  safety_backup: BackupInfo
  personas_restored: boolean
}
type DeleteResult = { id: string; deleted: boolean; deleted_at: string; trash_id: string; files: number }

const PAGE_SIZE = 25
const DETAIL_PAGE_SIZE = 50

// 规范 3.3：数值一律 tabular-nums，体积换算与概览页保持一致。
function formatBytes(bytes: unknown) {
  const value = Number(bytes)
  if (!Number.isFinite(value) || value <= 0) return "0 B"
  const units = ["B", "KB", "MB", "GB", "TB"]
  let index = 0
  let size = value
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024
    index += 1
  }
  return (index === 0 ? String(Math.round(size)) : size.toFixed(1)) + " " + units[index]
}

function formatTime(value: unknown) {
  if (typeof value !== "string" || !value) return "—"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString("zh-CN", { hour12: false })
}

function roleLabel(role: unknown) {
  if (role === "user") return "用户"
  if (role === "assistant") return "助手"
  if (role === "system") return "系统"
  if (role === "tool") return "工具"
  return typeof role === "string" && role ? role : "消息"
}

function kindLabel(kind: unknown) {
  if (kind === "manual") return "手动备份"
  if (kind === "before-restore") return "恢复前备份"
  return typeof kind === "string" && kind ? kind : "备份"
}

// ---------- 会话目录 ----------
const catalog = ref<Catalog | null>(null)
const catalogLoading = ref(false)
const catalogError = ref("")
const catalogDraft = ref("")
const catalogQuery = ref("")
const catalogOffset = ref(0)
let catalogSeq = 0

const catalogItems = computed<SessionSummary[]>(() => (catalog.value ? catalog.value.sessions.items : []))
const catalogTotal = computed(() => (catalog.value ? catalog.value.sessions.total : 0))
const catalogFrom = computed(() => (catalogTotal.value ? catalogOffset.value + 1 : 0))
const catalogTo = computed(() => Math.min(catalogOffset.value + PAGE_SIZE, catalogTotal.value))
const catalogBusy = computed(() => catalog.value?.busy === true)
const catalogRestoring = computed(() => catalog.value?.restoring === true)

async function loadCatalog() {
  const seq = ++catalogSeq
  catalogLoading.value = true
  catalogError.value = ""
  try {
    const params = new URLSearchParams({
      search: catalogQuery.value,
      offset: String(catalogOffset.value),
      limit: String(PAGE_SIZE),
    })
    const data = await api<Catalog>("/api/memory?" + params.toString())
    if (seq !== catalogSeq) return
    catalog.value = data
  } catch (caught: any) {
    if (seq !== catalogSeq) return
    catalogError.value = String(caught?.message ?? "无法读取会话目录")
  } finally {
    if (seq === catalogSeq) catalogLoading.value = false
  }
}

function submitCatalogSearch() {
  catalogQuery.value = catalogDraft.value.trim()
  catalogOffset.value = 0
  loadCatalog()
}

function clearCatalogSearch() {
  catalogDraft.value = ""
  catalogQuery.value = ""
  catalogOffset.value = 0
  loadCatalog()
}

function goCatalogPage(direction: -1 | 1) {
  const next = catalogOffset.value + direction * PAGE_SIZE
  if (next < 0) return
  if (direction > 0 && next >= catalogTotal.value) return
  catalogOffset.value = next
  loadCatalog()
}

function personaLabel(item: SessionSummary) {
  return item.last_persona?.name || ""
}

// 删除或恢复后当前页可能越界，回退到最后一页。
async function refreshCatalogAfterMutation() {
  await loadCatalog()
  if (catalogOffset.value > 0 && catalog.value) {
    const total = catalog.value.sessions.total
    if (total <= catalogOffset.value) {
      const lastOffset = Math.max(0, Math.floor((total - 1) / PAGE_SIZE) * PAGE_SIZE)
      if (lastOffset !== catalogOffset.value) {
        catalogOffset.value = lastOffset
        await loadCatalog()
      }
    }
  }
}

// ---------- 会话详情 ----------
const detail = ref<SessionDetail | null>(null)
const detailLoading = ref(false)
const detailError = ref("")
const detailDraft = ref("")
const detailQuery = ref("")
const detailOffset = ref(0)
const selectedId = ref("")
let detailSeq = 0

const selectedTitle = computed(() => (detail.value ? detail.value.name || detail.value.id : selectedId.value))
const detailFrom = computed(() => (detail.value && detail.value.total ? detail.value.offset + 1 : 0))
const detailTo = computed(() => (detail.value ? Math.min(detail.value.offset + detail.value.limit, detail.value.total) : 0))

const renameOpen = ref(false)
const renameDraft = ref("")
const renaming = ref(false)
const deleteConfirm = ref(false)
const deleting = ref(false)
const actionError = ref("")
const actionNotice = ref("")
const notice = ref("")

function isMessage(row: SessionRow) {
  return row?.type === "message"
}

function isUser(row: SessionRow) {
  return row?.role === "user"
}

function messageText(row: SessionRow) {
  return typeof row?.text === "string" ? row.text : ""
}

function rowType(row: SessionRow) {
  return typeof row?.type === "string" && row.type ? row.type : "记录"
}

function otherText(row: SessionRow) {
  if (typeof row?.text === "string") return row.text
  try {
    const raw = JSON.stringify(row)
    if (typeof raw !== "string") return "（无文本内容）"
    return raw.length > 400 ? raw.slice(0, 400) + "…" : raw
  } catch {
    return "（无法序列化该记录）"
  }
}

function rowKey(row: SessionRow, index: number) {
  return typeof row?.id === "string" && row.id ? row.id : "row-" + index
}

function projectionFor(row: SessionRow) {
  if (typeof row?.id !== "string") return undefined
  const list = detail.value ? detail.value.tool_projections : []
  return list.find((item) => item.record_id === row.id)
}

function projectionState(row: SessionRow) {
  const projection = projectionFor(row)
  if (!projection) return ""
  return projection.enabled ? "confirmed" : "pending"
}

const projectionBusyId = ref("")
const projectionExpandedId = ref("")

function toggleProjectionPreview(row: SessionRow) {
  const id = typeof row?.id === "string" ? row.id : ""
  if (!id) return
  projectionExpandedId.value = projectionExpandedId.value === id ? "" : id
}

async function toggleToolProjection(row: SessionRow) {
  const projection = projectionFor(row)
  if (!projection || !selectedId.value || projectionBusyId.value) return
  projectionBusyId.value = projection.record_id
  actionError.value = ""
  actionNotice.value = ""
  try {
    await post("/api/memory/session/tool-projection", {
      id: selectedId.value,
      record_id: projection.record_id,
      revision: projection.revision,
      enabled: !projection.enabled,
    })
    actionNotice.value = projection.enabled
      ? "已恢复这条回复在模型上下文中的原文。"
      : "已隐藏这条回复在模型上下文中的工具标记。"
    await Promise.all([loadDetail(), loadContext()])
  } catch (caught: any) {
    actionError.value = String(caught?.message ?? "切换工具标记投影失败")
  } finally {
    projectionBusyId.value = ""
  }
}

// ---------- 子页签 & 所选会话上下文 ----------
type MemoryTab = 'sessions' | 'context' | 'local-facts' | 'facts' | 'knowledge' | 'summaries' | 'backups'
const memoryTabs: { id: MemoryTab; label: string }[] = [
  { id: 'sessions', label: '会话档案' },
  { id: 'context', label: '上下文与日记' },
  { id: 'local-facts', label: '独立事实' },
  { id: 'facts', label: '共享事实' },
  { id: 'knowledge', label: '检索与共享空间' },
  { id: 'summaries', label: '日记与摘要' },
  { id: 'backups', label: '备份与恢复' },
]
const activeTab = ref<MemoryTab>('sessions')
const currentSessionId = ref('')
const sessionContext = ref<ContextStatus | null>(null)
const contextError = ref('')
const contextLoading = ref(false)
let contextSeq = 0

const activeSessionId = computed(() => selectedId.value || currentSessionId.value || catalogItems.value[0]?.id || '')
const sessionChoices = computed(() => {
  const list = [...catalogItems.value]
  if (currentSessionId.value && !list.some((item) => item.id === currentSessionId.value)) {
    list.unshift({ id: currentSessionId.value, name: currentSessionId.value, last_persona: null, bytes: 0, updated_at: '' })
  }
  return list
})

async function loadCurrentSession() {
  try {
    const cur = await api<{ id?: string }>('/api/session/current')
    currentSessionId.value = typeof cur?.id === 'string' ? cur.id : ''
    if (!selectedId.value && currentSessionId.value) {
      selectedId.value = currentSessionId.value
      loadDetail()
      loadContext()
    }
  } catch {
    // 离线或无当前会话时忽略
  }
}

async function loadContext() {
  const id = activeSessionId.value
  if (!id) {
    sessionContext.value = null
    contextLoading.value = false
    return
  }
  const seq = ++contextSeq
  // 切换档案后先清掉旧档案的上下文，避免把 A 的表单保存到 B。
  sessionContext.value = null
  contextLoading.value = true
  contextError.value = ''
  try {
    const data = await api<ContextStatus>('/api/session/context?id=' + encodeURIComponent(id))
    if (seq !== contextSeq || activeSessionId.value !== id) return
    if (data && typeof data.id === 'string' && data.id !== id) return
    sessionContext.value = data
  } catch (caught: any) {
    if (seq !== contextSeq || activeSessionId.value !== id) return
    sessionContext.value = null
    contextError.value = String(caught?.message ?? '无法读取上下文状态')
  } finally {
    if (seq === contextSeq) contextLoading.value = false
  }
}

const knowledgeRefreshToken = ref(0)

function onContextUpdated(value: ContextStatus) {
  if (!value || value.id !== activeSessionId.value) return
  sessionContext.value = value
  // 额度/策略在「上下文与日记」保存后，让「检索与共享空间」也重新读取同一档案的设置。
  knowledgeRefreshToken.value += 1
  loadCatalog()
}

function onTargetSessionSelect(id: string) {
  if (!id) return
  selectSession(id)
}

async function loadDetail() {
  const id = selectedId.value
  if (!id) {
    detail.value = null
    detailLoading.value = false
    return
  }
  const seq = ++detailSeq
  detailLoading.value = true
  detailError.value = ""
  try {
    const params = new URLSearchParams({
      id,
      offset: String(detailOffset.value),
      limit: String(DETAIL_PAGE_SIZE),
      search: detailQuery.value,
    })
    const data = await api<SessionDetail>("/api/memory/session?" + params.toString())
    if (seq !== detailSeq || selectedId.value !== id) return
    detail.value = data
  } catch (caught: any) {
    if (seq !== detailSeq || selectedId.value !== id) return
    detail.value = null
    detailError.value = String(caught?.message ?? "无法读取会话详情")
  } finally {
    if (seq === detailSeq) detailLoading.value = false
  }
}

function selectSession(id: string) {
  if (selectedId.value === id && detail.value) return
  selectedId.value = id
  detail.value = null
  detailOffset.value = 0
  detailQuery.value = ""
  detailDraft.value = ""
  renameOpen.value = false
  deleteConfirm.value = false
  actionError.value = ""
  actionNotice.value = ""
  notice.value = ""
  sessionContext.value = null
  contextError.value = ""
  loadDetail()
  loadContext()
}

function submitDetailSearch() {
  detailQuery.value = detailDraft.value.trim()
  detailOffset.value = 0
  loadDetail()
}

function clearDetailSearch() {
  detailDraft.value = ""
  detailQuery.value = ""
  detailOffset.value = 0
  loadDetail()
}

function goDetailPage(direction: -1 | 1) {
  if (!detail.value) return
  const next = detailOffset.value + direction * DETAIL_PAGE_SIZE
  if (next < 0) return
  if (direction > 0 && next >= detail.value.total) return
  detailOffset.value = next
  loadDetail()
}

function startRename() {
  renameDraft.value = detail.value?.name || selectedId.value
  renameOpen.value = true
  deleteConfirm.value = false
  actionError.value = ""
  actionNotice.value = ""
}

function cancelRename() {
  renameOpen.value = false
  renameDraft.value = ""
  actionError.value = ""
}

async function submitRename() {
  const targetId = selectedId.value
  if (renaming.value || !targetId) return
  const name = renameDraft.value.trim()
  if (!name) {
    actionError.value = "会话名称不能为空。"
    return
  }
  if ([...name].length > 80) {
    actionError.value = "会话名称不能超过 80 字。"
    return
  }
  renaming.value = true
  actionError.value = ""
  actionNotice.value = ""
  try {
    const result = await post<{ id: string; name: string }>("/api/memory/session/rename", { id: targetId, name })
    if (selectedId.value === targetId) {
      renameOpen.value = false
      actionNotice.value = "会话已改名为「" + result.name + "」。"
      await Promise.all([loadDetail(), loadCatalog()])
    } else {
      await loadCatalog()
    }
  } catch (caught: any) {
    if (selectedId.value === targetId) actionError.value = String(caught?.message ?? "改名失败")
  } finally {
    renaming.value = false
  }
}

function startDelete() {
  deleteConfirm.value = true
  renameOpen.value = false
  actionError.value = ""
  actionNotice.value = ""
}

function cancelDelete() {
  deleteConfirm.value = false
}

async function submitDelete() {
  if (deleting.value || !selectedId.value) return
  const id = selectedId.value
  deleting.value = true
  actionError.value = ""
  try {
    const result = await post<DeleteResult>("/api/memory/session/delete", { id })
    deleteConfirm.value = false
    selectedId.value = ""
    detail.value = null
    detailOffset.value = 0
    detailQuery.value = ""
    detailDraft.value = ""
    notice.value = "会话已移入记忆垃圾箱（副本 " + result.trash_id + "，共 " + result.files + " 个文件）。"
    await refreshCatalogAfterMutation()
  } catch (caught: any) {
    actionError.value = String(caught?.message ?? "删除失败")
  } finally {
    deleting.value = false
  }
}

// ---------- 共享事实 ----------
const facts = ref<FactsData | null>(null)
const factsText = ref("")
const factsSavedText = ref("")
const factsLoading = ref(false)
const factsSaving = ref(false)
const factsError = ref("")
const factsNotice = ref("")

const factsDirty = computed(() => facts.value !== null && factsText.value !== factsSavedText.value)
const factsRevision = computed(() => (facts.value ? facts.value.revision.slice(0, 12) : "—"))
const factsLocalCount = computed(() =>
  factsText.value
    .split(/\r?\n/)
    .filter((line) => {
      const text = line.trim()
      return !!text && !text.startsWith("#")
    }).length,
)
const factsLocalBytes = computed(() => new TextEncoder().encode(factsText.value).length)

async function loadFacts() {
  factsLoading.value = true
  factsError.value = ""
  try {
    const data = await api<FactsData>("/api/memory/facts")
    facts.value = data
    factsText.value = data.text
    factsSavedText.value = data.text
  } catch (caught: any) {
    factsError.value = String(caught?.message ?? "无法读取共享事实")
  } finally {
    factsLoading.value = false
  }
}

async function saveFacts() {
  if (!facts.value || factsSaving.value) return
  factsSaving.value = true
  factsError.value = ""
  factsNotice.value = ""
  try {
    const data = await post<FactsData>("/api/memory/facts", {
      text: factsText.value,
      revision: facts.value.revision,
    })
    facts.value = data
    factsText.value = data.text
    factsSavedText.value = data.text
    factsNotice.value = "共享事实已保存。"
    loadCatalog()
  } catch (caught: any) {
    if (caught?.status === 409)
      factsError.value = "事实已被对话工具或其他编辑修改，请先点击「重新读取」刷新后再保存。"
    else factsError.value = String(caught?.message ?? "保存失败")
  } finally {
    factsSaving.value = false
  }
}

// ---------- 备份与恢复 ----------
const backups = ref<BackupList | null>(null)
const backupsLoading = ref(false)
const backupsError = ref("")
const backupsNotice = ref("")
const backupConfirm = ref(false)
const backupCreating = ref(false)
const restoreConfirmId = ref("")
const restoringId = ref("")

const backupItems = computed<BackupItem[]>(() => (backups.value ? backups.value.items : []))
const validBackups = computed(() => backupItems.value.filter((item) => item.valid))
const restoreBlocked = computed(() => catalogBusy.value || catalogRestoring.value || restoringId.value !== "")
const backupHint = computed(() => {
  if (restoringId.value) return "正在恢复记忆，请稍候。"
  if (catalogRestoring.value) return "正在恢复记忆，暂不可操作。"
  if (catalogBusy.value) return "有对话进行中，恢复可能被拒绝。"
  return "恢复前请确保没有对话正在回复。"
})

async function loadBackups() {
  backupsLoading.value = true
  backupsError.value = ""
  try {
    backups.value = await api<BackupList>("/api/memory/backups")
  } catch (caught: any) {
    backupsError.value = String(caught?.message ?? "无法读取备份列表")
  } finally {
    backupsLoading.value = false
  }
}

function backupMeta(item: BackupItem) {
  return formatTime(item.created_at) + " · " + (item.files ?? 0) + " 个文件 · " + formatBytes(item.bytes)
}

function startBackup() {
  backupConfirm.value = true
  restoreConfirmId.value = ""
  backupsError.value = ""
  backupsNotice.value = ""
}

function cancelBackup() {
  backupConfirm.value = false
}

async function submitBackup() {
  if (backupCreating.value) return
  backupCreating.value = true
  backupsError.value = ""
  backupsNotice.value = ""
  try {
    const info = await post<BackupInfo>("/api/memory/backup")
    backupConfirm.value = false
    backupsNotice.value = "已创建备份 " + info.id + "（" + info.files + " 个文件，" + formatBytes(info.bytes) + "）。"
    await Promise.all([loadBackups(), loadCatalog()])
  } catch (caught: any) {
    backupsError.value = String(caught?.message ?? "创建备份失败")
  } finally {
    backupCreating.value = false
  }
}

function startRestore(id: string) {
  restoreConfirmId.value = id
  backupConfirm.value = false
  backupsError.value = ""
  backupsNotice.value = ""
}

function cancelRestore() {
  restoreConfirmId.value = ""
}

async function submitRestore(id: string) {
  if (restoringId.value) return
  restoringId.value = id
  backupsError.value = ""
  backupsNotice.value = ""
  try {
    const result = await post<RestoreResult>("/api/memory/restore", { id })
    restoreConfirmId.value = ""
    selectedId.value = ""
    detail.value = null
    detailOffset.value = 0
    detailQuery.value = ""
    detailDraft.value = ""
    notice.value =
      "已从备份 " + result.restored_from + " 恢复记忆；恢复前自动备份为 " + (result.safety_backup?.id ?? "—") + "。",
    await Promise.all([loadBackups(), loadCatalog(), loadFacts()])
  } catch (caught: any) {
    backupsError.value = String(caught?.message ?? "恢复失败")
  } finally {
    restoringId.value = ""
  }
}

function refreshAll() {
  notice.value = ""
  loadCatalog()
  loadCurrentSession()
  loadFacts()
  loadBackups()
  if (selectedId.value) loadDetail()
  loadContext()
}

onMounted(() => {
  loadCatalog()
  loadCurrentSession()
  loadFacts()
  loadBackups()
})
</script>

<template>
  <PageHeader
    eyebrow="管理"
    title="记忆管理"
    description="查看与维护本机会话记录、共享事实与记忆备份；删除的会话会移入记忆垃圾箱。"
  >
    <template #actions>
      <Badge variant="secondary" class="tabular-nums">
        {{ catalog ? catalog.sessions.count : "—" }} 个会话
      </Badge>
      <Button variant="outline" size="sm" @click="refreshAll"><Icon name="refresh" />刷新</Button>
    </template>
  </PageHeader>

  <p
    v-if="notice"
    role="status"
    class="mb-4 rounded-lg border border-success/30 bg-success-soft px-3 py-2 text-xs leading-relaxed text-success break-all"
  >
    {{ notice }}
  </p>

  <!-- 规范 5.2：统计卡使用容器查询，不依赖视口宽度 -->
  <section class="@container mb-5">
    <div class="grid grid-cols-2 gap-3 @2xl:grid-cols-4 @4xl:gap-4">
      <StatCard
        label="会话总数"
        :value="catalog ? catalog.sessions.count : '—'"
        :hint="catalog ? '匹配 ' + catalog.sessions.total + ' 个' : '读取中'"
        icon="database"
      />
      <StatCard
        label="记忆体积"
        :value="catalog ? formatBytes(catalog.bytes) : '—'"
        :hint="catalog ? catalog.files + ' 个文件' : '读取中'"
        icon="cube"
      />
      <StatCard
        label="共享事实"
        :value="facts ? facts.count : '—'"
        :hint="facts ? formatBytes(facts.bytes) : '读取中'"
        icon="spark"
      />
      <StatCard
        label="可用备份"
        :value="backups ? validBackups.length : '—'"
        :hint="backups ? '共 ' + backups.items.length + ' 份备份' : '读取中'"
        icon="lock"
      />
    </div>
  </section>

  <!-- 页签与当前查看会话选择 -->
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-3 py-2.5">
    <div role="tablist" aria-label="记忆管理分区" class="flex flex-wrap items-center gap-1">
      <button
        v-for="tab in memoryTabs"
        :key="tab.id"
        type="button"
        role="tab"
        :aria-selected="activeTab === tab.id"
        class="rounded-lg px-3 py-1.5 text-xs font-medium transition-colors"
        :class="activeTab === tab.id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'"
        @click="activeTab = tab.id"
      >
        {{ tab.label }}
      </button>
    </div>
    <div v-if="sessionChoices.length" class="flex min-w-0 items-center gap-2">
      <label for="memory-active-session" class="shrink-0 text-xs text-muted-foreground">查看档案</label>
      <Select
        id="memory-active-session"
        :model-value="activeSessionId"
        class="h-8 w-[210px] text-xs"
        @update:model-value="onTargetSessionSelect"
      >
        <option v-for="item in sessionChoices" :key="item.id" :value="item.id">
          {{ item.name || item.id }}{{ item.id === currentSessionId ? '（当前）' : '' }}
        </option>
      </Select>
    </div>
  </div>

  <!-- 上下文与日记 -->
  <section v-if="activeTab === 'context'" class="@container">
    <MemoryContextPanel
      v-if="activeSessionId"
      :session-id="activeSessionId"
      :context="sessionContext"
      :load-error="contextError"
      :loading="contextLoading"
      :chat-busy="catalogBusy"
      @updated="onContextUpdated"
      @reload="loadContext"
    />
    <Card v-else><CardContent class="py-10 text-center text-xs text-muted-foreground">暂无可选会话档案。</CardContent></Card>
  </section>

  <!-- 独立事实 -->
  <section v-else-if="activeTab === 'local-facts'" class="@container">
    <MemoryLocalFactsPanel v-if="activeSessionId" :session-id="activeSessionId" />
    <Card v-else><CardContent class="py-10 text-center text-xs text-muted-foreground">暂无可选会话档案。</CardContent></Card>
  </section>

  <!-- 记忆检索与共享空间 -->
  <section v-else-if="activeTab === 'knowledge'" class="@container">
    <MemoryKnowledgePanel v-if="activeSessionId" :session-id="activeSessionId" :refresh-token="knowledgeRefreshToken" @saved="loadContext" />
    <Card v-else><CardContent class="py-10 text-center text-xs text-muted-foreground">暂无可选会话档案。</CardContent></Card>
  </section>

  <!-- 日记与摘要 -->
  <section v-else-if="activeTab === 'summaries'" class="@container">
    <MemorySummariesPanel />
  </section>

  <!-- 规范 5.2：左右两栏在 @container 下折叠为单列 -->
  <section v-else-if="activeTab === 'sessions'" class="@container">
    <div class="grid grid-cols-1 gap-4 @4xl:grid-cols-[minmax(0,21rem)_minmax(0,1fr)]">
      <Card class="min-w-0">
        <CardHeader>
          <div class="flex min-w-0 items-center justify-between gap-2">
            <CardTitle>会话目录</CardTitle>
            <Badge variant="secondary" class="shrink-0 tabular-nums">{{ catalog ? catalog.sessions.total : "—" }} 条</Badge>
          </div>
          <CardDescription class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span class="tabular-nums">共 {{ catalog ? catalog.sessions.total : "—" }} 个匹配会话</span>
            <span class="tabular-nums">体积 {{ catalog ? formatBytes(catalog.sessions.bytes) : "—" }}</span>
            <Badge v-if="catalogBusy" variant="warning">有对话进行中</Badge>
            <Badge v-if="catalogRestoring" variant="warning">正在恢复记忆</Badge>
          </CardDescription>
        </CardHeader>
        <CardContent class="flex flex-col gap-3">
          <form class="flex min-w-0 flex-wrap items-center gap-2" @submit.prevent="submitCatalogSearch">
            <div class="min-w-[160px] flex-1">
              <Input
                v-model="catalogDraft"
                type="search"
                placeholder="搜索名称、ID 或消息内容…"
                class="h-8 text-xs"
              />
            </div>
            <Button variant="outline" size="sm" type="submit" :disabled="catalogLoading">
              <Icon name="search" />搜索
            </Button>
            <Button
              v-if="catalogQuery"
              variant="ghost"
              size="sm"
              type="button"
              :disabled="catalogLoading"
              @click="clearCatalogSearch"
            >清除</Button>
          </form>

          <p
            v-if="catalogError"
            role="alert"
            class="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive break-all"
          >
            {{ catalogError }}
          </p>

          <p v-if="catalogLoading && !catalog" class="text-xs text-muted-foreground">正在读取会话目录…</p>
          <p v-else-if="catalog && !catalogItems.length" class="text-xs text-muted-foreground">
            {{ catalogQuery ? "没有匹配该关键字的会话。" : "暂无会话记录。" }}
          </p>
          <div v-else class="max-h-[60vh] min-w-0 overflow-auto pr-1">
            <ul class="flex min-w-0 flex-col gap-1">
              <li v-for="item in catalogItems" :key="item.id" class="min-w-0">
                <button
                  type="button"
                  :aria-current="selectedId === item.id ? 'true' : undefined"
                  class="flex w-full min-w-0 flex-col gap-1 rounded-lg px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  :class="selectedId === item.id ? 'bg-primary-soft text-accent-foreground' : 'hover:bg-accent hover:text-accent-foreground'"
                  @click="selectSession(item.id)"
                >
                  <span class="flex min-w-0 items-center justify-between gap-2">
                    <span class="min-w-0 truncate text-[13px] font-medium">{{ item.name || item.id }}</span>
                    <span class="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                      {{ formatTime(item.updated_at) }}
                    </span>
                  </span>
                  <span v-if="item.name" class="break-all font-mono text-[11px] text-muted-foreground">{{ item.id }}</span>
                  <span class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                    <span v-if="personaLabel(item)" class="min-w-0 truncate">人格：{{ personaLabel(item) }}</span>
                    <span class="tabular-nums">{{ formatBytes(item.bytes) }}</span>
                  </span>
                </button>
              </li>
            </ul>
          </div>
        </CardContent>
        <CardFooter class="justify-between gap-2">
          <span class="min-w-0 text-[11px] tabular-nums text-muted-foreground">
            {{ catalogTotal ? "第 " + catalogFrom + "–" + catalogTo + " 条，共 " + catalogTotal + " 条" : "共 0 条" }}
          </span>
          <div class="flex shrink-0 items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              :disabled="catalogLoading || catalogOffset <= 0"
              @click="goCatalogPage(-1)"
            >上一页</Button>
            <Button
              variant="outline"
              size="sm"
              :disabled="catalogLoading || catalogOffset + PAGE_SIZE >= catalogTotal"
              @click="goCatalogPage(1)"
            >下一页</Button>
          </div>
        </CardFooter>
      </Card>

      <Card v-if="selectedId" class="min-w-0">
        <CardHeader>
          <div class="flex min-w-0 flex-wrap items-start justify-between gap-2">
            <div class="flex min-w-0 flex-col gap-1">
              <CardTitle class="min-w-0 break-all">{{ selectedTitle }}</CardTitle>
              <CardDescription class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <span v-if="detail && detail.name" class="break-all font-mono">{{ selectedId }}</span>
                <span v-if="detail" class="tabular-nums">{{ formatTime(detail.updated_at) }}</span>
                <span v-if="detail" class="tabular-nums">{{ formatBytes(detail.bytes) }}</span>
              </CardDescription>
            </div>
            <div v-if="detail" class="flex shrink-0 flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                :disabled="detailLoading || renaming || deleting"
                @click="startRename"
              >重命名</Button>
              <Button
                variant="outline"
                size="sm"
                class="text-destructive hover:text-destructive"
                :disabled="detailLoading || renaming || deleting"
                @click="startDelete"
              >删除会话</Button>
            </div>
          </div>
        </CardHeader>
        <CardContent class="flex flex-col gap-3">
          <form
            v-if="renameOpen"
            class="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3"
            @submit.prevent="submitRename"
          >
            <label class="flex flex-col gap-1.5">
              <span class="text-xs font-medium text-foreground">会话名称</span>
              <Input
                v-model="renameDraft"
                :disabled="renaming"
                placeholder="输入 1–80 字的单行名称"
                class="h-8 text-xs"
              />
            </label>
            <div class="flex flex-wrap items-center justify-end gap-2">
              <Button variant="outline" size="sm" type="button" :disabled="renaming" @click="cancelRename">取消</Button>
              <Button size="sm" type="submit" :disabled="renaming">
                <Icon name="check" />{{ renaming ? "保存中…" : "保存名称" }}
              </Button>
            </div>
          </form>

          <div
            v-if="deleteConfirm"
            role="alert"
            class="flex flex-col gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3"
          >
            <p class="break-all text-xs leading-relaxed text-destructive">
              确认删除会话「{{ detail && detail.name ? detail.name : selectedId }}」？删除后文件会移入记忆垃圾箱，并从会话目录中移除。
            </p>
            <div class="flex flex-wrap items-center justify-end gap-2">
              <Button variant="outline" size="sm" :disabled="deleting" @click="cancelDelete">取消</Button>
              <Button variant="destructive" size="sm" :disabled="deleting" @click="submitDelete">
                <Icon name="alert" />{{ deleting ? "删除中…" : "确认删除" }}
              </Button>
            </div>
          </div>

          <p
            v-if="actionError"
            role="alert"
            class="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive break-all"
          >
            {{ actionError }}
          </p>
          <p
            v-if="actionNotice"
            role="status"
            class="rounded-lg border border-success/30 bg-success-soft px-3 py-2 text-xs leading-relaxed text-success break-all"
          >
            {{ actionNotice }}
          </p>
          <p
            v-if="detailError"
            role="alert"
            class="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive break-all"
          >
            {{ detailError }}
          </p>

          <form class="flex min-w-0 flex-wrap items-center gap-2" @submit.prevent="submitDetailSearch">
            <div class="min-w-[160px] flex-1">
              <Input
                v-model="detailDraft"
                type="search"
                placeholder="在当前会话记录中搜索…"
                class="h-8 text-xs"
              />
            </div>
            <Button variant="outline" size="sm" type="submit" :disabled="detailLoading">
              <Icon name="search" />搜索
            </Button>
            <Button
              v-if="detailQuery"
              variant="ghost"
              size="sm"
              type="button"
              :disabled="detailLoading"
              @click="clearDetailSearch"
            >清除</Button>
          </form>

          <p v-if="detailLoading && !detail" class="text-xs text-muted-foreground">正在读取会话记录…</p>

          <div
            v-if="detail && detail.warnings.length"
            class="flex flex-col gap-1 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-[11px] leading-relaxed text-warning"
          >
            <p v-for="(warning, index) in detail.warnings" :key="index" class="break-all">{{ warning }}</p>
          </div>

          <p v-if="detail && !detail.items.length" class="text-xs text-muted-foreground">
            {{ detailQuery ? "没有匹配该关键字的记录。" : "该会话没有记录。" }}
          </p>
          <div v-else-if="detail" class="flex min-w-0 flex-col gap-2.5">
            <div v-for="(row, index) in detail.items" :key="rowKey(row, index)" class="min-w-0">
              <div
                v-if="isMessage(row)"
                class="flex min-w-0 flex-col gap-1"
                :class="isUser(row) ? 'items-end' : 'items-start'"
              >
                <div
                  class="flex max-w-[85%] min-w-0 flex-col gap-1 rounded-2xl px-3 py-2 @3xl:max-w-[75%]"
                  :class="isUser(row) ? 'rounded-br-sm bg-primary text-primary-foreground' : 'rounded-bl-sm border border-border bg-card text-card-foreground'"
                >
                  <div
                    class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] leading-none"
                    :class="isUser(row) ? 'text-primary-foreground/80' : 'text-muted-foreground'"
                  >
                    <span class="font-medium">{{ roleLabel(row.role) }}</span>
                    <span
                      v-if="typeof row.persona_name === 'string' && row.persona_name"
                      class="min-w-0 break-all"
                    >{{ row.persona_name }}</span>
                    <span class="tabular-nums">{{ formatTime(row.ts) }}</span>
                    <Badge v-if="projectionState(row) === 'confirmed'" variant="success">已隐藏工具标记</Badge>
                    <Badge v-else-if="projectionState(row) === 'pending'" variant="outline">可隐藏工具标记</Badge>
                  </div>
                  <p class="whitespace-pre-wrap break-all text-sm leading-relaxed">{{ messageText(row) }}</p>
                  <div
                    v-if="projectionFor(row)"
                    class="mt-1.5 flex flex-col gap-1.5 rounded-lg border border-border/70 bg-background/80 p-2 text-xs text-foreground"
                  >
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        class="text-left text-[11px] font-medium text-primary underline underline-offset-2"
                        @click="toggleProjectionPreview(row)"
                      >
                        {{ projectionExpandedId === row.id ? '收起模型上下文预览' : projectionFor(row)?.enabled ? '查看已隐藏工具标记的上下文' : '预览隐藏工具标记后的上下文' }}
                      </button>
                      <Button
                        variant="outline"
                        size="sm"
                        :disabled="projectionBusyId === row.id"
                        @click="toggleToolProjection(row)"
                      >
                        {{ projectionBusyId === row.id ? '提交中…' : projectionFor(row)?.enabled ? '恢复原文' : '隐藏工具标记' }}
                      </Button>
                    </div>
                    <pre
                      v-if="projectionExpandedId === row.id"
                      class="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-muted/60 p-2 font-mono text-[11px] leading-relaxed text-muted-foreground"
                    >{{ projectionFor(row)?.text }}</pre>
                  </div>
                </div>
              </div>
              <div v-else class="min-w-0 rounded-lg border border-border bg-muted/50 px-3 py-2">
                <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                  <Badge variant="outline">{{ rowType(row) }}</Badge>
                  <span class="tabular-nums">{{ formatTime(row.ts) }}</span>
                </div>
                <p class="mt-1 whitespace-pre-wrap break-all text-xs leading-relaxed text-muted-foreground">
                  {{ otherText(row) }}
                </p>
              </div>
            </div>
          </div>
        </CardContent>
        <CardFooter v-if="detail && detail.total > 0" class="justify-between gap-2">
          <span class="min-w-0 text-[11px] tabular-nums text-muted-foreground">
            第 {{ detailFrom }}–{{ detailTo }} 条，共 {{ detail.total }} 条
          </span>
          <div class="flex shrink-0 items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              :disabled="detailLoading || detailOffset <= 0"
              @click="goDetailPage(-1)"
            >上一页</Button>
            <Button
              variant="outline"
              size="sm"
              :disabled="detailLoading || detailOffset + DETAIL_PAGE_SIZE >= detail.total"
              @click="goDetailPage(1)"
            >下一页</Button>
          </div>
        </CardFooter>
      </Card>

      <Card v-else class="min-w-0">
        <CardContent class="flex flex-col items-center gap-2 py-12 text-center">
          <span class="grid size-11 place-items-center rounded-lg bg-muted text-muted-foreground">
            <Icon name="database" class="size-5" />
          </span>
          <p class="text-sm font-semibold">选择一个会话查看详情</p>
          <p class="max-w-[40ch] text-xs leading-relaxed text-muted-foreground">
            在左侧会话目录中点选会话后，这里会显示消息记录，并支持改名与删除。
          </p>
        </CardContent>
      </Card>
    </div>
  </section>

  <section v-else-if="activeTab === 'facts' || activeTab === 'backups'" class="@container">
    <div class="grid grid-cols-1 gap-4">
      <Card v-if="activeTab === 'facts'" class="min-w-0">
        <CardHeader>
          <div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <CardTitle>共享事实</CardTitle>
            <div class="flex shrink-0 items-center gap-2">
              <Badge v-if="factsDirty" variant="warning">未保存</Badge>
              <Badge variant="secondary" class="tabular-nums">{{ facts ? facts.count : "—" }} 条</Badge>
            </div>
          </div>
          <CardDescription>
            每行一条事实，以 # 开头的行视为注释。保存时会带上读取到的 revision；若被对话工具或其他编辑修改，会提示刷新后重试。
          </CardDescription>
          <p v-if="facts" class="text-[11px] leading-normal tabular-nums text-muted-foreground">
            更新于 {{ formatTime(facts.updated_at) }} · {{ formatBytes(facts.bytes) }} · revision {{ factsRevision }}
          </p>
        </CardHeader>
        <CardContent class="flex flex-col gap-3">
          <p
            v-if="factsError"
            role="alert"
            class="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive break-all"
          >
            {{ factsError }}
          </p>
          <p
            v-if="factsNotice"
            role="status"
            class="rounded-lg border border-success/30 bg-success-soft px-3 py-2 text-xs leading-relaxed text-success break-all"
          >
            {{ factsNotice }}
          </p>
          <p v-if="factsLoading && !facts" class="text-xs text-muted-foreground">正在读取共享事实…</p>
          <Textarea
            v-model="factsText"
            :rows="14"
            :disabled="!facts || factsLoading || factsSaving"
            placeholder="每行一条事实，例如：用户偏好简短的中文回复。"
            class="font-mono text-xs"
          />
          <p class="text-[11px] leading-normal tabular-nums text-muted-foreground">
            当前编辑：{{ factsLocalCount }} 条 · {{ formatBytes(factsLocalBytes) }}
          </p>
        </CardContent>
        <CardFooter class="flex-wrap justify-between gap-2">
          <span class="min-w-0 text-[11px] leading-normal text-muted-foreground">最多 32 KiB，每行不超过 2000 字。</span>
          <div class="flex shrink-0 items-center gap-2">
            <Button variant="outline" size="sm" :disabled="factsLoading || factsSaving" @click="loadFacts">
              <Icon name="refresh" />重新读取
            </Button>
            <Button size="sm" :disabled="!facts || !factsDirty || factsSaving" @click="saveFacts">
              <Icon name="check" />{{ factsSaving ? "保存中…" : "保存事实" }}
            </Button>
          </div>
        </CardFooter>
      </Card>

      <Card v-if="activeTab === 'backups'" class="min-w-0">
        <CardHeader>
          <div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <CardTitle>记忆备份</CardTitle>
            <Badge variant="secondary" class="tabular-nums">{{ backups ? validBackups.length : "—" }} 份可用</Badge>
          </div>
          <CardDescription>
            备份当前记忆目录；恢复会先校验备份并自动创建一份安全备份，再整体替换当前记忆。
          </CardDescription>
          <p v-if="backups && backups.directory" class="break-all font-mono text-[11px] leading-normal text-muted-foreground">
            {{ backups.directory }}
          </p>
        </CardHeader>
        <CardContent class="flex flex-col gap-3">
          <p
            v-if="backupsError"
            role="alert"
            class="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive break-all"
          >
            {{ backupsError }}
          </p>
          <p
            v-if="backupsNotice"
            role="status"
            class="rounded-lg border border-success/30 bg-success-soft px-3 py-2 text-xs leading-relaxed text-success break-all"
          >
            {{ backupsNotice }}
          </p>

          <div v-if="backupConfirm" role="alert" class="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3">
            <p class="text-xs leading-relaxed text-foreground">确认立即创建一份完整的记忆备份？</p>
            <div class="flex flex-wrap items-center justify-end gap-2">
              <Button variant="outline" size="sm" :disabled="backupCreating" @click="cancelBackup">取消</Button>
              <Button size="sm" :disabled="backupCreating" @click="submitBackup">
                <Icon name="check" />{{ backupCreating ? "备份中…" : "确认创建" }}
              </Button>
            </div>
          </div>

          <p v-if="backupsLoading && !backups" class="text-xs text-muted-foreground">正在读取备份列表…</p>
          <p v-else-if="backups && !backupItems.length" class="text-xs text-muted-foreground">暂无备份。</p>
          <ul v-else-if="backups" class="flex min-w-0 flex-col divide-y divide-border">
            <li v-for="item in backupItems" :key="item.id" class="flex min-w-0 flex-col gap-1.5 py-2.5 first:pt-0 last:pb-0">
              <div class="flex min-w-0 flex-wrap items-center gap-2">
                <span class="min-w-0 break-all font-mono text-[11px] text-foreground">{{ item.id }}</span>
                <Badge v-if="item.valid" variant="secondary">{{ kindLabel(item.kind) }}</Badge>
                <Badge v-if="item.valid && item.includes_personas" variant="outline">含人格</Badge>
                <Badge v-if="!item.valid" variant="destructive">无法读取</Badge>
                <Button
                  v-if="item.valid"
                  variant="outline"
                  size="sm"
                  class="ml-auto shrink-0"
                  :disabled="restoreBlocked || restoreConfirmId !== '' || backupCreating || backupConfirm"
                  @click="startRestore(item.id)"
                >恢复</Button>
              </div>
              <p v-if="item.valid" class="min-w-0 text-[11px] tabular-nums text-muted-foreground">{{ backupMeta(item) }}</p>
              <p v-else class="break-all text-[11px] leading-relaxed text-destructive">{{ item.error || "备份无法读取" }}</p>
              <div
                v-if="restoreConfirmId === item.id"
                role="alert"
                class="flex flex-col gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-2.5"
              >
                <p class="break-all text-xs leading-relaxed text-destructive">
                  确认用备份「{{ item.id }}」覆盖当前记忆？恢复前会自动创建一份安全备份。
                </p>
                <div class="flex flex-wrap items-center justify-end gap-2">
                  <Button variant="outline" size="sm" :disabled="restoringId !== ''" @click="cancelRestore">取消</Button>
                  <Button variant="destructive" size="sm" :disabled="restoringId !== ''" @click="submitRestore(item.id)">
                    <Icon name="alert" />{{ restoringId === item.id ? "恢复中…" : "确认恢复" }}
                  </Button>
                </div>
              </div>
            </li>
          </ul>
        </CardContent>
        <CardFooter class="flex-wrap justify-between gap-2">
          <span class="min-w-0 text-[11px] leading-normal text-muted-foreground">{{ backupHint }}</span>
          <Button
            variant="outline"
            size="sm"
            class="shrink-0"
            :disabled="backupCreating || backupConfirm || restoringId !== ''"
            @click="startBackup"
          >
            <Icon name="plus" />{{ backupCreating ? "正在备份…" : "创建备份" }}
          </Button>
        </CardFooter>
      </Card>
    </div>
  </section>
</template>
