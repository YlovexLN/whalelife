<script setup vapor lang="ts">
/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import PageHeader from '@/components/layout/PageHeader.vue'
import Alert from '@/components/ui/Alert.vue'
import Badge from '@/components/ui/Badge.vue'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import CardContent from '@/components/ui/CardContent.vue'
import CardDescription from '@/components/ui/CardDescription.vue'
import CardFooter from '@/components/ui/CardFooter.vue'
import CardHeader from '@/components/ui/CardHeader.vue'
import CardTitle from '@/components/ui/CardTitle.vue'
import ConfirmBar from '@/components/ui/ConfirmBar.vue'
import PackageProgressBar from '@/components/PackageProgressBar.vue'
import Icon from '@/components/ui/Icon.vue'
import Input from '@/components/ui/Input.vue'
import { api, post } from '@/lib/api'
import { marketTarget } from '@/lib/router'
import { communityPlanFor as communityPlanForEntry, matchingUpdate, removalBackupNotes, repositoryConflictIds, sameRepository } from '@/lib/store-plan'

const emit = defineEmits<{ (event: 'refresh'): void }>()

// 接口字段按源码核实：core/web.ts 路由 + core/official-plugins.ts 的 plan()/list()/apply()，
// core/community-packages.ts 的 list()/preview()，core/plugin-updates.ts 的 Notice。
type CatalogEntry = {
  id: string
  version?: string
  name?: string
  author?: string
  description?: string
  repository?: string
  installation?: string
  feedback?: string
  dependencies?: string[]
  icon?: string
  stars?: number
  collected?: string
}
type Catalog = { official?: unknown; community?: unknown }
// 步骤动作来自 official-plugins.ts 的 Step.action；plan.action 只取 install/uninstall/update/null。
type PlanStep = { id: string; name: string; version: string; action: string }
type PlanComponent = { name: string; version: string; repository: string }
type NamedPlugin = { id: string; name: string }
type RemovalBackup = { directory: string; fileCount: number; extraPlugins?: NamedPlugin[] }
type Plan = {
  id: string
  runtimeId?: string
  name?: string
  description?: string | null
  repository?: string | null
  installation?: string | null
  version?: string | null
  installedVersion?: string | null
  installed?: boolean
  recognized?: boolean
  enabled?: boolean
  status?: string | null
  action?: string | null
  label?: string
  buttonLabel?: string
  steps?: PlanStep[]
  components?: PlanComponent[]
  reason?: string
  upgradeUrl?: string
  planKey?: string
  bundledPlugins?: NamedPlugin[]
  removalBackup?: RemovalBackup
}
type OfficialResponse = { plugins?: unknown; recognizedRuntimeIds?: unknown; incomplete?: boolean }
type CommunityResponse = { plugins?: unknown }
type ManageItem = { id: string; name?: string; version?: string }
type UpdateNotice = {
  id: string
  runtimeId?: string
  repository?: string
  installedVersion?: string
  latestVersion: string
  url?: string
  source: 'official' | 'community'
}
type UpdatesResponse = { updates?: unknown; checked?: boolean; incomplete?: boolean }
type ApplyResult = { ok?: boolean; message?: string; backupPath?: string }

type Source = 'official' | 'community'
type Row = {
  key: string
  id: string
  runtimeId: string
  source: Source
  name: string
  description: string
  repository: string
  installation: string
  dependencies: string[]
  installed: boolean
  enabled: boolean
  recognized: boolean
  status: string
  installedVersion: string
  listedVersion: string
  action: string | null
  label: string
  steps: PlanStep[]
  components: PlanComponent[]
  reason: string
  planKey: string
  hasPlan: boolean
  iconUrl: string
  update: UpdateNotice | null
  officialBuild: boolean
}
type Pending = {
  key: string
  kind: 'install' | 'uninstall' | 'update'
  source: Source
  id: string
  name: string
  message: string
  confirmLabel: string
  tone: 'danger' | 'warning'
  planKey: string
  version: string
}

const catalog = ref<Catalog | null>(null)
const official = ref<OfficialResponse | null>(null)
const community = ref<CommunityResponse | null>(null)
const manage = ref<{ plugins?: unknown } | null>(null)
const updates = ref<UpdatesResponse | null>(null)

const loading = ref(true)
const checking = ref(false)
const busy = ref(false)
const view = ref<'official' | 'community' | 'installed'>('official')
const query = ref('')
const expanded = ref<Record<string, boolean>>({})
const pending = ref<Pending | null>(null)
const error = ref('')
const notice = ref('')
const catalogError = ref('')
const officialError = ref('')
const communityError = ref('')
const manageError = ref('')
const updatesError = ref('')
const brokenIcons = ref<Record<string, boolean>>({})
const highlightedKey = ref('')
const missingTarget = ref('')

