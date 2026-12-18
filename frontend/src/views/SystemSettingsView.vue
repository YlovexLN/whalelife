<script setup vapor lang="ts">
/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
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
import Field from '@/components/ui/Field.vue'
import Icon from '@/components/ui/Icon.vue'
import Input from '@/components/ui/Input.vue'
import Select from '@/components/ui/Select.vue'
import Switch from '@/components/ui/Switch.vue'
import { api, post } from '@/lib/api'
import { accessSettingsState, networkDraftFrom, sameAccessSettings, sameNetworkDraft } from '@/lib/settings-sync'
import { cn } from '@/lib/utils'

const emit = defineEmits<{ (event: 'refresh'): void }>()

// 所有接口字段均按 core/web.ts、core/host-updates.ts、core/console-access.ts、
// core/network-proxy.ts、core/download-sources.ts、core/cache-diagnostics.ts 与 core/cache-probe.ts 核实。
const CONFLICT_MESSAGE = '配置已变化，请刷新后重试。'

function conflictAwareError(caught: any, fallback: string) {
  if (caught?.status === 409) return CONFLICT_MESSAGE
  const text = String(caught?.message ?? '').trim()
  return text || fallback
}

function formatTime(value: unknown) {
  if (typeof value !== 'string' || !value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('zh-CN', { hour12: false })
}

function formatNumber(value: unknown, digits = 0) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  return value.toLocaleString('zh-CN', { maximumFractionDigits: digits, minimumFractionDigits: 0 })
}

function formatPercent(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  return formatNumber(value, 1) + '%'
}

function safeHttpUrl(value: unknown) {
  if (typeof value !== 'string') return ''
  const text = value.trim()
  return text.startsWith('http://') || text.startsWith('https://') ? text : ''
}

// ---------- 本地分段 Tabs ----------
type SettingsTab = 'update' | 'access' | 'network' | 'cache'
const tabs: Array<{ id: SettingsTab; label: string; icon: string }> = [
  { id: 'update', label: '本体更新', icon: 'refresh' },
  { id: 'access', label: '控制台访问', icon: 'monitor' },
  { id: 'network', label: '网络与下载源', icon: 'sliders' },
  { id: 'cache', label: '缓存诊断', icon: 'database' },
]
const activeTab = ref<SettingsTab>('update')

function tabClass(id: SettingsTab) {
  return cn(
    'inline-flex min-h-9 items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
    activeTab.value === id
      ? 'bg-primary-soft font-medium text-accent-foreground'
      : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
  )
}

function choiceClass(selected: boolean) {
  return cn(
    'flex min-h-9 w-full min-w-0 flex-col items-start gap-1 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
    selected
      ? 'border-primary bg-primary-soft text-accent-foreground'
      : 'border-border bg-card text-muted-foreground hover:bg-accent hover:text-accent-foreground',
  )
}