// 与 core/ui/community-icons.js + market/assets/catalog-validation.js 对齐：
// 只接受合法的 SHA-256 社区图标路径（assets/community-icons/<sha>.png、/market/assets/community-icons/<sha>.png 或白名单 HTTPS）。
const REVIEWED_ICON_RE = /^(?:\/?market\/)?assets\/community-icons\/([0-9a-f]{64})\.png$/
const SAFE_ICON_ORIGIN = 'https://raw.githubusercontent.com'
const SAFE_ICON_PATH_RE = /^\/iinukami\/whalelife\/main\/market\/assets\/community-icons\/([0-9a-f]{64})\.png$/

function safeCommunityIconUrl(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  const rel = REVIEWED_ICON_RE.exec(trimmed)
  if (rel) return '/api/market-icons/' + rel[1] + '.png'
  try {
    const url = new URL(trimmed)
    if (url.origin === SAFE_ICON_ORIGIN && !url.search && !url.hash) {
      const match = SAFE_ICON_PATH_RE.exec(url.pathname)
      if (match) return '/api/market-icons/' + match[1] + '.png'
    }
  } catch {
    return ''
  }
  return ''
}

function rowIconUrl(row: Row): string {
  if (!row.iconUrl || brokenIcons.value[row.iconUrl]) return ''
  return row.iconUrl
}

function markIconBroken(url: string) {
  if (!url || brokenIcons.value[url]) return
  brokenIcons.value = { ...brokenIcons.value, [url]: true }
}

function text(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function asArray(value: unknown): any[] {
  return Array.isArray(value) ? value : []
}

function asEntries(value: unknown): CatalogEntry[] {
  return asArray(value).filter((item) => item && typeof item === 'object' && typeof item.id === 'string')
}

function asPlans(value: unknown): Plan[] {
  return asArray(value).filter((item) => item && typeof item === 'object' && typeof item.id === 'string')
}

function asSteps(value: unknown): PlanStep[] {
  return asArray(value).filter((item) => item && typeof item === 'object' && typeof item.id === 'string')
}

function asComponents(value: unknown): PlanComponent[] {
  return asArray(value).filter((item) => item && typeof item === 'object' && typeof item.name === 'string')
}

function asNamed(value: unknown): NamedPlugin[] {
  return asArray(value).filter((item) => item && typeof item === 'object' && typeof item.id === 'string')
}

function failureText(caught: any) {
  return String(caught?.message ?? caught ?? '操作失败')
}

// 409 表示计划或审核记录已变化：先给出可执行提示，再保留后端原文。
function fail(caught: any) {
  const detail = failureText(caught)
  error.value = Number(caught?.status) === 409 ? '计划已变化，请刷新后重试（' + detail + '）' : detail
}

async function loadCatalog() {
  catalogError.value = ''
  try {
    catalog.value = await api<Catalog>('/api/market-catalog')
    return
  } catch (caught: any) {
    // 主干同源静态副本不需要登录 Cookie，作为已发布目录读取失败时的兜底。
    try {
      catalog.value = await api<Catalog>('/market/catalog.json')
      return
    } catch {
      catalogError.value = failureText(caught)
    }
  }
}

async function loadOfficial() {
  officialError.value = ''
  try {
    official.value = await api<OfficialResponse>('/api/official-plugins')
  } catch (caught: any) {
    officialError.value = failureText(caught)
  }
}

async function loadCommunity() {
  communityError.value = ''
  try {
    community.value = await api<CommunityResponse>('/api/community-plugins')
  } catch (caught: any) {
    communityError.value = failureText(caught)
  }
}

async function loadManage() {
  manageError.value = ''
  try {
    manage.value = await api<{ plugins?: unknown }>('/api/community-plugins/manage')
  } catch (caught: any) {
    manageError.value = failureText(caught)
  }
}

async function loadUpdates() {
  updatesError.value = ''
  try {
    updates.value = await api<UpdatesResponse>('/api/plugin-updates')
  } catch (caught: any) {
    updatesError.value = failureText(caught)
  }
}

async function load() {
  loading.value = true
  error.value = ''
  notice.value = ''
  await Promise.all([loadCatalog(), loadOfficial(), loadCommunity(), loadManage(), loadUpdates()])
  loading.value = false
}

async function refresh() {
  // 主干 v0.1.34：下载/安装期间商店与插件管理保持可用，允许刷新读取列表和进度（后端用插件读取不阻塞传输）。
  if (loading.value) return
  pending.value = null
  await load()
}

async function checkUpdates() {
  if (checking.value || loading.value || busy.value) return
  checking.value = true
  error.value = ''
  notice.value = ''
  try {
    // 该接口会联网核对已发布清单，结果同时用于卡片上的「更新到 vX」。
    // 该路由要求 application/json，post() 只在 body 非空时设置，因此显式传空对象。
    updates.value = await post<UpdatesResponse>('/api/plugin-updates/check', {})
    await Promise.all([loadOfficial(), loadManage()])
    const count = updateList.value.length
    notice.value = count ? '已检查更新：' + String(count) + ' 个插件有新版本。' : '已检查更新：当前没有可用更新。'
  } catch (caught: any) {
    fail(caught)
  } finally {
    checking.value = false
  }
}

const catalogOfficial = computed<CatalogEntry[]>(() => asEntries(catalog.value?.official))
const catalogCommunity = computed<CatalogEntry[]>(() => asEntries(catalog.value?.community))
const officialPlans = computed<Plan[]>(() => asPlans(official.value?.plugins))
const communityPlans = computed<Plan[]>(() => asPlans(community.value?.plugins))
const manageItems = computed<ManageItem[]>(() =>
  asArray(manage.value?.plugins).filter((item) => item && typeof item.id === 'string'),
)
const updateList = computed<UpdateNotice[]>(() =>
  asArray(updates.value?.updates).filter(
    (item) => item && typeof item.id === 'string' && typeof item.latestVersion === 'string' && (item.source === 'official' || item.source === 'community'),
  ),
)
const updatesCount = computed(() => updateList.value.length)

const entryNames = computed(() => {
  const names = new Map<string, string>()
  for (const entry of [...catalogOfficial.value, ...catalogCommunity.value]) names.set(entry.id, text(entry.name) || entry.id)
  for (const plan of [...officialPlans.value, ...communityPlans.value]) if (!names.has(plan.id)) names.set(plan.id, text(plan.name) || plan.id)
  return names
})

// 更新通知必须同时满足来源、ID、仓库与已装版本（判定在 lib/store-plan.ts）。
function updateFor(source: Source, id: string, runtimeId: string, repository: string, installedVersion: string) {
  return matchingUpdate(updateList.value, source, id, runtimeId, repository, installedVersion)
}

// recognizedRuntimeIds 由主干核对程序文件归属得出，可证明手动分发的官方发行包。
function isOfficialBuild(runtimeId: string) {
  return asArray(official.value?.recognizedRuntimeIds).some((id) => id === runtimeId)
}

// 仓库指纹：只用于区分同 ID 不同来源的卡片 key，不参与任何请求。
function repositoryFingerprint(repository: string) {
  const value = repository.trim()
  if (!value) return 'none'
  let hash = 0
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) % 0xffffffff
  }
  return hash.toString(36)
}

function makeRow(source: Source, entry: CatalogEntry | null, plan: Plan | null, installedHint = ''): Row {
  const id = text(plan?.id) || text(entry?.id)
  const runtimeId = text(plan?.runtimeId) || id
  const installedVersion = text(plan?.installedVersion) || installedHint
  const installed = plan?.installed === true || Boolean(installedHint) || plan?.action === 'installed'
  const listedVersion = text(entry?.version) || (installed ? '' : text(plan?.version))
  return {
    // 同 ID 可能同时存在目录条目（甲仓库）与本地计划（乙仓库）：key 带上仓库指纹，避免两张卡共用同一个 key。
    key: source + ':' + runtimeId + ':' + repositoryFingerprint(text(entry?.repository) || text(plan?.repository)),
    id,
    runtimeId,
    source,
    name: text(entry?.name) || text(plan?.name) || id,
    description: text(entry?.description) || text(plan?.description),
    repository: text(entry?.repository) || text(plan?.repository),
    installation: text(entry?.installation) || text(plan?.installation),
    dependencies: asArray(entry?.dependencies).filter((item) => typeof item === 'string'),
    installed,
    enabled: plan?.enabled === true,
    recognized: plan?.recognized === true,
    status: text(plan?.status),
    installedVersion,
    listedVersion,
    action: typeof plan?.action === 'string' ? plan.action : null,
    label: text(plan?.buttonLabel) || text(plan?.label),
    steps: asSteps(plan?.steps),
    components: asComponents(plan?.components),
    reason: text(plan?.reason),
    planKey: text(plan?.planKey),
    hasPlan: plan !== null,
    iconUrl: source === 'community' ? safeCommunityIconUrl(entry?.icon) : '',
    update: updateFor(source, id, runtimeId, text(entry?.repository) || text(plan?.repository), installedVersion),
    officialBuild: source === 'official' || isOfficialBuild(runtimeId),
  }
}

function entryById(entries: CatalogEntry[], id: string) {
  return entries.find((entry) => entry.id === id) ?? null
}

const officialRows = computed<Row[]>(() => {
  const byId = new Map(officialPlans.value.map((plan) => [plan.id, plan]))
  const used = new Set<string>()
  const rows: Row[] = []
  for (const entry of catalogOfficial.value) {
    const plan = byId.get(entry.id) ?? null
    if (plan) used.add(plan.id)
    rows.push(makeRow('official', entry, plan))
  }
  // 目录未收录但本机已有计划条目的顶层插件（例如目录已移除的旧发行包）。
  for (const plan of officialPlans.value) {
    if (used.has(plan.id)) continue
    if (text(plan.runtimeId) && plan.runtimeId !== plan.id) continue
    rows.push(makeRow('official', null, plan))
  }
  return rows
})