function onTabKeydown(event: Event, index: number) {
  const key = (event as KeyboardEvent).key
  let next = index
  if (key === 'ArrowRight') next = (index + 1) % tabs.length
  else if (key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length
  else if (key === 'Home') next = 0
  else if (key === 'End') next = tabs.length - 1
  else return
  event.preventDefault()
  const target = tabs[next]
  activeTab.value = target.id
  nextTick(() => document.getElementById('settings-tab-' + target.id)?.focus())
}

// ---------- 本体更新 ----------
type HostUpdateLastResult = { status: string; version: string; message: string; at: string }
type HostUpdateView = {
  current: string
  latest: { version: string; url: string } | null
  lastCheckedAt?: string
  checked: boolean
  phase: string
  supported: boolean
  lastResult?: HostUpdateLastResult
  error?: string
}
const hostUpdate = ref<HostUpdateView | null>(null)
const hostLoading = ref(false)
const hostChecking = ref(false)
const hostApplying = ref(false)
const hostError = ref('')
const hostNotice = ref('')
const hostConfirm = ref(false)

const phaseLabels: Record<string, string> = { idle: '空闲', preparing: '准备安装', restarting: '正在重启' }
const hostPhaseLabel = computed(() => {
  const phase = String(hostUpdate.value?.phase ?? 'idle')
  return phaseLabels[phase] ?? phase
})
const hostPhaseBusy = computed(() => !!hostUpdate.value && hostUpdate.value.phase !== 'idle')
const hostPhaseVariant = computed<'warning' | 'secondary'>(() => (hostPhaseBusy.value ? 'warning' : 'secondary'))
const hostSupportBadge = computed(() => {
  const supported = hostUpdate.value?.supported === true
  return supported
    ? { variant: 'outline' as const, text: '支持自动更新' }
    : { variant: 'warning' as const, text: '不支持自动更新' }
})
const hostLatestVersion = computed(() => hostUpdate.value?.latest?.version ?? '')
const hostLatestUrl = computed(() => safeHttpUrl(hostUpdate.value?.latest?.url))
const hostLatestLabel = computed(() => {
  const data = hostUpdate.value
  if (!data) return '—'
  if (data.latest) return 'v' + data.latest.version
  return data.checked ? '已是最新版本' : '未检查'
})
const hostCanApply = computed(() => {
  const data = hostUpdate.value
  return !!data && data.supported && data.phase === 'idle' && !!data.latest && !hostChecking.value && !hostApplying.value
})
const hostApplyLabel = computed(() => (hostLatestVersion.value ? '安装 v' + hostLatestVersion.value : '安装更新'))
const hostApplyMessage = computed(() => {
  if (!hostLatestVersion.value)
    return '确认安装最新版本？安装包会按官方大小与 SHA-256 校验，通过后宿主将自动重启。'
  return '确认下载并安装 v' + hostLatestVersion.value + '？安装包会按官方大小与 SHA-256 校验，通过后宿主将自动重启，期间控制台可能短暂断开。'
})
const hostResultLabel = computed(() => {
  const status = hostUpdate.value?.lastResult?.status
  if (status === 'updated') return '更新完成'
  if (status === 'rolled-back') return '已回滚'
  if (status === 'failed') return '更新失败'
  return status || '更新结果'
})
const hostResultTone = computed<'success' | 'warning' | 'danger'>(() => {
  const status = hostUpdate.value?.lastResult?.status
  if (status === 'updated') return 'success'
  if (status === 'rolled-back') return 'warning'
  return 'danger'
})
const hostResultLine = computed(() => {
  const item = hostUpdate.value?.lastResult
  if (!item) return ''
  return hostResultLabel.value + ' · v' + item.version + ' · ' + formatTime(item.at) + '：' + item.message
})

// 安装返回 202 后宿主会经历 preparing / restarting；继续读取进度，直到回到 idle 或超时。
let hostPollTimer: ReturnType<typeof setTimeout> | undefined
const HOST_POLL_TIMEOUT_MS = 5 * 60 * 1000
let hostPollDeadline = 0

function stopHostPoll() {
  if (hostPollTimer !== undefined) clearTimeout(hostPollTimer)
  hostPollTimer = undefined
}

function scheduleHostPoll() {
  stopHostPoll()
  if (!hostUpdate.value || hostUpdate.value.phase === 'idle') return
  if (Date.now() > hostPollDeadline) {
    hostNotice.value = '更新进度核对超时，宿主可能仍在准备重启；请稍后手动刷新状态。'
    return
  }
  hostPollTimer = setTimeout(() => {
    hostPollTimer = undefined
    void loadHostUpdate()
  }, 2000)
}

// 终态（idle）时清掉「正在准备重启」这类过程提示，避免与失败/完成结果同时出现。
function reconcileHostNotice(data: HostUpdateView | null) {
  if (!data || data.phase !== 'idle') return
  if (hostNotice.value && /正在准备重启|正在安装|更新流程|更新进度核对超时/.test(hostNotice.value)) hostNotice.value = ''
}

async function loadHostUpdate() {
  hostLoading.value = true
  hostError.value = ''
  try {
    const data = await api<HostUpdateView>('/api/host-update')
    hostUpdate.value = data
    reconcileHostNotice(data)
    // 进页或手动刷新时发现更新仍在进行：重新开始一轮轮询窗口，而不是沿用已过期的 deadline。
    if (data.phase !== 'idle' && Date.now() > hostPollDeadline) hostPollDeadline = Date.now() + HOST_POLL_TIMEOUT_MS
    scheduleHostPoll()
  } catch (caught: any) {
    hostError.value = String(caught?.message ?? '无法读取本体版本信息')
    // 宿主重启期间请求失败是正常的，继续按节奏核对。
    if (hostUpdate.value && hostUpdate.value.phase !== 'idle') scheduleHostPoll()
  } finally {
    hostLoading.value = false
  }
}

async function checkHostUpdate() {
  if (hostChecking.value) return
  hostChecking.value = true
  hostError.value = ''
  hostNotice.value = ''
  hostConfirm.value = false
  try {
    const data = await post<HostUpdateView>('/api/host-update/check', {})
    hostUpdate.value = data
    if (!data.error) {
      hostNotice.value = data.latest
        ? '发现新版本 v' + data.latest.version + '。'
        : '当前已是最新版本（v' + data.current + '）。'
    }
  } catch (caught: any) {
    hostError.value = conflictAwareError(caught, '检查更新失败')
  } finally {
    hostChecking.value = false
  }
}

function startHostApply() {
  if (!hostCanApply.value) return
  hostConfirm.value = true
  hostError.value = ''
  hostNotice.value = ''
}

function cancelHostApply() {
  if (!hostApplying.value) hostConfirm.value = false
}

async function submitHostApply() {
  const version = hostLatestVersion.value
  if (!version || hostApplying.value) return
  hostApplying.value = true
  hostError.value = ''
  hostNotice.value = ''
  try {
    const data = await post<HostUpdateView>('/api/host-update/apply', { version, confirmed: true })
    hostUpdate.value = data
    hostConfirm.value = false
    if (data.phase && data.phase !== 'idle') {
      hostNotice.value = '已确认安装 v' + version + '，宿主正在准备重启。'
      hostPollDeadline = Date.now() + HOST_POLL_TIMEOUT_MS
      scheduleHostPoll()
    } else {
      hostNotice.value = ''
      reconcileHostNotice(data)
    }
  } catch (caught: any) {
    hostError.value = conflictAwareError(caught, '安装更新失败')
  } finally {
    hostApplying.value = false
  }
}

// ---------- 控制台访问 ----------
type ConsoleInterface = { name: string; address: string }
type ConsoleAccessView = {
  revision: string
  lanEnabled: boolean
  address: string
  interfaces: ConsoleInterface[]
  localUrl: string
  hasPassword: boolean
  lanUrls: string[]
  warning?: string
}
const access = ref<ConsoleAccessView | null>(null)
const accessDraft = ref({ lanEnabled: false, address: '', password: '' })
const accessLoading = ref(false)
const accessSaving = ref(false)
const accessError = ref('')
const accessNotice = ref('')
const passwordChanged = ref(false)
const removePasswordConfirm = ref(false)
const accessConflict = ref(false)

function accessInterfaceList(data: ConsoleAccessView | null) {
  return data && Array.isArray(data.interfaces) ? data.interfaces : []
}

function applyAccessDraft(data: ConsoleAccessView) {
  const state = accessSettingsState(data)
  accessDraft.value = { lanEnabled: state.lanEnabled, address: state.address, password: '' }
}

const accessInterfaces = computed(() => accessInterfaceList(access.value))
const accessBaselineAddress = computed(() => {
  const current = access.value
  if (!current) return ''
  return current.address && accessInterfaceList(current).some((item) => item.address === current.address)
    ? current.address
    : ''
})
const accessDirty = computed(() => {
  const current = access.value
  if (!current) return false
  return (
    accessDraft.value.lanEnabled !== current.lanEnabled ||
    accessDraft.value.address !== accessBaselineAddress.value ||
    accessDraft.value.password !== ''
  )
})
const accessLocalUrl = computed(() => safeHttpUrl(access.value?.localUrl))
const accessLanUrls = computed(() => {
  const list = access.value && Array.isArray(access.value.lanUrls) ? access.value.lanUrls : []
  return list.map((url) => ({ url, href: safeHttpUrl(url) }))
})
const accessPasswordBadge = computed(() =>
  access.value?.hasPassword
    ? { variant: 'success' as const, text: '已设置密码' }
    : { variant: 'outline' as const, text: '未设置密码' },
)
const accessLanBadge = computed(() =>
  access.value?.lanEnabled
    ? { variant: 'secondary' as const, text: '局域网已开启' }
    : { variant: 'outline' as const, text: '仅本机' },
)

async function loadAccess() {
  accessLoading.value = true
  accessError.value = ''
  try {
    const data = await api<ConsoleAccessView>('/api/console/access')
    access.value = data
    applyAccessDraft(data)
    accessConflict.value = false
    passwordChanged.value = false
  } catch (caught: any) {
    accessError.value = String(caught?.message ?? '无法读取控制台访问设置')
  } finally {
    accessLoading.value = false
  }
}
// 访问设置、启动设置、网络设置与缓存诊断共享同一份配置文件 revision：
// 任意分区写入成功后，静默刷新其他已加载分区：
// - 没有未保存草稿：整体载入最新设置并同步 revision；
// - 有草稿且该分区设置未变化：只更新基线快照与 revision，保留草稿；
// - 有草稿且该分区已被其他窗口修改：保留草稿并标记冲突，暂停保存直到用户载入最新设置。
async function syncSharedRevisions(source: 'access' | 'startup' | 'network' | 'cache') {
  const tasks: Promise<unknown>[] = []
  if (source !== 'access') {
    tasks.push(
      api<ConsoleAccessView>('/api/console/access')
        .then((fresh) => {
          if (!access.value || !accessDirty.value) {
            access.value = fresh
            applyAccessDraft(fresh)
            accessConflict.value = false
            return
          }
          if (sameAccessSettings(access.value, fresh)) {
            access.value = fresh
            return
          }
          const freshState = accessSettingsState(fresh)
          if (accessDraft.value.lanEnabled === freshState.lanEnabled && accessDraft.value.address === freshState.address) {
            access.value = fresh
            applyAccessDraft(fresh)
            accessConflict.value = false
            return
          }
          access.value = fresh
          accessConflict.value = true
        })
        .catch(() => {}),
    )
  }
  if (source !== 'network') {
    tasks.push(
      api<NetworkView>('/api/network')
        .then((fresh) => {
          if (!network.value || !networkDirty.value) {
            network.value = fresh
            applyNetworkDraft(fresh)
            networkConflict.value = false
            return
          }
          if (sameNetworkDraft(networkDraftFrom(network.value.settings), networkDraftFrom(fresh.settings))) {
            network.value = fresh
            return
          }
          if (sameNetworkDraft(netDraft.value, networkDraftFrom(fresh.settings))) {
            network.value = fresh
            applyNetworkDraft(fresh)
            networkConflict.value = false
            return
          }
          network.value = fresh
          networkConflict.value = true
        })
        .catch(() => {}),
    )
  }
  if (source !== 'startup') {
    tasks.push(
      api<{ openBrowserOnStart?: boolean }>('/api/model-config')
        .then((data) => {
          const value = data?.openBrowserOnStart !== false
          if (startup.value === null || !startupDirty.value) {
            startup.value = value
            startupDraft.value = value
            startupConflict.value = false
            return
          }
          if (value === startup.value) return
          if (startupDraft.value === value) {
            startup.value = value
            startupDraft.value = value
            startupConflict.value = false
            return
          }
          startup.value = value
          startupConflict.value = true
        })
        .catch(() => {}),
    )
  }
  if (source !== 'cache' && selectedModel.value && !diagTesting.value && !diagApplying.value) {
    const model = selectedModel.value
    tasks.push(
      api<CacheDiagnostics>('/api/cache-diagnostics?model=' + encodeURIComponent(model))
        .then((fresh) => {
          if (selectedModel.value === model && !diagTesting.value && !diagApplying.value) {
            diag.value = fresh
          }
        })
        .catch(() => {}),
    )
  }
  if (tasks.length) await Promise.all(tasks)
}

async function saveAccess() {
  const current = access.value
  if (!current || accessSaving.value) return
  if (accessConflict.value) {
    accessError.value = '其它窗口已修改控制台访问设置，请先载入最新设置再保存。'
    return
  }
  accessSaving.value = true
  accessError.value = ''
  accessNotice.value = ''
  try {
    const payload: Record<string, unknown> = {
      revision: current.revision,
      lanEnabled: accessDraft.value.lanEnabled,
    }
    if (accessDraft.value.address) payload.address = accessDraft.value.address
    if (accessDraft.value.password) payload.password = accessDraft.value.password
    const data = await post<ConsoleAccessView & { passwordChanged?: boolean }>('/api/console/access', payload)
    const changed = data.passwordChanged === true
    access.value = data
    applyAccessDraft(data)
    accessConflict.value = false
    passwordChanged.value = changed
    accessNotice.value = changed ? '' : '控制台访问设置已保存。'
    emit('refresh')
    if (!changed) void syncSharedRevisions('access')
  } catch (caught: any) {
    accessError.value = conflictAwareError(caught, '保存控制台访问设置失败')
  } finally {
    accessSaving.value = false
  }
}

// 独立移除访问密码：只提交 revision 与空密码，其余访问设置保持不变。
async function removeAccessPassword() {
  const current = access.value
  if (!current || accessSaving.value) return
  if (accessConflict.value) {
    accessError.value = '其它窗口已修改控制台访问设置，请先载入最新设置再保存。'
    return
  }
  accessSaving.value = true
  accessError.value = ''
  accessNotice.value = ''
  removePasswordConfirm.value = false
  try {
    const data = await post<ConsoleAccessView & { passwordChanged?: boolean }>('/api/console/access', {
      revision: current.revision,
      password: '',
    })
    const changed = data.passwordChanged === true
    access.value = data
    applyAccessDraft(data)
    passwordChanged.value = changed
    accessNotice.value = changed ? '' : '访问密码已移除。'
    emit('refresh')
    if (!changed) void syncSharedRevisions('access')
  } catch (caught: any) {
    accessError.value = conflictAwareError(caught, '移除访问密码失败')
  } finally {
    accessSaving.value = false
  }
}

// ---------- 启动选项（POST /api/console/startup 独立接口，不接收 revision） ----------
const startup = ref<boolean | null>(null)
const startupDraft = ref(false)
const startupLoading = ref(false)
const startupSaving = ref(false)
const startupError = ref('')
const startupNotice = ref('')
const startupConflict = ref(false)
const startupDirty = computed(() => startup.value !== null && startupDraft.value !== startup.value)

async function loadStartup() {
  startupLoading.value = true
  startupError.value = ''
  try {
    const data = await api<{ openBrowserOnStart?: boolean }>('/api/model-config')
    const value = data?.openBrowserOnStart !== false
    startup.value = value
    startupDraft.value = value
    startupConflict.value = false
  } catch (caught: any) {
    startupError.value = String(caught?.message ?? '无法读取启动设置')
  } finally {
    startupLoading.value = false
  }
}

async function saveStartup() {
  if (startupLoading.value || startupSaving.value || startup.value === null) return
  if (startupConflict.value) {
    startupError.value = '其它窗口已修改启动设置，请先载入最新设置再保存。'
    return
  }
  startupSaving.value = true
  startupError.value = ''
  startupNotice.value = ''
  try {
    const data = await post<{ openBrowserOnStart?: boolean }>('/api/console/startup', {
      openBrowserOnStart: startupDraft.value,
    })
    const value = typeof data?.openBrowserOnStart === 'boolean' ? data.openBrowserOnStart : startupDraft.value
    startup.value = value
    startupDraft.value = value
    startupConflict.value = false
    startupNotice.value = '启动设置已保存，将在下次启动 WhaleLife 时生效。'
    // 这次写入会推进配置版本；同步其他分区的版本号，避免紧接着保存访问或网络设置时被判为冲突。
    await syncSharedRevisions('startup')
  } catch (caught: any) {
    startupError.value = conflictAwareError(caught, '保存启动设置失败')
  } finally {
    startupSaving.value = false
  }
}

// ---------- 网络代理与下载源 ----------
type NetworkEffective = { enabled: boolean; source: 'settings' | 'env' | null; url: string; noProxy: string[] }
type NetworkSettings = { enabled: boolean; url: string; no_proxy: string; download_mode: string; mirror_url: string }
type NetworkView = { revision: string; settings: NetworkSettings; effective: NetworkEffective; invalidProxy?: boolean }
type NetworkTestResult = { ok: boolean; url: string; status?: number; ms: number; mode: string; proxy: string; error?: string }
const network = ref<NetworkView | null>(null)
const netDraft = ref({ enabled: false, url: '', no_proxy: '', download_mode: '', mirror_url: '' })
const networkLoading = ref(false)
const networkSaving = ref(false)
const proxyTesting = ref(false)
const networkError = ref('')
const networkNotice = ref('')
const networkConflict = ref(false)
const testResult = ref<NetworkTestResult | null>(null)

const downloadModeOptions = [
  { value: 'multi', label: '自动 · 双镜像优先（推荐）', help: '依次尝试 GH-Proxy（gh-proxy.org）、GHFast（ghfast.top）和 GitHub。' },
  { value: 'auto', label: 'GitHub 优先', help: 'GitHub 下载失败时使用 GH-Proxy（gh-proxy.org）。' },
  { value: 'mirror', label: 'GH-Proxy 优先', help: 'GH-Proxy（gh-proxy.org）下载失败时直接使用 GitHub。' },
  { value: 'github', label: '仅 GitHub 原地址', help: '只从 GitHub 下载，不使用公共加速或自定义镜像。' },
  { value: 'custom', label: '自定义镜像优先', help: '自定义镜像下载失败时直接使用 GitHub。' },
] as const

const downloadModeSet = new Set<string>(downloadModeOptions.map((item) => item.value))

function downloadModeLabel(mode: unknown) {
  const key = String(mode ?? '')
  const matched = downloadModeOptions.find((item) => item.value === key)
  return matched ? matched.label : (key || '未设置')
}

function downloadModeHelp(mode: string) {
  const matched = downloadModeOptions.find((item) => item.value === mode)
  if (!matched) return ''
  const tail = mode === 'github'
    ? ''
    : ' 镜像只接收公开下载路径，下载后仍按 GitHub 记录做摘要校验，模型请求和凭据不会发给镜像。'
  return matched.help + tail
}

function applyNetworkDraft(data: NetworkView) {
  netDraft.value = networkDraftFrom(data.settings)
}

const networkDirty = computed(() =>
  !!network.value && !sameNetworkDraft(networkDraftFrom(network.value.settings), netDraft.value),
)

const networkProxyBadge = computed(() =>
  network.value?.effective?.enabled
    ? { variant: 'success' as const, text: '代理已启用' }
    : { variant: 'outline' as const, text: '未启用代理' },
)
const mirrorRequired = computed(() => netDraft.value.download_mode === 'custom')
const downloadHelpText = computed(() => downloadModeHelp(netDraft.value.download_mode))
const effectiveSummary = computed(() => {
  const value = network.value?.effective
  if (!value) return '—'
  if (!value.enabled) return '未启用出网代理（直连）'
  const source = value.source === 'env' ? '环境变量' : value.source === 'settings' ? '已保存设置' : '—'
  return '已启用 · 来源：' + source + (value.url ? ' · ' + value.url : '')
})
const networkNoProxyText = computed(() => {
  const list = network.value?.effective?.noProxy
  return Array.isArray(list) && list.length ? list.join(', ') : '—'
})

function proxyRouteLabel(result: NetworkTestResult) {
  if (result.mode !== 'proxy') return '直连'
  return result.proxy ? '经代理 ' + result.proxy : '经代理'
}

const networkTestLine = computed(() => {
  const result = testResult.value
  if (!result) return ''
  const head = result.ok ? '连接正常' : '连接失败'
  const status = typeof result.status === 'number' ? '返回 HTTP ' + result.status + '，' : ''
  const detail = result.ok ? '' : ' ' + (result.error || '未知错误')
  return head + '：' + result.url + ' ' + status + '用时 ' + result.ms + ' ms（' + proxyRouteLabel(result) + '）。' + detail
})

async function loadNetwork() {
  networkLoading.value = true
  networkError.value = ''
  try {
    const data = await api<NetworkView>('/api/network')
    network.value = data
    applyNetworkDraft(data)
    networkConflict.value = false
    testResult.value = null
  } catch (caught: any) {
    networkError.value = String(caught?.message ?? '无法读取网络设置')
  } finally {
    networkLoading.value = false
  }
}

async function saveNetwork() {
  const current = network.value
  if (!current || networkSaving.value) return
  if (networkConflict.value) {
    networkError.value = '其它窗口已修改网络设置，请先载入最新设置再保存。'
    return
  }
  networkSaving.value = true
  networkError.value = ''
  networkNotice.value = ''
  try {
    const payload: Record<string, unknown> = {
      revision: current.revision,
      enabled: netDraft.value.enabled,
      url: netDraft.value.url.trim(),
      no_proxy: netDraft.value.no_proxy.trim(),
    }
    if (downloadModeSet.has(netDraft.value.download_mode)) {
      payload.download_mode = netDraft.value.download_mode
      if (netDraft.value.download_mode === 'custom') {
        payload.mirror_url = netDraft.value.mirror_url.trim()
      }
    }
    const data = await post<NetworkView>('/api/network', payload)
    network.value = data
    applyNetworkDraft(data)
    networkConflict.value = false
    testResult.value = null
    networkNotice.value = '网络设置已保存。'
    void syncSharedRevisions('network')
  } catch (caught: any) {
    networkError.value = conflictAwareError(caught, '保存网络设置失败')
  } finally {
    networkSaving.value = false
  }
}

async function testProxy() {
  if (proxyTesting.value || networkSaving.value) return
  proxyTesting.value = true
  networkError.value = ''
  networkNotice.value = ''
  testResult.value = null
  try {
    testResult.value = await post<NetworkTestResult>('/api/network/test', {
      enabled: netDraft.value.enabled,
      url: netDraft.value.url.trim(),
      no_proxy: netDraft.value.no_proxy.trim(),
    })
  } catch (caught: any) {
    networkError.value = String(caught?.message ?? '测试代理失败')
  } finally {
    proxyTesting.value = false
  }
}

// ---------- 缓存诊断 ----------
type ChatModelOption = { id: string; name: string; model: string; enabled: boolean }
type CacheAdvice = { code: string; message: string }
type CacheObserved = {
  window_days: number
  max_turns: number
  long_input_tokens: number
  turns: number
  measured_turns: number
  long_turns: number
  measured_long_turns: number
  cached_input_percent: number | null
  limited: boolean
}
type CacheCost = { currency: string; basis: string; min: number; max: number; amount: number | null; price_date?: string; source?: string }
type CachePlan = {
  max_requests: number
  warmup_per_layout: number
  measured_per_layout: number
  max_output_tokens: number
  max_output_tokens_per_request: number
  max_message_bytes_per_request: number
  timeout_seconds: number
  estimated_input_tokens: number
  unavailable_reason: string | null
  estimated_cost: CacheCost | null
}
type CacheSummary = {
  measured: number
  input_tokens: number | null
  output_tokens: number | null
  hit_tokens: number | null
  miss_tokens: number | null
  hit_percent: number | null
  cost: CacheCost | null
}
type CacheProbeResult = {
  verdict: string
  message: string
  requests: number
  summaries?: { standard?: CacheSummary; stable?: CacheSummary }
  total?: CacheSummary
  model?: string
  revision?: string
  test_id?: string
}
type CacheDiagnostics = {
  model: string
  revision: string
  mode: string
  observed: CacheObserved
  advice: CacheAdvice
  plan: CachePlan
  confirm_token?: string
  result?: CacheProbeResult
}

function formatCost(cost: CacheCost | null | undefined) {
  if (!cost || typeof cost.currency !== 'string') return '—'
  const label = cost.basis === 'reported' ? '接口回传' : '参考'
  if (typeof cost.amount === 'number' && Number.isFinite(cost.amount))
    return cost.currency + ' ' + formatNumber(cost.amount, 6) + '（' + label + '）'
  if (typeof cost.min === 'number' && typeof cost.max === 'number')
    return cost.currency + ' ' + formatNumber(cost.min, 6) + '–' + formatNumber(cost.max, 6) + '（' + label + '）'
  return cost.currency + '（' + label + '）'
}

const chatModels = ref<ChatModelOption[]>([])
const selectedModel = ref('')
const modelsLoading = ref(false)
const modelsError = ref('')
const diag = ref<CacheDiagnostics | null>(null)
const diagLoading = ref(false)
const diagError = ref('')
const diagTesting = ref(false)
const diagTestConfirm = ref(false)
const diagApplying = ref(false)
const diagApplyConfirm = ref<'' | 'enable' | 'disable'>('')
const diagActionError = ref('')
const diagActionNotice = ref('')
let diagSeq = 0
// 付费对照测试可随时取消：中止请求后服务端会停止后续请求，避免继续产生用量。
let diagAbort: AbortController | null = null

const cacheModeLabels: Record<string, string> = {
  standard: '标准布局',
  optimized: '已手动开启缓存优化',
  builtin: '提供方内置前缀缓存',
}
const cacheModeLabel = computed(() => {
  const mode = String(diag.value?.mode ?? '')
  return cacheModeLabels[mode] ?? (mode || '—')
})
const cacheModeTone = computed<'secondary' | 'success' | 'default'>(() => {
  if (diag.value?.mode === 'optimized') return 'success'
  if (diag.value?.mode === 'builtin') return 'default'
  return 'secondary'
})
const adviceLabels: Record<string, string> = {
  healthy: '缓存表现健康',
  insufficient: '样本不足',
  unknown: '缓存计量未知',
  test: '建议付费对照测试',
  review_cost: '费用复核提醒',
}
const adviceLabel = computed(() => {
  const code = String(diag.value?.advice?.code ?? '')
  return adviceLabels[code] ?? (code || '诊断建议')
})
const adviceTone = computed<'success' | 'warning' | 'muted'>(() => {
  const code = diag.value?.advice?.code
  if (code === 'healthy') return 'success'
  if (code === 'test' || code === 'review_cost') return 'warning'
  return 'muted'
})
const cachePlan = computed(() => diag.value?.plan ?? null)
const cacheObserved = computed(() => diag.value?.observed ?? null)
const cacheResult = computed(() => diag.value?.result ?? null)
const cacheTestAvailable = computed(() => {
  const data = diag.value
  return !!data && data.mode === 'standard' && data.advice?.code === 'test' &&
    !data.plan?.unavailable_reason && typeof data.confirm_token === 'string' && data.confirm_token !== ''
})
const cacheTestHint = computed(() => {
  const data = diag.value
  if (!data) return ''
  if (data.mode === 'builtin') return '该连接使用提供方内置前缀缓存，无需手动测试或开启优化。'
  if (data.mode === 'optimized') return '当前已手动开启缓存优化；如需恢复标准布局，可在本卡片底部确认关闭。'
  if (data.plan?.unavailable_reason) return '暂不可运行付费对照测试：' + data.plan.unavailable_reason
  if (data.advice?.code !== 'test') return '当前诊断结果不建议运行付费对照测试。'
  if (cacheTestAvailable.value) return '可运行一次付费对照测试确认稳定前缀是否更省；测试使用当前模型发送受控请求，不会自动保存设置。'
  if (data.result) return '本次诊断已附带最近一次对照测试结果；30 分钟内不会重复签发新的付费测试凭据。'
  return '当前没有可用的测试确认凭据，请重新检查诊断后再试。'
})
const cacheTestMessage = computed(() => {
  const plan = diag.value?.plan
  if (!plan) return '本次调用可能产生费用，确认后立即开始对照测试？'
  const costText = plan.estimated_cost ? '，估算费用 ' + formatCost(plan.estimated_cost) : '，实际费用以服务商账单为准'
  return '本次调用可能产生费用：将向当前模型发送最多 ' + plan.max_requests + ' 次对照请求（每次输出上限 ' + plan.max_output_tokens + ' token）' + costText + '。测试不会保存设置。'
})
const verdictLabels: Record<string, string> = { better: '稳定前缀更省', keep: '保持当前设置', inconclusive: '结论不明确' }
const verdictLabel = computed(() => {
  const verdict = String(cacheResult.value?.verdict ?? '')
  return verdictLabels[verdict] ?? (verdict || '—')
})
const verdictTone = computed<'success' | 'secondary' | 'warning'>(() => {
  const verdict = cacheResult.value?.verdict
  if (verdict === 'better') return 'success'
  if (verdict === 'keep') return 'secondary'
  return 'warning'
})

function summaryCard(label: string, summary: CacheSummary | undefined) {
  return {
    label,
    stats: '测量 ' + formatNumber(summary?.measured) + ' 次 · 命中率 ' + formatPercent(summary?.hit_percent),
    tokens: '输入 ' + formatNumber(summary?.input_tokens) + ' · 输出 ' + formatNumber(summary?.output_tokens) +
      ' · 命中 ' + formatNumber(summary?.hit_tokens) + ' · 未命中 ' + formatNumber(summary?.miss_tokens),
    cost: '费用 ' + formatCost(summary?.cost),
  }
}

const resultSummaries = computed(() => {
  const result = cacheResult.value
  if (!result) return []
  return [summaryCard('标准布局', result.summaries?.standard), summaryCard('稳定前缀', result.summaries?.stable)]
})
const cacheTotalLine = computed(() => {
  const result = cacheResult.value
  const total = result?.total
  if (!result || !total) return ''
  return '合计 ' + formatNumber(result.requests) + ' 次请求 · 命中率 ' + formatPercent(total.hit_percent) +
    ' · 输入 ' + formatNumber(total.input_tokens) + ' · 输出 ' + formatNumber(total.output_tokens) +
    ' · 费用 ' + formatCost(total.cost)
})
const cacheCanEnable = computed(() => {
  const data = diag.value
  const result = data?.result
  return !!data && data.mode === 'standard' && !!result && result.verdict === 'better' &&
    typeof result.test_id === 'string' && result.test_id !== '' && !diagTesting.value
})
const cacheCanDisable = computed(() => diag.value?.mode === 'optimized' && !diagTesting.value)
const cacheApplyMessage = computed(() => {
  if (diagApplyConfirm.value === 'enable')
    return '确认开启缓存优化？将按本次对照测试确认的稳定前缀布局发送后续请求，实际费用以服务商账单为准。'
  if (diagApplyConfirm.value === 'disable')
    return '确认关闭缓存优化？后续请求将恢复标准布局，已有对话与记忆不受影响。'
  return ''
})
const cacheApplyLabel = computed(() => (diagApplyConfirm.value === 'enable' ? '开启缓存优化' : '关闭缓存优化'))

async function loadDiagnostics() {
  const model = selectedModel.value
  if (!model) {
    diag.value = null
    diagLoading.value = false
    return
  }
  const seq = ++diagSeq
  diagLoading.value = true
  diagError.value = ''
  try {
    const data = await api<CacheDiagnostics>('/api/cache-diagnostics?model=' + encodeURIComponent(model))
    if (seq !== diagSeq || selectedModel.value !== model) return
    diag.value = data
  } catch (caught: any) {
    if (seq !== diagSeq || selectedModel.value !== model) return
    diag.value = null
    diagError.value = conflictAwareError(caught, '无法读取缓存诊断')
  } finally {
    if (seq === diagSeq) diagLoading.value = false
  }
}

async function loadCacheModels() {
  modelsLoading.value = true
  modelsError.value = ''
  try {
    const data = await api<any>('/api/model-config')
    const list = Array.isArray(data?.models) ? data.models : []
    chatModels.value = list
      .filter((model: any) => model && model.type === 'chat')
      .map((model: any) => ({
        id: String(model.id),
        name: typeof model.name === 'string' && model.name ? model.name : String(model.id),
        model: typeof model.model === 'string' ? model.model : '',
        enabled: model.enabled !== false,
      }))
    if (!chatModels.value.some((model) => model.id === selectedModel.value)) {
      const preferred = typeof data?.bindings?.chat === 'string' ? data.bindings.chat : ''
      const pick = chatModels.value.find((model) => model.id === preferred) ||
        chatModels.value.find((model) => model.enabled) || chatModels.value[0]
      selectedModel.value = pick?.id ?? ''
    }
    if (selectedModel.value) await loadDiagnostics()
    else diag.value = null
  } catch (caught: any) {
    modelsError.value = conflictAwareError(caught, '无法读取模型配置')
  } finally {
    modelsLoading.value = false
  }
}

function onModelChange(value: string) {
  if (value === selectedModel.value) return
  // 切换模型时中止在途付费测试，防止旧请求继续产生费用或回包覆盖新模型。
  if (diagTesting.value) cancelDiagTestRun()
  selectedModel.value = value
  diag.value = null
  diagError.value = ''
  diagActionError.value = ''
  diagActionNotice.value = ''
  diagTestConfirm.value = false
  diagApplyConfirm.value = ''
  void loadDiagnostics()
}

function reloadCache() {
  if (diagTesting.value) cancelDiagTestRun()
  diagTestConfirm.value = false
  diagApplyConfirm.value = ''
  diagActionError.value = ''
  diagActionNotice.value = ''
  void loadCacheModels()
}

function startDiagTest() {
  if (!cacheTestAvailable.value) return
  diagTestConfirm.value = true
  diagApplyConfirm.value = ''
  diagActionError.value = ''
  diagActionNotice.value = ''
}

function cancelDiagTest() {
  if (!diagTesting.value) diagTestConfirm.value = false
}

function cancelDiagTestRun() {
  diagAbort?.abort()
}

async function submitDiagTest() {
  const data = diag.value
  if (!data || diagTesting.value || !data.confirm_token) return
  diagTesting.value = true
  diagActionError.value = ''
  diagActionNotice.value = ''
  const controller = new AbortController()
  diagAbort = controller
  try {
    const result = await post<CacheProbeResult>('/api/cache-diagnostics/test', {
      model: data.model,
      revision: data.revision,
      confirm_token: data.confirm_token,
      confirm_paid: true,
    }, { signal: controller.signal })
    if (controller.signal.aborted || selectedModel.value !== data.model) return
    diagTestConfirm.value = false
    const next: CacheDiagnostics = { ...data, result }
    delete next.confirm_token
    diag.value = next
    if (result.verdict === 'better') diagActionNotice.value = '对照测试完成：稳定前缀更省，可开启缓存优化。'
    else if (result.verdict === 'keep') diagActionNotice.value = '对照测试完成：稳定前缀未显示更省，建议保持当前设置。'
    else diagActionNotice.value = '对照测试完成：' + (result.message || '结论不明确，建议保持当前设置。')
  } catch (caught: any) {
    const aborted = controller.signal.aborted || caught?.name === 'AbortError'
    if (aborted) {
      if (selectedModel.value === data.model) {
        diagTestConfirm.value = false
        diagActionNotice.value = '对照测试已取消，未保存任何设置。'
      }
    } else if (selectedModel.value === data.model) {
      diagActionError.value = conflictAwareError(caught, '对照测试失败')
    }
  } finally {
    if (diagAbort === controller) {
      diagAbort = null
      diagTesting.value = false
    }
  }
}

function startDiagApply(mode: 'enable' | 'disable') {
  if (mode === 'enable' && !cacheCanEnable.value) return
  if (mode === 'disable' && !cacheCanDisable.value) return
  diagApplyConfirm.value = mode
  diagTestConfirm.value = false
  diagActionError.value = ''
  diagActionNotice.value = ''
}

function cancelDiagApply() {
  if (!diagApplying.value) diagApplyConfirm.value = ''
}

async function submitDiagApply() {
  const data = diag.value
  const mode = diagApplyConfirm.value
  if (!data || !mode || diagApplying.value) return
  if (mode === 'enable' && !data.result?.test_id) {
    diagActionError.value = '缺少有效的对照测试凭据，请重新检查诊断后再开启。'
    diagApplyConfirm.value = ''
    return
  }
  diagApplying.value = true
  diagActionError.value = ''
  diagActionNotice.value = ''
  try {
    const payload: Record<string, unknown> = {
      model: data.model,
      revision: data.revision,
      enabled: mode === 'enable',
    }
    if (mode === 'enable' && data.result?.test_id) payload.test_id = data.result.test_id
    await post('/api/cache-diagnostics/apply', payload)
    if (selectedModel.value === data.model) {
      diagApplyConfirm.value = ''
      diagActionNotice.value = mode === 'enable' ? '已开启缓存优化。' : '已关闭缓存优化，恢复标准布局。'
      await loadDiagnostics()
    }
    void syncSharedRevisions('cache')
  } catch (caught: any) {
    diagActionError.value = conflictAwareError(caught, '保存缓存优化设置失败')
  } finally {
    diagApplying.value = false
  }
}

// ---------- 分区错误标记与刷新 ----------
const tabHasError = computed<Record<SettingsTab, boolean>>(() => ({
  update: Boolean(hostError.value || hostUpdate.value?.error),
  access: Boolean(accessError.value || startupError.value || accessConflict.value || startupConflict.value),
  network: Boolean(networkError.value || networkConflict.value),
  cache: Boolean(modelsError.value || diagError.value || diagActionError.value),
}))

function refreshActive() {
  if (activeTab.value === 'update') void loadHostUpdate()
  else if (activeTab.value === 'access') {
    void loadAccess()
    void loadStartup()
  } else if (activeTab.value === 'network') void loadNetwork()
  else reloadCache()
}

onMounted(() => {
  void loadHostUpdate()
  void loadAccess()
  void loadStartup()
  void loadNetwork()
  void loadCacheModels()
})

// 切到其它分区时停止在途的付费对照测试，避免继续产生用量。
watch(activeTab, (next, previous) => {
  if (previous === 'cache' && next !== 'cache' && diagTesting.value) cancelDiagTestRun()
})

onUnmounted(() => {
  stopHostPoll()
  if (diagTesting.value) cancelDiagTestRun()
})
</script>

<template>
  <PageHeader
    eyebrow="管理"
    title="系统设置"
    description="本体更新、控制台访问、网络代理与下载源、缓存诊断；每个分区独立读取与保存。"
  >
    <template #actions>
      <Button variant="outline" size="sm" @click="refreshActive">
        <Icon name="refresh" />刷新当前分区
      </Button>
    </template>
  </PageHeader>

  <div role="tablist" aria-label="系统设置分区" class="mb-4 flex flex-wrap gap-1 rounded-xl border border-border bg-card p-1">
    <button
      v-for="(tab, index) in tabs"
      :key="tab.id"
      :id="'settings-tab-' + tab.id"
      type="button"
      role="tab"
      :aria-selected="activeTab === tab.id"
      :aria-controls="'settings-panel-' + tab.id"
      :tabindex="activeTab === tab.id ? 0 : -1"
      :class="tabClass(tab.id)"
      @click="activeTab = tab.id"
      @keydown="onTabKeydown($event, index)"
    >
      <Icon :name="tab.icon" />
      <span>{{ tab.label }}</span>
      <span v-if="tabHasError[tab.id]" class="size-1.5 shrink-0 rounded-full bg-destructive" aria-hidden="true" />
    </button>
  </div>

  <!-- 本体更新 -->
  <section
    id="settings-panel-update"
    role="tabpanel"
    aria-labelledby="settings-tab-update"
    v-show="activeTab === 'update'"
    class="@container"
  >
    <Card class="min-w-0">
      <CardHeader>
        <div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <CardTitle>本体更新</CardTitle>
          <div class="flex shrink-0 flex-wrap items-center gap-2">
            <Badge :variant="hostPhaseVariant">{{ hostPhaseLabel }}</Badge>
            <Badge :variant="hostSupportBadge.variant">{{ hostSupportBadge.text }}</Badge>
          </div>
        </div>
        <CardDescription>
          仅在手动点击「检查更新」或「安装」后访问官方 GitHub 发行版；更新包按官方大小与 SHA-256 校验，安装后宿主会自动重启。
        </CardDescription>
      </CardHeader>
      <CardContent class="flex flex-col gap-3">
        <Alert v-if="hostError" tone="danger" role="alert" class="break-all">{{ hostError }}</Alert>
        <Alert v-if="hostNotice" tone="success" class="break-all">{{ hostNotice }}</Alert>
        <Alert v-if="hostUpdate && !hostUpdate.supported" tone="warning" role="alert" class="break-all">
          {{ hostUpdate.error || '当前启动方式不支持在控制台内自动更新。请通过标准启动入口运行 WhaleLife，或按发行说明手动更新；页面不会尝试绕过该限制。' }}
        </Alert>
        <Alert v-else-if="hostUpdate && hostUpdate.error" tone="danger" role="alert" class="break-all">
          {{ hostUpdate.error }}
        </Alert>
        <Alert v-if="hostUpdate && hostUpdate.phase !== 'idle'" tone="info">
          更新流程进行中（{{ hostPhaseLabel }}）。宿主即将重启，期间控制台可能短暂断开，请稍后刷新或重新连接。
        </Alert>
        <Alert
          v-if="hostResultLine"
          :tone="hostResultTone"
          :role="hostUpdate && hostUpdate.lastResult && hostUpdate.lastResult.status === 'failed' ? 'alert' : 'status'"
          class="break-all"
        >{{ hostResultLine }}</Alert>
        <p v-if="hostLoading && !hostUpdate" class="text-xs text-muted-foreground">正在读取本体版本信息…</p>
        <dl v-else-if="hostUpdate" class="divide-y divide-border">
          <div class="flex items-baseline justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
            <dt class="shrink-0 text-xs text-muted-foreground">当前版本</dt>
            <dd class="min-w-0 break-all text-right font-mono text-[13px] font-medium tabular-nums">v{{ hostUpdate.current }}</dd>
          </div>
          <div class="flex items-baseline justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
            <dt class="shrink-0 text-xs text-muted-foreground">最新版本</dt>
            <dd class="min-w-0 break-all text-right text-[13px] font-medium tabular-nums">
              <a
                v-if="hostUpdate.latest && hostLatestUrl"
                :href="hostLatestUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="text-primary underline underline-offset-2"
              >v{{ hostUpdate.latest.version }}</a>
              <span v-else>{{ hostLatestLabel }}</span>
            </dd>
          </div>
          <div class="flex items-baseline justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
            <dt class="shrink-0 text-xs text-muted-foreground">最后检查</dt>
            <dd class="min-w-0 break-all text-right text-[13px] tabular-nums">{{ formatTime(hostUpdate.lastCheckedAt) }}</dd>
          </div>
          <div class="flex items-baseline justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
            <dt class="shrink-0 text-xs text-muted-foreground">更新阶段</dt>
            <dd class="min-w-0 break-all text-right text-[13px]">{{ hostPhaseLabel }}</dd>
          </div>
        </dl>
        <p v-else-if="!hostLoading" class="text-xs text-muted-foreground">尚未读取到本体版本信息。</p>
        <ConfirmBar
          v-if="hostConfirm"
          :message="hostApplyMessage"
          :confirm-label="hostApplyLabel"
          :busy="hostApplying"
          tone="danger"
          @confirm="submitHostApply"
          @cancel="cancelHostApply"
        />
      </CardContent>
      <CardFooter class="flex-wrap justify-end">
        <Button variant="ghost" size="sm" :disabled="hostLoading || hostChecking || hostApplying" @click="loadHostUpdate">
          <Icon name="refresh" />刷新状态
        </Button>
        <Button
          variant="outline"
          size="sm"
          :disabled="hostLoading || hostChecking || hostApplying || hostPhaseBusy || !hostUpdate || !hostUpdate.supported"
          @click="checkHostUpdate"
        >
          <Icon name="search" />{{ hostChecking ? '检查中…' : '检查更新' }}
        </Button>
        <Button size="sm" :disabled="!hostCanApply" @click="startHostApply">
          <Icon name="check" />{{ hostApplying ? '提交中…' : hostApplyLabel }}
        </Button>
      </CardFooter>
    </Card>
  </section>

  <!-- 控制台访问 -->
  <section
    id="settings-panel-access"
    role="tabpanel"
    aria-labelledby="settings-tab-access"
    v-show="activeTab === 'access'"
    class="@container"
  >
    <div class="grid grid-cols-1 gap-4 @4xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <Card class="min-w-0">
        <CardHeader>
          <div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <CardTitle>控制台访问</CardTitle>
            <div class="flex shrink-0 flex-wrap items-center gap-2">
              <Badge :variant="accessPasswordBadge.variant">{{ accessPasswordBadge.text }}</Badge>
              <Badge :variant="accessLanBadge.variant">{{ accessLanBadge.text }}</Badge>
            </div>
          </div>
          <CardDescription>本机与局域网共用一个访问密码；修改密码会注销所有已登录会话。保存后立即生效。</CardDescription>
        </CardHeader>
        <CardContent class="flex flex-col gap-3">
          <Alert v-if="accessError" tone="danger" role="alert" class="break-all">{{ accessError }}</Alert>
          <Alert v-if="passwordChanged" tone="warning" role="alert">
            控制台访问设置已保存；密码已修改或移除，所有已登录会话已注销，请重新登录。
          </Alert>
          <Alert v-if="accessNotice" tone="success">{{ accessNotice }}</Alert>
          <div v-if="accessConflict" class="flex flex-wrap items-center gap-2">
            <Alert tone="warning" role="alert" class="min-w-0 flex-1">
              其它窗口已修改「控制台访问」设置；当前未保存的草稿仍保留，保存已暂停。请先载入最新设置，再重新修改。
            </Alert>
            <Button variant="outline" size="sm" @click="loadAccess"><Icon name="refresh" />载入最新设置</Button>
          </div>
          <Alert v-if="access && access.warning" tone="warning" class="break-all">{{ access.warning }}</Alert>
          <p v-if="accessLoading && !access" class="text-xs text-muted-foreground">正在读取控制台访问设置…</p>
          <template v-else-if="access">
            <dl class="divide-y divide-border">
              <div class="flex items-baseline justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
                <dt class="shrink-0 text-xs text-muted-foreground">本机地址</dt>
                <dd class="min-w-0 break-all text-right text-[13px]">
                  <a
                    v-if="accessLocalUrl"
                    :href="accessLocalUrl"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="font-mono text-primary underline underline-offset-2"
                  >{{ access.localUrl }}</a>
                  <span v-else class="font-mono">{{ access.localUrl || '—' }}</span>
                </dd>
              </div>
              <div class="flex flex-col gap-1.5 py-2.5">
                <dt class="text-xs text-muted-foreground">局域网地址</dt>
                <dd class="min-w-0">
                  <p v-if="!accessLanUrls.length" class="text-xs leading-relaxed text-muted-foreground">当前没有可用的局域网访问地址。</p>
                  <ul v-else class="flex flex-col gap-1">
                    <li v-for="item in accessLanUrls" :key="item.url" class="min-w-0 break-all text-[13px]">
                      <a
                        v-if="item.href"
                        :href="item.href"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="font-mono text-primary underline underline-offset-2"
                      >{{ item.url }}</a>
                      <span v-else class="font-mono">{{ item.url }}</span>
                    </li>
                  </ul>
                </dd>
              </div>
            </dl>
            <div class="flex items-center justify-between gap-4 rounded-lg border border-border bg-muted/40 px-3 py-2.5">
              <div class="min-w-0">
                <p class="text-[13px] font-medium">允许局域网访问</p>
                <p class="text-[11px] leading-normal text-muted-foreground">开启后按所选网卡监听局域网地址；关闭后仅保留本机回环监听。</p>
              </div>
              <Switch v-model="accessDraft.lanEnabled" :disabled="accessSaving" />
            </div>
            <Field
              label="网卡地址"
              for="console-access-address"
              :hint="accessInterfaces.length ? '选择用于局域网监听的本机网卡地址；仅在本机使用时可不选。' : '未检测到可用的非回环网卡地址。'"
            >
              <Select id="console-access-address" v-model="accessDraft.address" :disabled="accessSaving || !accessInterfaces.length">
                <option value="" disabled>请选择网卡</option>
                <option v-for="item in accessInterfaces" :key="item.name + ':' + item.address" :value="item.address">
                  {{ item.name }} · {{ item.address }}
                </option>
              </Select>
            </Field>
            <Field
              label="访问密码"
              for="console-access-password"
              hint="本机与局域网共用；留空保持当前密码不变，修改密码会注销所有已登录会话。"
            >
              <Input
                id="console-access-password"
                v-model="accessDraft.password"
                type="password"
                placeholder="留空不修改"
                autocomplete="new-password"
                :disabled="accessSaving"
              />
            </Field>
            <div v-if="access.hasPassword" class="flex flex-wrap items-center justify-between gap-2">
              <p class="min-w-0 text-[11px] leading-normal text-muted-foreground">
                移除密码后，{{ access.lanEnabled ? '能连到控制台地址的设备都可以' : '本机可以' }}免密码进入。
              </p>
              <Button
                variant="ghost"
                size="sm"
                class="shrink-0 text-destructive hover:text-destructive"
                :disabled="accessSaving"
                @click="removePasswordConfirm = true"
              >移除密码</Button>
            </div>
            <ConfirmBar
              v-if="removePasswordConfirm"
              :message="'确认移除控制台访问密码？移除后' + (access.lanEnabled ? '能连到控制台地址的设备都可以' : '本机可以') + '免密码进入，所有已登录会话会注销。'"
              confirm-label="移除密码"
              :busy="accessSaving"
              @confirm="removeAccessPassword"
              @cancel="removePasswordConfirm = false"
            />
          </template>
          <p v-else-if="!accessLoading" class="text-xs text-muted-foreground">尚未读取到控制台访问设置。</p>
        </CardContent>
        <CardFooter class="flex-wrap justify-end">
          <Button variant="ghost" size="sm" :disabled="accessLoading || accessSaving" @click="loadAccess">
            <Icon name="refresh" />重新读取
          </Button>
          <Button size="sm" :disabled="!access || !accessDirty || accessSaving || accessConflict" @click="saveAccess">
            <Icon name="check" />{{ accessSaving ? '保存中…' : '保存访问设置' }}
          </Button>
        </CardFooter>
      </Card>

      <Card class="min-w-0">
        <CardHeader>
          <CardTitle>启动选项</CardTitle>
          <CardDescription>控制 WhaleLife 启动后是否自动打开控制台浏览器；保存接口不接收 revision，会直接写入启动设置。</CardDescription>
        </CardHeader>
        <CardContent class="flex flex-col gap-3">
          <Alert v-if="startupError" tone="danger" role="alert" class="break-all">{{ startupError }}</Alert>
          <Alert v-if="startupNotice" tone="success">{{ startupNotice }}</Alert>
          <div v-if="startupConflict" class="flex flex-wrap items-center gap-2">
            <Alert tone="warning" role="alert" class="min-w-0 flex-1">
              其它窗口已修改启动设置；当前未保存的草稿仍保留，保存已暂停。请先载入最新设置，再重新修改。
            </Alert>
            <Button variant="outline" size="sm" @click="loadStartup"><Icon name="refresh" />载入最新设置</Button>
          </div>
          <p v-if="startupLoading && startup === null" class="text-xs text-muted-foreground">正在读取启动设置…</p>
          <div
            v-else-if="startup !== null"
            class="flex items-center justify-between gap-4 rounded-lg border border-border bg-muted/40 px-3 py-2.5"
          >
            <div class="min-w-0">
              <p class="text-[13px] font-medium">启动时自动打开控制台</p>
              <p class="text-[11px] leading-normal text-muted-foreground">关闭后启动本体不会自动弹出浏览器，可随时手动打开本机地址。</p>
            </div>
            <Switch v-model="startupDraft" :disabled="startupSaving" />
          </div>
          <p v-else-if="!startupLoading" class="text-xs text-muted-foreground">尚未读取到启动设置。</p>
        </CardContent>
        <CardFooter class="justify-end">
          <Button variant="ghost" size="sm" :disabled="startupLoading || startupSaving" @click="loadStartup">
            <Icon name="refresh" />重新读取
          </Button>
          <Button size="sm" :disabled="!startupDirty || startupLoading || startupSaving || startupConflict" @click="saveStartup">
            <Icon name="check" />{{ startupSaving ? '保存中…' : '保存启动设置' }}
          </Button>
        </CardFooter>
      </Card>
    </div>
  </section>

  <!-- 网络代理与下载源 -->
  <section
    id="settings-panel-network"
    role="tabpanel"
    aria-labelledby="settings-tab-network"
    v-show="activeTab === 'network'"
    class="@container"
  >
    <Card class="min-w-0">
      <CardHeader>
        <div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <CardTitle>网络代理与下载源</CardTitle>
          <div class="flex shrink-0 flex-wrap items-center gap-2">
            <Badge :variant="networkProxyBadge.variant">{{ networkProxyBadge.text }}</Badge>
            <Badge variant="outline">{{ network ? downloadModeLabel(network.settings.download_mode) : '下载源' }}</Badge>
          </div>
        </div>
        <CardDescription>出网代理与下载源可分别设置；下载源独立于代理，关闭代理时仍可使用镜像。镜像只接收公开下载路径，文件仍按 GitHub 记录的摘要校验。</CardDescription>
      </CardHeader>
      <CardContent class="flex flex-col gap-4">
        <Alert v-if="networkError" tone="danger" role="alert" class="break-all">{{ networkError }}</Alert>
        <Alert v-if="networkNotice" tone="success">{{ networkNotice }}</Alert>
        <div v-if="networkConflict" class="flex flex-wrap items-center gap-2">
          <Alert tone="warning" role="alert" class="min-w-0 flex-1">
            其它窗口已修改网络与下载源设置；当前未保存的草稿仍保留，保存已暂停。请先载入最新设置，再重新修改。
          </Alert>
          <Button variant="outline" size="sm" @click="loadNetwork"><Icon name="refresh" />载入最新设置</Button>
        </div>
        <p v-if="networkLoading && !network" class="text-xs text-muted-foreground">正在读取网络设置…</p>
        <template v-else-if="network">
          <Alert v-if="network.invalidProxy" tone="warning" role="alert">
            已保存的代理地址包含凭据或格式不受支持，主干不会启用它，也不会改用环境变量。请重新填写不含凭据的 HTTP 地址，或清空地址后保存。
          </Alert>
          <div class="grid grid-cols-1 gap-4 @4xl:grid-cols-2">
            <div class="flex min-w-0 flex-col gap-3">
              <h4 class="text-[13px] font-semibold text-card-foreground">出网代理</h4>
              <div class="flex items-center justify-between gap-4 rounded-lg border border-border bg-muted/40 px-3 py-2.5">
                <div class="min-w-0">
                  <p class="text-[13px] font-medium">使用出网代理</p>
                  <p class="text-[11px] leading-normal text-muted-foreground">
                    {{ netDraft.enabled ? '已开启：地址留空时使用环境变量 HTTPS_PROXY / HTTP_PROXY 及 NO_PROXY。' : '已关闭：主干不读取环境变量中的代理，单独设置的模型代理仍生效。' }}
                  </p>
                </div>
                <Switch v-model="netDraft.enabled" :disabled="networkSaving || proxyTesting" />
              </div>
              <Field
                label="代理地址"
                for="network-proxy-url"
                hint="例如 http://127.0.0.1:7890；不可包含账号密码、路径、查询参数或片段。开启代理时留空则读取环境变量 HTTPS_PROXY / HTTP_PROXY。"
              >
                <Input
                  id="network-proxy-url"
                  v-model="netDraft.url"
                  placeholder="http://127.0.0.1:7890（留空使用环境变量）"
                  autocomplete="off"
                  :disabled="networkSaving || proxyTesting"
                />
              </Field>
              <Field
                label="NO_PROXY（不走代理的地址）"
                for="network-no-proxy"
                hint="逗号分隔，支持精确主机、.后缀 或 *.后缀，可选 :端口；例如 127.0.0.1,localhost,.example.com。"
              >
                <Input
                  id="network-no-proxy"
                  v-model="netDraft.no_proxy"
                  placeholder="127.0.0.1,localhost"
                  autocomplete="off"
                  :disabled="networkSaving || proxyTesting"
                />
              </Field>
              <dl class="grid gap-1 rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-[11px] leading-normal">
                <div class="flex min-w-0 gap-2">
                  <dt class="shrink-0 text-muted-foreground">当前生效</dt>
                  <dd class="min-w-0 break-all">{{ effectiveSummary }}</dd>
                </div>
                <div v-if="network.effective.enabled" class="flex min-w-0 gap-2">
                  <dt class="shrink-0 text-muted-foreground">绕过列表</dt>
                  <dd class="min-w-0 break-all font-mono">{{ networkNoProxyText }}</dd>
                </div>
                <div v-if="network.invalidProxy" class="flex min-w-0 gap-2">
                  <dt class="shrink-0 text-muted-foreground">旧地址</dt>
                  <dd class="min-w-0 break-all font-mono">{{ network.settings.url }}</dd>
                </div>
              </dl>
              <p class="text-[11px] leading-normal text-muted-foreground">「测试代理」使用当前填写内容访问 github.com，不会保存设置。</p>
              <Alert
                v-if="networkTestLine"
                :tone="testResult && testResult.ok ? 'success' : 'danger'"
                :role="testResult && testResult.ok ? 'status' : 'alert'"
                class="tabular-nums break-all"
              >{{ networkTestLine }}</Alert>
            </div>
            <div class="flex min-w-0 flex-col gap-3">
              <h4 class="text-[13px] font-semibold text-card-foreground">下载源</h4>
              <Field label="本体和插件下载源" for="network-download-mode" :hint="downloadHelpText">
                <Select
                  id="network-download-mode"
                  v-model="netDraft.download_mode"
                  :disabled="networkSaving || proxyTesting"
                >
                  <option v-for="opt in downloadModeOptions" :key="opt.value" :value="opt.value">
                    {{ opt.label }}
                  </option>
                </Select>
              </Field>
              <Field
                v-if="mirrorRequired"
                label="自定义镜像地址"
                for="network-mirror-url"
                hint="须为 HTTPS 地址，不可包含凭据、查询参数或片段；基础地址保留原路径，若需在末尾拼接完整下载链接请写 /{url}。"
              >
                <Input
                  id="network-mirror-url"
                  v-model="netDraft.mirror_url"
                  placeholder="https://mirror.example.com"
                  autocomplete="off"
                  :disabled="networkSaving || proxyTesting"
                />
              </Field>
              <Alert v-if="network.invalidProxy" tone="warning">已保存的旧代理地址已隐藏；单独修改下载源不会清除或启用它。</Alert>
            </div>
          </div>
        </template>
        <p v-else-if="!networkLoading" class="text-xs text-muted-foreground">尚未读取到网络设置。</p>
      </CardContent>
      <CardFooter class="flex-wrap justify-end">
        <Button variant="ghost" size="sm" :disabled="networkLoading || networkSaving || proxyTesting" @click="loadNetwork">
          <Icon name="refresh" />重新读取
        </Button>
        <Button
          variant="outline"
          size="sm"
          :disabled="!network || networkLoading || networkSaving || proxyTesting"
          @click="testProxy"
        >
          <Icon name="spark" />{{ proxyTesting ? '测试中…' : '测试代理' }}
        </Button>
        <Button size="sm" :disabled="!network || networkLoading || networkSaving || proxyTesting || networkConflict" @click="saveNetwork">
          <Icon name="check" />{{ networkSaving ? '保存中…' : '保存网络设置' }}
        </Button>
      </CardFooter>
    </Card>
  </section>

  <!-- 缓存诊断 -->
  <section
    id="settings-panel-cache"
    role="tabpanel"
    aria-labelledby="settings-tab-cache"
    v-show="activeTab === 'cache'"
    class="@container"
  >
    <div class="grid grid-cols-1 gap-4 @4xl:grid-cols-2">
      <Card class="min-w-0">
        <CardHeader>
          <div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <CardTitle>缓存诊断</CardTitle>
            <Badge v-if="diag" :variant="cacheModeTone">{{ cacheModeLabel }}</Badge>
          </div>
          <CardDescription>根据近期会话首轮记录判断提示缓存表现；读取诊断不会调用模型，也不会产生费用。</CardDescription>
        </CardHeader>
        <CardContent class="flex flex-col gap-3">
          <Alert v-if="modelsError" tone="danger" role="alert" class="break-all">{{ modelsError }}</Alert>
          <p v-if="modelsLoading && !chatModels.length" class="text-xs text-muted-foreground">正在读取已配置模型…</p>
          <p v-else-if="!chatModels.length && !modelsError" class="text-xs text-muted-foreground">尚未配置对话模型，请先在「模型服务」中添加并启用对话模型。</p>
          <template v-else>
            <div class="flex min-w-0 flex-wrap items-end gap-2">
              <div class="min-w-[200px] flex-1">
                <Field label="对话模型" for="cache-model">
                  <Select
                    id="cache-model"
                    :model-value="selectedModel"
                    :disabled="diagLoading || diagTesting || diagApplying"
                    @update:model-value="onModelChange"
                  >
                    <option v-for="model in chatModels" :key="model.id" :value="model.id">
                      {{ model.name }} · {{ model.model }}{{ model.enabled ? '' : '（已停用）' }}
                    </option>
                  </Select>
                </Field>
              </div>
              <Button
                variant="outline"
                size="sm"
                class="shrink-0"
                :disabled="diagLoading || diagTesting || diagApplying || !selectedModel"
                @click="reloadCache"
              >
                <Icon name="refresh" />刷新
              </Button>
            </div>
            <Alert v-if="diagError" tone="danger" role="alert" class="break-all">{{ diagError }}</Alert>
            <p v-if="diagLoading && !diag" class="text-xs text-muted-foreground">正在读取缓存诊断…</p>
            <template v-else-if="diag">
              <Alert :tone="adviceTone" class="break-all">
                <span class="font-medium">{{ adviceLabel }}</span>：{{ diag.advice.message }}
              </Alert>
              <dl class="grid gap-1.5 rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-[11px] leading-normal">
                <div class="flex min-w-0 gap-2">
                  <dt class="shrink-0 text-muted-foreground">模型 ID</dt>
                  <dd class="min-w-0 break-all font-mono">{{ diag.model }}</dd>
                </div>
                <div class="flex min-w-0 gap-2">
                  <dt class="shrink-0 text-muted-foreground">配置 revision</dt>
                  <dd class="min-w-0 break-all font-mono">{{ diag.revision }}</dd>
                </div>
                <template v-if="cacheObserved">
                  <div class="flex min-w-0 flex-wrap gap-x-2 gap-y-1">
                    <dt class="shrink-0 text-muted-foreground">近期样本</dt>
                    <dd class="min-w-0 tabular-nums">
                      {{ formatNumber(cacheObserved.turns) }} 轮（有效计量 {{ formatNumber(cacheObserved.measured_turns) }} 轮）
                      <Badge v-if="cacheObserved.limited" variant="warning">样本不完整</Badge>
                    </dd>
                  </div>
                  <div class="flex min-w-0 flex-wrap gap-x-2 gap-y-1">
                    <dt class="shrink-0 text-muted-foreground">长输入</dt>
                    <dd class="min-w-0 tabular-nums">
                      ≥ {{ formatNumber(cacheObserved.long_input_tokens) }} token：{{ formatNumber(cacheObserved.long_turns) }} 轮，其中 {{ formatNumber(cacheObserved.measured_long_turns) }} 轮有缓存计量
                    </dd>
                  </div>
                  <div class="flex min-w-0 flex-wrap gap-x-2 gap-y-1">
                    <dt class="shrink-0 text-muted-foreground">缓存命中占比</dt>
                    <dd class="min-w-0 tabular-nums">{{ formatPercent(cacheObserved.cached_input_percent) }}</dd>
                  </div>
                  <div class="flex min-w-0 flex-wrap gap-x-2 gap-y-1">
                    <dt class="shrink-0 text-muted-foreground">统计窗口</dt>
                    <dd class="min-w-0 tabular-nums">最近 {{ formatNumber(cacheObserved.window_days) }} 天 · 最多 {{ formatNumber(cacheObserved.max_turns) }} 轮</dd>
                  </div>
                </template>
              </dl>
              <div v-if="cachePlan" class="rounded-lg border border-border bg-card px-3 py-2.5">
                <p class="text-[13px] font-medium">付费测试计划</p>
                <p class="mt-1 text-[11px] leading-relaxed tabular-nums text-muted-foreground">
                  最多 {{ formatNumber(cachePlan.max_requests) }} 次请求（预热 {{ formatNumber(cachePlan.warmup_per_layout) }} 轮/布局，正式测量 {{ formatNumber(cachePlan.measured_per_layout) }} 轮/布局）；每次输出上限 {{ formatNumber(cachePlan.max_output_tokens) }} token，总时限 {{ formatNumber(cachePlan.timeout_seconds) }} 秒。
                </p>
                <p class="mt-1 text-[11px] leading-relaxed tabular-nums text-muted-foreground">
                  预估输入 {{ formatNumber(cachePlan.estimated_input_tokens) }} token；估算费用：{{ formatCost(cachePlan.estimated_cost) }}。
                </p>
                <p
                  v-if="cachePlan.unavailable_reason"
                  class="mt-2 break-all rounded-lg border border-warning/30 bg-warning-soft px-2.5 py-2 text-[11px] leading-relaxed text-warning"
                >暂不可运行付费对照测试：{{ cachePlan.unavailable_reason }}</p>
              </div>
            </template>
            <p v-else-if="!diagLoading" class="text-xs text-muted-foreground">尚未读取到缓存诊断。</p>
          </template>
        </CardContent>
      </Card>

      <Card class="min-w-0">
        <CardHeader>
          <div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <CardTitle>对照测试与优化开关</CardTitle>
            <Badge v-if="cacheResult" :variant="verdictTone">{{ verdictLabel }}</Badge>
          </div>
          <CardDescription>仅在诊断建议时运行付费对照测试；开启缓存优化需要当前有效的「更省」测试结果与 test_id，关闭需要当前已手动开启优化。</CardDescription>
        </CardHeader>
        <CardContent class="flex flex-col gap-3">
          <Alert v-if="diagActionError" tone="danger" role="alert" class="break-all">{{ diagActionError }}</Alert>
          <Alert v-if="diagActionNotice" tone="success" class="break-all">{{ diagActionNotice }}</Alert>
          <p v-if="!selectedModel && !modelsLoading" class="text-xs leading-relaxed text-muted-foreground">请先选择已配置的对话模型。</p>
          <template v-else-if="diag">
            <p v-if="cacheTestHint" class="text-[11px] leading-relaxed text-muted-foreground break-words">{{ cacheTestHint }}</p>
            <div v-if="cacheTestAvailable" class="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                :disabled="diagTesting || diagApplying || diagLoading"
                @click="startDiagTest"
              >
                <Icon name="alert" />{{ diagTesting ? '测试中…' : '付费对照测试' }}
              </Button>
              <Button v-if="diagTesting" variant="ghost" size="sm" @click="cancelDiagTestRun">取消测试</Button>
            </div>
            <ConfirmBar
              v-if="diagTestConfirm"
              :message="cacheTestMessage"
              confirm-label="确认付费测试"
              :busy="diagTesting"
              tone="warning"
              @confirm="submitDiagTest"
              @cancel="cancelDiagTest"
            />
            <div v-if="cacheResult" class="flex flex-col gap-2">
              <Alert
                :tone="cacheResult.verdict === 'better' ? 'success' : cacheResult.verdict === 'keep' ? 'muted' : 'warning'"
                class="break-all"
              >
                <span class="font-medium">{{ verdictLabel }}</span>：{{ cacheResult.message }}
              </Alert>
              <p v-if="cacheResult.test_id" class="break-all font-mono text-[11px] text-muted-foreground">test_id：{{ cacheResult.test_id }}</p>
              <div class="grid grid-cols-1 gap-2 @lg:grid-cols-2">
                <div
                  v-for="row in resultSummaries"
                  :key="row.label"
                  class="min-w-0 rounded-lg border border-border bg-muted/40 px-3 py-2.5"
                >
                  <p class="text-xs font-medium">{{ row.label }}</p>
                  <p class="mt-1 text-[11px] leading-relaxed tabular-nums text-muted-foreground">{{ row.stats }}</p>
                  <p class="text-[11px] leading-relaxed tabular-nums text-muted-foreground">{{ row.tokens }}</p>
                  <p class="text-[11px] leading-relaxed tabular-nums text-muted-foreground">{{ row.cost }}</p>
                </div>
              </div>
              <p v-if="cacheTotalLine" class="text-[11px] leading-relaxed tabular-nums text-muted-foreground">{{ cacheTotalLine }}</p>
            </div>
            <p v-else class="text-xs leading-relaxed text-muted-foreground">尚无对照测试结果。仅当诊断建议付费对照测试时，才可在此确认并运行。</p>
            <ConfirmBar
              v-if="diagApplyConfirm"
              :message="cacheApplyMessage"
              :confirm-label="cacheApplyLabel"
              :busy="diagApplying"
              tone="warning"
              @confirm="submitDiagApply"
              @cancel="cancelDiagApply"
            />
          </template>
          <p v-else-if="!modelsLoading && !diagLoading" class="text-xs leading-relaxed text-muted-foreground">读取诊断后，这里会显示对照测试与缓存优化开关。</p>
        </CardContent>
        <CardFooter v-if="diag" class="flex-wrap justify-end">
          <Button
            v-if="diag.mode === 'standard'"
            size="sm"
            :disabled="!cacheCanEnable || diagApplying || diagTesting || diagLoading"
            @click="startDiagApply('enable')"
          >
            <Icon name="check" />{{ diagApplying && diagApplyConfirm === 'enable' ? '应用中…' : '开启缓存优化' }}
          </Button>
          <Button
            v-else-if="diag.mode === 'optimized'"
            variant="outline"
            size="sm"
            :disabled="!cacheCanDisable || diagApplying || diagTesting || diagLoading"
            @click="startDiagApply('disable')"
          >
            <Icon name="alert" />{{ diagApplying && diagApplyConfirm === 'disable' ? '应用中…' : '关闭缓存优化' }}
          </Button>
          <span v-else class="text-[11px] text-muted-foreground">提供方内置优化，无需手动开关。</span>
        </CardFooter>
      </Card>
    </div>
  </section>
</template>