// 社区目录条目与审核计划必须来自同一仓库：同 ID 异仓库的计划不能用于一键安装。
// 判定逻辑在 lib/store-plan.ts，与旧控制台 plugin-store.js 的 localPlan 一致。
function communityPlanFor(entry: CatalogEntry): Plan | null {
  return communityPlanForEntry(entry, communityPlans.value)
}

// 目录条目存在同 ID 但仓库不同的计划：仓库冲突时不提供一键安装，避免把乙的 planKey 用到甲的条目上。
const communityConflictIds = computed(() =>
  repositoryConflictIds(
    catalogCommunity.value.filter((entry) => typeof entry.id === 'string' && entry.id) as (CatalogEntry & { id: string })[],
    communityPlans.value,
  ),
)

const communityRows = computed<Row[]>(() => {
  const used = new Set<string>()
  const catalogIds = new Set(catalogCommunity.value.map((entry) => entry.id))
  const rows: Row[] = []
  for (const entry of catalogCommunity.value) {
    const plan = communityPlanFor(entry)
    if (plan) used.add(plan.id)
    rows.push(makeRow('community', entry, plan))
  }
  for (const plan of communityPlans.value) {
    if (used.has(plan.id)) continue
    // 目录里已有同 ID 条目但仓库对不上：不再单列一张计划卡，避免出现两个同名条目的歧义入口。
    if (catalogIds.has(plan.id)) continue
    if (communityConflictIds.value.has(plan.id)) continue
    // 目录里没有该条目：仍展示本机计划（可能已下架）。
    rows.push(makeRow('community', null, plan))
  }
  return rows
})

const installedRows = computed<Row[]>(() => {
  const rows: Row[] = []
  for (const plan of officialPlans.value) {
    if (plan.installed !== true) continue
    rows.push(makeRow('official', entryById(catalogOfficial.value, plan.id), plan))
  }
  const managed = new Set<string>()
  for (const item of manageItems.value) {
    managed.add(item.id)
    const catalogEntry = entryById(catalogCommunity.value, item.id)
    const plan = catalogEntry
      ? communityPlanFor(catalogEntry)
      : (communityPlans.value.find((entry) => entry.id === item.id) ?? null)
    const entry: CatalogEntry = {
      ...(catalogEntry ?? {}),
      id: item.id,
      name: text(item.name) || item.id,
    }
    rows.push(makeRow('community', entry, plan, text(item.version)))
  }
  // 已装但管理列表未覆盖的社区计划（例如审核记录已撤回），仍然允许查看与卸载。
  for (const plan of communityPlans.value) {
    if (managed.has(plan.id) || plan.installed !== true) continue
    const catalogEntry = entryById(catalogCommunity.value, plan.id)
    const matched = catalogEntry ? communityPlanFor(catalogEntry) : plan
    if (!matched) continue
    rows.push(makeRow('community', catalogEntry, matched, text(plan.installedVersion)))
  }
  return rows
})

const tabs = computed(() => [
  { id: 'official' as const, label: '官方插件', count: officialRows.value.length },
  { id: 'community' as const, label: '社区插件', count: communityRows.value.length },
  { id: 'installed' as const, label: '已安装', count: installedRows.value.length },
])

const visibleRows = computed<Row[]>(() => {
  const rows = view.value === 'community' ? communityRows.value : view.value === 'installed' ? installedRows.value : officialRows.value
  const keyword = query.value.trim().toLowerCase()
  if (!keyword) return rows
  return rows.filter((row) =>
    [row.name, row.id, row.runtimeId, row.description].some((value) => value.toLowerCase().includes(keyword)),
  )
})

const listErrors = computed(() => {
  const items: { key: string; text: string }[] = []
  if (officialError.value) items.push({ key: 'official', text: officialError.value })
  if (communityError.value) items.push({ key: 'community', text: communityError.value })
  if (manageError.value) items.push({ key: 'manage', text: manageError.value })
  if (updatesError.value) items.push({ key: 'updates', text: updatesError.value })
  return items
})

const incompleteNotes = computed(() => {
  const notes: string[] = []
  if (official.value?.incomplete) notes.push('部分官方插件的程序文件清单暂时无法核对，列表可能不完整。')
  if (updates.value?.incomplete) notes.push('部分更新信息暂时无法获取，检查结果可能不完整。')
  return notes
})

const pendingKey = computed(() => pending.value?.key ?? '')
const pendingMessage = computed(() => pending.value?.message ?? '')
const pendingConfirmLabel = computed(() => pending.value?.confirmLabel ?? '确认')
const pendingTone = computed<'danger' | 'warning'>(() => pending.value?.tone ?? 'danger')

const stepVerbs: Record<string, string> = { install: '安装', enable: '启用', reuse: '沿用', uninstall: '卸载', update: '更新' }

function verb(action: string) {
  return stepVerbs[action] ?? action
}

function versionText(row: Row) {
  const parts: string[] = []
  if (row.installedVersion) parts.push('已装 v' + row.installedVersion)
  if (row.listedVersion && row.listedVersion !== row.installedVersion) parts.push('可用 v' + row.listedVersion)
  if (!parts.length) parts.push('版本未提供')
  return parts.join(' · ')
}

function dependencyText(row: Row) {
  if (!row.dependencies.length) return ''
  return row.dependencies.map((id) => entryNames.value.get(id) ?? id).join('、')
}

function badgeLabel(row: Row) {
  if (row.update) return '有更新'
  if (row.installed) {
    if (row.status === 'failed') return '故障'
    if (row.status === 'blocked') return '被阻止'
    if (!row.enabled) return '已停用'
    return '已安装'
  }
  if (row.action === 'blocked') return '暂不可装'
  if (row.action === 'install') return '可安装'
  if (row.reason) return '条件未满足'
  return '未安装'
}

function badgeTone(row: Row): 'success' | 'warning' | 'destructive' | 'outline' {
  if (row.update) return 'warning'
  if (row.installed) {
    if (row.status === 'failed' || row.status === 'blocked') return 'destructive'
    return row.enabled ? 'success' : 'warning'
  }
  return 'outline'
}

// 已安装条目始终允许请求卸载预览（与旧控制台一致：本地改过的官方插件 recognized=false、action=null，
// 但独立卸载预览仍能给出带备份的计划）。能否真正卸载以主干预览结果为准。
function canUninstall(row: Row) {
  if (!row.installed && row.action !== 'installed' && row.action !== 'uninstall') return false
  return true
}

function toggle(key: string) {
  expanded.value = { ...expanded.value, [key]: !expanded.value[key] }
}

function planMessage(label: string, parts: string[]) {
  const body = parts.filter(Boolean).join('；')
  return body ? label + '：' + body : label
}

function stepParts(steps: PlanStep[], components: PlanComponent[]) {
  const parts = steps.map((step) => verb(step.action) + ' ' + (step.name || step.id) + ' v' + step.version)
  for (const part of components) parts.push('从上游下载并校验 ' + part.name + ' v' + part.version)
  return parts
}

function cancelPending() {
  pending.value = null
}

// 安装用列表返回的 planKey；卸载与更新先取计划（preview），确认后才调用 apply。
function beginInstall(row: Row) {
  if (busy.value || row.action !== 'install' || !row.planKey) return
  error.value = ''
  notice.value = ''
  const label = row.label || '安装 ' + row.name
  pending.value = {
    key: row.key,
    kind: 'install',
    source: row.source,
    id: row.id,
    name: row.name,
    message: planMessage(label, stepParts(row.steps, row.components)),
    confirmLabel: '确认安装',
    tone: 'warning',
    planKey: row.planKey,
    version: '',
  }
}

async function beginUninstall(row: Row) {
  if (busy.value) return
  if (!/^[a-z][a-z0-9-]*(\/[a-z][a-z0-9-]*)*$/.test(row.id)) {
    error.value = '这个插件的 ID 无法用于卸载，请刷新后重试。'
    return
  }
  busy.value = true
  error.value = ''
  notice.value = ''
  pending.value = null
  try {
    const plan =
      row.source === 'official'
        ? await post<Plan>('/api/official-plugins/uninstall/preview', { id: row.id })
        : await post<Plan>('/api/community-plugins/uninstall/preview', { id: row.id })
    const planKey = text(plan?.planKey)
    if (plan?.action !== 'uninstall' || !planKey) {
      error.value = text(plan?.reason) || '当前无法安全卸载这个插件。'
      return
    }
    const parts = stepParts(asSteps(plan.steps), [])
    const bundled = asNamed(plan.bundledPlugins)
    if (bundled.length) parts.push('随包卸载 ' + bundled.map((item) => item.name || item.id).join('、'))
    for (const note of removalBackupNotes(plan.removalBackup)) parts.push(note)
    pending.value = {
      key: row.key,
      kind: 'uninstall',
      source: row.source,
      id: row.id,
      name: row.name,
      message: planMessage('卸载 ' + row.name + ' v' + (text(plan.installedVersion) || row.installedVersion || '未知版本'), parts),
      confirmLabel: '确认卸载',
      tone: 'danger',
      planKey,
      version: '',
    }
  } catch (caught: any) {
    fail(caught)
  } finally {
    busy.value = false
  }
}

async function beginUpdate(row: Row) {
  const update = row.update
  if (!update || busy.value) return
  busy.value = true
  error.value = ''
  notice.value = ''
  pending.value = null
  try {
    const plan = await post<Plan>('/api/plugin-updates/preview', {
      id: update.id,
      source: update.source,
      version: update.latestVersion,
    })
    const planKey = text(plan?.planKey)
    if (!planKey) {
      error.value = text(plan?.reason) || '当前安装环境无法更新这个插件。'
      return
    }
    if (text(plan.version) && plan.version !== update.latestVersion) {
      error.value = '插件版本已变化，请重新检查更新。'
      return
    }
    // 确认计划必须与卡片、已装版本、仓库一致，防止在甲仓库的卡片上确认乙仓库的更新。
    if (text(plan?.repository) && !sameRepository(row.repository, text(plan?.repository))) {
      error.value = '更新计划来源与当前卡片不一致，已取消更新。'
      return
    }
    const expectedInstalled = text(update.installedVersion) || row.installedVersion
    if (text(plan?.installedVersion) && expectedInstalled && text(plan.installedVersion) !== expectedInstalled) {
      error.value = '插件已装版本已变化，请重新检查更新。'
      return
    }
    const parts = stepParts(asSteps(plan.steps), asComponents(plan.components))
    const from = text(plan.installedVersion) || text(update.installedVersion) || row.installedVersion
    pending.value = {
      key: row.key,
      kind: 'update',
      source: update.source,
      id: update.id,
      name: row.name,
      message: planMessage(
        '更新 ' + row.name + ' 从 v' + (from || '未知版本') + ' 到 v' + update.latestVersion,
        parts,
      ),
      confirmLabel: '确认更新',
      tone: 'warning',
      planKey,
      version: update.latestVersion,
    }
  } catch (caught: any) {
    fail(caught)
  } finally {
    busy.value = false
  }
}

async function applyPending() {
  const current = pending.value
  if (!current || busy.value) return
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    let result: ApplyResult | null = null
    if (current.kind === 'update') {
      result = await post<ApplyResult>('/api/plugin-updates/apply', {
        id: current.id,
        source: current.source,
        version: current.version,
        planKey: current.planKey,
      })
    } else if (current.kind === 'install') {
      result = await post<ApplyResult>('/api/' + current.source + '-plugins/apply', {
        action: 'install',
        id: current.id,
        planKey: current.planKey,
      })
    } else if (current.source === 'official') {
      result = await post<ApplyResult>('/api/official-plugins/apply', {
        action: 'uninstall',
        id: current.id,
        planKey: current.planKey,
      })
    } else {
      result = await post<ApplyResult>('/api/community-plugins/uninstall/apply', {
        id: current.id,
        planKey: current.planKey,
      })
    }
    pending.value = null
    const message = text(result?.message) || '操作已完成。'
    emit('refresh')
    await load()
    // load() 会清空提示，成功文案要在重新读取之后写回。
    notice.value = message
  } catch (caught: any) {
    pending.value = null
    fail(caught)
  } finally {
    busy.value = false
  }
}

function findTargetRow(target: string): { tab: 'official' | 'community' | 'installed'; row: Row } | null {
  if (!target) return null
  const officialMatch = officialRows.value.find((row) => row.id === target || row.runtimeId === target)
  if (officialMatch) return { tab: 'official', row: officialMatch }
  const communityMatch = communityRows.value.find((row) => row.id === target || row.runtimeId === target)
  if (communityMatch) return { tab: 'community', row: communityMatch }
  const installedMatch = installedRows.value.find((row) => row.id === target || row.runtimeId === target)
  if (installedMatch) return { tab: 'installed', row: installedMatch }
  return null
}

async function focusMarketTarget() {
  const target = marketTarget.value
  if (!target) {
    highlightedKey.value = ''
    missingTarget.value = ''
    return
  }
  if (loading.value) return
  const matched = findTargetRow(target)
  if (!matched) {
    highlightedKey.value = ''
    missingTarget.value = target
    return
  }
  missingTarget.value = ''
  view.value = matched.tab
  if (query.value.trim()) query.value = ''
  highlightedKey.value = matched.row.key
  await nextTick()
  const element = Array.from(document.querySelectorAll<HTMLElement>('[data-store-row]')).find(
    (node) => node.dataset.storeRow === matched.row.key,
  )
  element?.scrollIntoView({ behavior: 'smooth', block: 'center' })
}

watch([marketTarget, loading], () => {
  void focusMarketTarget()
})

onMounted(async () => {
  await load()
  await focusMarketTarget()
})
</script>

<template>
  <PageHeader
    eyebrow="管理"
    title="插件商店"
    description="浏览官方与社区收录的插件。安装、卸载和更新都会先核对计划，确认之后才执行。"
  >
    <template #actions>
      <Badge variant="secondary">
        已安装 <span class="tabular-nums">{{ installedRows.length }}</span>
      </Badge>
      <Badge v-if="updatesCount" variant="warning">
        可更新 <span class="tabular-nums">{{ updatesCount }}</span>
      </Badge>
      <Button variant="outline" size="sm" :disabled="loading || checking" @click="refresh">
        <Icon name="refresh" />{{ loading ? "读取中…" : "刷新目录" }}
      </Button>
      <Button size="sm" :disabled="loading || busy || checking" @click="checkUpdates">
        <Icon name="spark" />{{ checking ? "检查中…" : "检查更新" }}
      </Button>
    </template>
  </PageHeader>

  <PackageProgressBar />
  <Alert v-if="error" tone="danger" role="alert" class="mb-3">{{ error }}</Alert>
  <Alert v-if="notice" tone="success" class="mb-3">{{ notice }}</Alert>
  <Alert v-if="missingTarget" tone="warning" class="mb-3">未在当前插件目录中找到「{{ missingTarget }}」。</Alert>
  <Alert v-if="catalogError" tone="danger" role="alert" class="mb-3">
    无法读取插件目录：{{ catalogError }}
  </Alert>
  <Alert v-for="item in listErrors" :key="item.key" tone="warning" class="mb-3">{{ item.text }}</Alert>
  <Alert v-for="note in incompleteNotes" :key="note" tone="warning" class="mb-3">{{ note }}</Alert>

  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <div class="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="插件分组">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        role="tab"
        :aria-selected="view === tab.id"
        class="inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg px-3 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        :class="view === tab.id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'"
        @click="view = tab.id"
      >
        {{ tab.label }}
        <span class="tabular-nums opacity-70">{{ tab.count }}</span>
      </button>
    </div>
    <div class="w-full min-w-0 sm:w-64">
      <Input v-model="query" placeholder="搜索插件名称或说明" />
    </div>
  </div>

  <p v-if="loading" class="text-sm text-muted-foreground">正在读取插件目录…</p>

  <section v-else class="@container">
    <div v-if="visibleRows.length" class="grid grid-cols-1 gap-4 @3xl:grid-cols-2 @6xl:grid-cols-3">
      <div
        v-for="row in visibleRows"
        :key="row.key"
        :data-store-row="row.key"
        class="flex min-w-0"
      >
      <Card
        :class="highlightedKey === row.key ? 'w-full border-primary ring-2 ring-ring/40' : 'w-full'"
      >
        <CardHeader>
          <div class="flex min-w-0 items-start justify-between gap-2">
            <div class="flex min-w-0 items-center gap-2.5">
              <span class="grid size-8 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-muted text-muted-foreground dark:bg-white/95 dark:text-slate-700">
                <img
                  v-if="rowIconUrl(row)"
                  :src="rowIconUrl(row)"
                  alt=""
                  class="size-full object-cover"
                  decoding="async"
                  referrerpolicy="no-referrer"
                  @error="markIconBroken(rowIconUrl(row))"
                />
                <Icon v-else name="puzzle" class="size-4" />
              </span>
              <CardTitle class="min-w-0 break-all">{{ row.name }}</CardTitle>
            </div>
            <Badge :variant="badgeTone(row)" class="shrink-0">{{ badgeLabel(row) }}</Badge>
          </div>
          <CardDescription class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span class="break-all font-mono">{{ row.runtimeId }}</span>
            <span class="tabular-nums">{{ versionText(row) }}</span>
            <Badge v-if="row.officialBuild" variant="outline">官方</Badge>
            <Badge v-else-if="row.source === 'community'" variant="outline">社区</Badge>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p class="text-xs leading-relaxed text-muted-foreground break-words">
            {{ row.description || "该插件没有提供说明。" }}
          </p>
          <p v-if="dependencyText(row)" class="mt-2 text-[11px] leading-normal text-muted-foreground break-words">
            插件依赖：{{ dependencyText(row) }}
          </p>
          <p v-if="row.update" class="mt-2 text-[11px] leading-normal text-warning break-words">
            可更新到 v{{ row.update.latestVersion }}（当前 v{{ row.update.installedVersion || row.installedVersion }}）
          </p>
          <p
            v-if="row.reason"
            class="mt-2 rounded-lg border border-warning/30 bg-warning-soft px-2.5 py-2 text-[11px] leading-relaxed text-warning break-words"
          >
            {{ row.reason }}
          </p>
          <div v-if="row.steps.length || row.components.length" class="mt-3">
            <button
              type="button"
              class="inline-flex items-center gap-1 text-[11px] font-medium text-accent-foreground"
              @click="toggle(row.key)"
            >
              <Icon name="chevron-down" class="size-4 shrink-0 transition-transform" :class="expanded[row.key] ? 'rotate-180' : ''" />
              {{ expanded[row.key] ? "收起安装计划" : "查看安装计划" }}
            </button>
            <ul v-if="expanded[row.key]" class="mt-2 divide-y divide-border rounded-lg border border-border">
              <li
                v-for="(step, index) in row.steps"
                :key="'step-' + index + '-' + step.id"
                class="flex min-w-0 items-center justify-between gap-2 px-2.5 py-1.5"
              >
                <span class="min-w-0 truncate text-[11px]">
                  <Badge variant="outline">{{ verb(step.action) }}</Badge>
                  <span class="ml-1">{{ step.name || step.id }}</span>
                </span>
                <span class="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">v{{ step.version }}</span>
              </li>
              <li
                v-for="(part, index) in row.components"
                :key="'component-' + index + '-' + part.name"
                class="flex min-w-0 items-center justify-between gap-2 px-2.5 py-1.5"
              >
                <span class="min-w-0 truncate text-[11px]">
                  <Badge variant="secondary">上游下载</Badge>
                  <span class="ml-1">{{ part.name }}</span>
                </span>
                <span class="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">v{{ part.version }}</span>
              </li>
            </ul>
          </div>
          <p v-if="row.installation || row.repository" class="mt-3 flex min-w-0 flex-wrap gap-x-3 gap-y-1 text-[11px]">
            <a
              v-if="row.installation"
              :href="row.installation"
              target="_blank"
              rel="noopener noreferrer"
              class="break-all text-accent-foreground underline-offset-4 hover:underline"
            >安装说明</a>
            <a
              v-if="row.repository"
              :href="row.repository"
              target="_blank"
              rel="noopener noreferrer"
              class="break-all text-accent-foreground underline-offset-4 hover:underline"
            >原仓库</a>
          </p>
        </CardContent>
        <CardFooter class="flex-wrap justify-end">
          <ConfirmBar
            v-if="pendingKey === row.key"
            class="w-full"
            :message="pendingMessage"
            :confirm-label="pendingConfirmLabel"
            :busy="busy"
            :tone="pendingTone"
            @confirm="applyPending"
            @cancel="cancelPending"
          />
          <template v-else>
            <!-- 动作严格按 plan.action 渲染；action 为 null 时禁用并保留 plan.reason 原文（见卡片正文）。 -->
            <Button v-if="row.update" size="sm" :disabled="busy" @click="beginUpdate(row)">
              <Icon name="refresh" />更新到 v{{ row.update.latestVersion }}
            </Button>
            <Button
              v-if="row.action === 'install'"
              size="sm"
              :disabled="busy || !row.planKey"
              @click="beginInstall(row)"
            >
              <Icon name="plus" />{{ row.label || "安装" }}
            </Button>
            <!-- 列表里的 update/enable/reuse 没有可直接执行的凭据，按禁用态展示并给出原标签。 -->
            <Button
              v-else-if="row.action === 'update' || row.action === 'enable' || row.action === 'reuse'"
              variant="outline"
              size="sm"
              disabled
            >{{ row.label || verb(row.action) }}</Button>
            <Button
              v-else-if="row.action === 'uninstall'"
              variant="outline"
              size="sm"
              :disabled="busy"
              @click="beginUninstall(row)"
            >卸载</Button>
            <Button
              v-else-if="canUninstall(row)"
              variant="outline"
              size="sm"
              :disabled="busy"
              @click="beginUninstall(row)"
            >卸载</Button>
            <Button v-else-if="row.hasPlan" variant="outline" size="sm" disabled>
              {{ row.label || "暂不可用" }}
            </Button>
            <span v-else class="text-[11px] leading-normal text-muted-foreground">
              {{ row.installation ? "暂无可用安装计划，可先看安装说明" : "暂无可用安装计划" }}
            </span>
          </template>
        </CardFooter>
      </Card>
      </div>
    </div>

    <Card v-else>
      <CardContent class="flex flex-col items-center gap-2 py-12 text-center">
        <span class="grid size-11 place-items-center rounded-lg bg-muted text-muted-foreground">
          <Icon name="puzzle" class="size-5" />
        </span>
        <p class="text-sm font-semibold">{{ query.trim() ? "没有匹配的插件" : "这里还没有插件" }}</p>
        <p class="max-w-[40ch] text-xs leading-relaxed text-muted-foreground">
          {{ query.trim() ? "换一个关键词，或清空搜索框查看全部条目。" : "刷新目录后重新读取官方与社区收录情况。" }}
        </p>
      </CardContent>
    </Card>

  </section>

  <Card class="mt-6">
    <CardContent class="flex flex-col gap-2 py-4 text-xs leading-relaxed text-muted-foreground">
      <p class="font-medium text-foreground">社区插件收录与版本复审</p>
      <p>
        开发者可向主仓库提交社区插件收录申请、已收录插件的新版本复审，或单独提交插件图标审核。
      </p>
      <div class="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-0.5 text-xs">
        <a
          href="https://github.com/iinukami/whalelife/issues/new?template=submit-plugin.yml"
          target="_blank"
          rel="noopener noreferrer"
          class="font-medium text-primary underline-offset-4 hover:underline"
        >填写收录申请</a>
        <a
          href="https://github.com/iinukami/whalelife/issues/new?template=review-plugin-update.yml"
          target="_blank"
          rel="noopener noreferrer"
          class="font-medium text-primary underline-offset-4 hover:underline"
        >提交新版复审</a>
        <a
          href="https://github.com/iinukami/whalelife/issues/new?template=review-plugin-icon.yml"
          target="_blank"
          rel="noopener noreferrer"
          class="font-medium text-primary underline-offset-4 hover:underline"
        >单独提交图标审核</a>
        <a
          href="https://github.com/iinukami/whalelife/blob/main/market/community-packages.md#作者打包"
          target="_blank"
          rel="noopener noreferrer"
          class="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >打包命令与格式说明</a>
      </div>
    </CardContent>
  </Card>
</template>
