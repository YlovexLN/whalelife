<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed, ref, watch } from 'vue'
import Alert from '@/components/ui/Alert.vue'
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
import Switch from '@/components/ui/Switch.vue'
import { api, post } from '@/lib/api'
import { DEFAULT_DIARY_LIMIT, formatUsageBucket, type UsageBucket } from '@/lib/context-format'
import {
  DEFAULT_PAGE_SIZE,
  isValidPageSize,
  normalizePageSize,
  offsetForPage,
  pageForOffset,
  pageNumbers as pageNumberList,
} from '@/lib/paging'

const props = withDefaults(defineProps<{ sessionId: string; refreshToken?: number }>(), { refreshToken: 0 })
// 保存额度或空间后通知外层刷新同一档案的上下文，避免两个入口显示不一致。
const emit = defineEmits<{ (event: 'saved'): void }>()

type SpaceItem = { id: string; name?: string; joined?: boolean }
type KnowledgeItem = Record<string, any>
type KnowledgeSettings = {
  enabled?: boolean
  half_life_days?: number
  recall_tokens?: number
  daily_memory_tokens?: number
  unlimited_memory_tokens?: boolean
}
type KnowledgeResponse = {
  items: KnowledgeItem[]
  total?: number
  offset?: number
  limit?: number
  spaces?: SpaceItem[]
  memberships?: string[]
  settings?: KnowledgeSettings
  trace?: { query?: string; selected?: unknown[]; estimated_tokens?: number } | null
  usage?: { chat?: UsageBucket; memory?: UsageBucket }
}

const KIND_LABELS: Record<string, string> = {
  fact: '事实',
  cognition: '认知',
  episode: '经历',
  experience: '经历',
  plugin_context: '会话背景',
}
const STATUS_LABELS: Record<string, string> = {
  active: '有效',
  archived: '已归档',
  superseded: '已替代',
  review: '待复核',
  invalid: '已失效',
}

// 与旧控制台一致：默认每页 25 条，可选 1–100，选择保存在 localStorage('whaleMemoryPageSize')。
const PAGE_SIZE_STORAGE = 'whaleMemoryPageSize'
function readPageSize(): number {
  try {
    const saved = Number(window.localStorage.getItem(PAGE_SIZE_STORAGE))
    return normalizePageSize(saved)
  } catch {
    // 隐私模式或存储不可用时用默认值。
    return DEFAULT_PAGE_SIZE
  }
}
const pageSize = ref(readPageSize())
const pageSizeDraft = ref(String(pageSize.value))
const pageDraft = ref('1')
const pageError = ref('')
const data = ref<KnowledgeResponse | null>(null)
const loading = ref(false)
const error = ref('')
const notice = ref('')

const queryDraft = ref('')
const query = ref('')
const includeArchived = ref(false)
const offset = ref(0)
const busyRecordId = ref('')
const shareRecordId = ref('')
const shareSpaceId = ref('')

// 共享空间管理
const newSpaceName = ref('')
const spaceBusy = ref(false)

// 自动检索与额度设置
const recallEnabled = ref(true)
const halfLifeDays = ref('30')
const recallTokens = ref('800')
const dailyMemoryTokens = ref(String(DEFAULT_DIARY_LIMIT))
const unlimitedMemoryTokens = ref(false)
const settingsSaving = ref(false)

let requestSeq = 0
// 数据当前所属档案：只有与 props.sessionId 一致时表单和加入/退出才可用。
const loadedSessionId = ref('')
const dataReady = computed(() => Boolean(data.value) && loadedSessionId.value === props.sessionId)

const items = computed<KnowledgeItem[]>(() => (Array.isArray(data.value?.items) ? data.value.items : []))
const spaces = computed<SpaceItem[]>(() => (Array.isArray(data.value?.spaces) ? data.value.spaces : []))
const joinedSpaceIds = computed(() => {
  const set = new Set<string>()
  for (const id of data.value?.memberships ?? []) set.add(id)
  for (const space of spaces.value) if (space.joined) set.add(space.id)
  return set
})
const joinedSpaces = computed(() => spaces.value.filter((space) => joinedSpaceIds.value.has(space.id)))
const total = computed(() => {
  const raw = data.value?.total
  return typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0 ? raw : offset.value + items.value.length
})
const pageFrom = computed(() => (total.value ? offset.value + 1 : 0))
const pageTo = computed(() => Math.min(offset.value + pageSize.value, total.value))
const pageCount = computed(() => (total.value ? Math.ceil(total.value / pageSize.value) : 0))
const currentPage = computed(() => (total.value ? pageForOffset(offset.value, pageSize.value) : 0))
const pageNumbers = computed<number[]>(() => pageNumberList(currentPage.value, pageCount.value))

function formatTime(value: unknown) {
  if (typeof value !== 'string' || !value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { hour12: false })
}

function sourceLabel(source: any) {
  return typeof source === 'string' ? source : source?.plugin || source?.type || '未记录'
}

function freshnessText(value: unknown) {
  const n = Number(value)
  return Number.isFinite(n) ? (Math.max(0, Math.min(1, n)) * 100).toFixed(0) + '%' : '—'
}

function syncSettingsForm(settings?: KnowledgeSettings) {
  recallEnabled.value = settings?.enabled !== false
  halfLifeDays.value = String(settings?.half_life_days ?? 30)
  recallTokens.value = String(settings?.recall_tokens ?? 800)
  dailyMemoryTokens.value = String(settings?.daily_memory_tokens ?? DEFAULT_DIARY_LIMIT)
  unlimitedMemoryTokens.value = settings?.unlimited_memory_tokens === true
}

function resetForSession() {
  data.value = null
  loadedSessionId.value = ''
  shareRecordId.value = ''
  shareSpaceId.value = ''
  notice.value = ''
  error.value = ''
  pageError.value = ''
}

async function load() {
  if (!props.sessionId) return
  const target = props.sessionId
  const seq = ++requestSeq
  loading.value = true
  error.value = ''
  try {
    const params = new URLSearchParams({
      id: target,
      query: query.value,
      archived: String(includeArchived.value),
      offset: String(offset.value),
      limit: String(pageSize.value),
    })
    const res = await api<KnowledgeResponse>('/api/memory/knowledge?' + params.toString())
    if (seq !== requestSeq || props.sessionId !== target) return
    data.value = res
    loadedSessionId.value = target
    syncSettingsForm(res.settings)
  } catch (caught: any) {
    if (seq !== requestSeq || props.sessionId !== target) return
    // 读取失败时清掉旧档案的数据，避免用上一个档案的空间与额度继续操作。
    data.value = null
    loadedSessionId.value = ''
    error.value = String(caught?.message ?? '无法读取记忆检索与空间')
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}

watch(() => props.sessionId, () => {
  resetForSession()
  offset.value = 0
  load()
}, { immediate: true })

// 「上下文与日记」保存了额度或策略后，外层会递增 refreshToken，这里重新读取同一档案的设置。
watch(() => props.refreshToken, (next, previous) => {
  if (!next || next === previous || !props.sessionId) return
  load()
})

function submitSearch() {
  query.value = queryDraft.value.trim()
  offset.value = 0
  load()
}

function toggleArchived(next: boolean) {
  includeArchived.value = next
  offset.value = 0
  load()
}

function goPage(delta: number) {
  goToPage(currentPage.value + delta)
}

function goToPage(page: number) {
  const pages = pageCount.value
  if (!pages || page < 1 || page > pages || page === currentPage.value) return
  offset.value = offsetForPage(page, pageSize.value)
  pageDraft.value = String(page)
  load()
}

function submitJumpPage() {
  pageError.value = ''
  const pages = pageCount.value
  const target = Number(pageDraft.value)
  if (!pages || !Number.isInteger(target) || target < 1 || target > pages) {
    pageError.value = '请输入 1 到 ' + (pages || 1) + ' 之间的整数页码'
    return
  }
  goToPage(target)
}

function applyPageSize() {
  pageError.value = ''
  const next = Number(pageSizeDraft.value)
  if (!isValidPageSize(next)) {
    pageError.value = '每页条数请输入 1 到 100 之间的整数'
    return
  }
  if (next === pageSize.value) return
  pageSize.value = next
  offset.value = 0
  pageDraft.value = '1'
  try {
    window.localStorage.setItem(PAGE_SIZE_STORAGE, String(next))
  } catch {
    // 存储失败不影响本次分页。
  }
  load()
}

async function recordAction(recordId: string, action: string, spaceId?: string) {
  if (!props.sessionId || busyRecordId.value) return
  busyRecordId.value = recordId
  error.value = ''
  notice.value = ''
  try {
    await post('/api/memory/knowledge', {
      id: props.sessionId,
      record_id: recordId,
      action,
      ...(spaceId ? { space_id: spaceId } : {}),
    })
    shareRecordId.value = ''
    notice.value = action === 'share' ? '记忆已分享到所选共享空间。' : '记忆状态已更新。'
    await load()
  } catch (caught: any) {
    error.value = String(caught?.message ?? '更新记忆失败')
  } finally {
    busyRecordId.value = ''
  }
}

function openShare(recordId: string) {
  if (shareRecordId.value === recordId) {
    shareRecordId.value = ''
    return
  }
  shareRecordId.value = recordId
  shareSpaceId.value = joinedSpaces.value[0]?.id ?? ''
}

async function createSpace() {
  const name = newSpaceName.value.trim()
  if (!name || spaceBusy.value) return
  spaceBusy.value = true
  error.value = ''
  notice.value = ''
  try {
    await post('/api/memory/spaces', { name })
    newSpaceName.value = ''
    notice.value = '共享空间已创建，可按需加入当前会话。'
    await load()
  } catch (caught: any) {
    error.value = String(caught?.message ?? '创建共享空间失败')
  } finally {
    spaceBusy.value = false
  }
}

async function toggleSpace(spaceId: string) {
  const target = props.sessionId
  if (!target || !data.value || !dataReady.value || spaceBusy.value) return
  spaceBusy.value = true
  error.value = ''
  notice.value = ''
  try {
    const memberships = new Set(joinedSpaceIds.value)
    const wasJoined = memberships.has(spaceId)
    if (wasJoined) memberships.delete(spaceId)
    else memberships.add(spaceId)
    const s = data.value.settings ?? {}
    await post('/api/memory/settings', {
      id: target,
      settings: {
        enabled: s.enabled !== false,
        half_life_days: s.half_life_days ?? 30,
        recall_tokens: s.recall_tokens ?? 800,
      },
      memberships: [...memberships],
    })
    if (props.sessionId !== target) return
    notice.value = wasJoined ? '所选会话已退出该共享空间。' : '所选会话已加入该共享空间。'
    await load()
    emit('saved')
  } catch (caught: any) {
    if (props.sessionId !== target) return
    error.value = String(caught?.message ?? '更新共享空间归属失败')
  } finally {
    spaceBusy.value = false
  }
}

async function saveSettings() {
  const target = props.sessionId
  if (!target || !data.value || !dataReady.value || settingsSaving.value) return
  settingsSaving.value = true
  error.value = ''
  notice.value = ''
  try {
    const saved = data.value.settings ?? {}
    const budget: Record<string, unknown> = {}
    const amount = Number(dailyMemoryTokens.value)
    if (!unlimitedMemoryTokens.value && amount !== (saved.daily_memory_tokens ?? DEFAULT_DIARY_LIMIT)) {
      budget.daily_memory_tokens = amount
    }
    if (budget.daily_memory_tokens !== undefined || unlimitedMemoryTokens.value !== (saved.unlimited_memory_tokens === true)) {
      budget.unlimited_memory_tokens = unlimitedMemoryTokens.value
    }
    await post('/api/memory/settings', {
      id: target,
      settings: {
        enabled: recallEnabled.value,
        half_life_days: Number(halfLifeDays.value),
        recall_tokens: Number(recallTokens.value),
        ...budget,
      },
      memberships: [...joinedSpaceIds.value],
    })
    if (props.sessionId !== target) return
    notice.value = '自动检索与整理额度设置已保存。'
    await load()
    // 额度设置与「上下文与日记」共用同一份档案配置，保存后通知外层重新读取。
    emit('saved')
  } catch (caught: any) {
    if (props.sessionId !== target) return
    error.value = String(caught?.message ?? '保存记忆设置失败')
  } finally {
    settingsSaving.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <Alert v-if="error" tone="danger" role="alert">{{ error }}</Alert>
    <Alert v-if="notice" tone="success" role="status">{{ notice }}</Alert>
    <Alert v-else-if="!dataReady && !loading" tone="warning" role="status">
      尚未读取到当前档案的记忆设置，保存与加入/退出共享空间暂不可用；请点击「刷新」重新读取。
    </Alert>

    <div class="grid grid-cols-1 gap-6 @4xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <!-- 左侧：记忆检索列表 -->
      <Card class="min-w-0">
        <CardHeader>
          <div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>记忆检索</CardTitle>
              <CardDescription>检索当前会话及已加入共享空间里的记忆片段；支持置顶、归档、恢复、撤回修订和分享。</CardDescription>
            </div>
            <Badge variant="secondary" class="tabular-nums">共 {{ total }} 条</Badge>
          </div>
        </CardHeader>
        <CardContent class="flex flex-col gap-3">
          <form class="flex flex-wrap items-center gap-2" @submit.prevent="submitSearch">
            <div class="min-w-[180px] flex-1">
              <Input v-model="queryDraft" type="search" placeholder="输入关键词、名称或旧事…" class="h-8 text-xs" />
            </div>
            <Button variant="outline" size="sm" type="submit" :disabled="loading">
              <Icon name="search" />搜索
            </Button>
            <div class="flex items-center gap-2 pl-1">
              <Switch :model-value="includeArchived" :disabled="loading" aria-label="包含已归档与待复核" @update:model-value="toggleArchived" />
              <span class="text-xs text-muted-foreground">包含已归档/待复核</span>
            </div>
          </form>

          <p v-if="loading && !data" class="text-xs text-muted-foreground">正在检索记忆…</p>
          <p v-else-if="!items.length" class="py-6 text-center text-xs text-muted-foreground">
            暂无匹配记忆。可调整关键词或勾选包含已归档。
          </p>
          <div v-else class="flex flex-col gap-3">
            <article
              v-for="item in items"
              :key="item.id || item.ts"
              class="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-card p-3"
            >
              <div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="text-xs font-semibold text-foreground">{{ KIND_LABELS[item.kind] || item.kind || '记忆' }}</span>
                  <Badge v-if="item.status" :variant="item.status === 'active' ? 'secondary' : 'outline'">
                    {{ STATUS_LABELS[item.status] || item.status }}
                  </Badge>
                  <Badge v-if="item.pinned" variant="success">已置顶</Badge>
                </div>
                <span class="text-[11px] tabular-nums text-muted-foreground">{{ formatTime(item.ts) }}</span>
              </div>

              <p class="whitespace-pre-wrap break-all text-xs leading-relaxed text-foreground">{{ item.text }}</p>

              <p class="text-[11px] text-muted-foreground">
                来源：{{ sourceLabel(item.source || item.origin) }} · 鲜活度 {{ freshnessText(item.freshness) }}
                <template v-if="Number.isFinite(item.score)"> · 相关得分 {{ Number(item.score).toFixed(2) }}</template>
              </p>

              <p v-if="item.reason" class="text-[11px] text-muted-foreground break-all">
                召回依据：{{ typeof item.reason === 'string' ? item.reason : JSON.stringify(item.reason) }}
              </p>

              <div v-if="item.kind !== 'plugin_context' && item.id" class="flex flex-wrap items-center gap-1.5 pt-1">
                <Button
                  variant="outline"
                  size="sm"
                  :disabled="busyRecordId === item.id"
                  @click="recordAction(item.id, item.pinned ? 'unpin' : 'pin')"
                >{{ item.pinned ? '取消置顶' : '置顶' }}</Button>
                <Button
                  v-if="!item.superseded_by && !item.reverted_at"
                  variant="outline"
                  size="sm"
                  :disabled="busyRecordId === item.id"
                  @click="recordAction(item.id, item.status === 'archived' || item.status === 'review' ? 'restore' : 'archive')"
                >{{ item.status === 'review' ? '确认有效' : item.status === 'archived' ? '恢复' : '归档' }}</Button>
                <Button
                  v-if="!item.superseded_by && !item.reverted_at && Array.isArray(item.supersedes) && item.supersedes.length"
                  variant="outline"
                  size="sm"
                  :disabled="busyRecordId === item.id"
                  @click="recordAction(item.id, 'undo')"
                >撤回修订</Button>
                <Button
                  v-if="joinedSpaces.length"
                  variant="ghost"
                  size="sm"
                  :disabled="busyRecordId === item.id"
                  @click="openShare(item.id)"
                >分享到空间</Button>
              </div>

              <div
                v-if="shareRecordId === item.id && joinedSpaces.length"
                class="mt-1 flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted/40 p-2"
              >
                <Select v-model="shareSpaceId" class="h-8 max-w-[220px] text-xs">
                  <option v-for="space in joinedSpaces" :key="space.id" :value="space.id">
                    {{ space.name || space.id }}
                  </option>
                </Select>
                <Button size="sm" :disabled="!shareSpaceId || busyRecordId === item.id" @click="recordAction(item.id, 'share', shareSpaceId)">
                  确认分享
                </Button>
                <Button variant="ghost" size="sm" @click="shareRecordId = ''">取消</Button>
              </div>
            </article>
          </div>

          <div v-if="data?.trace" class="rounded-lg border border-border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
            上次聊天自动检索：查询「{{ data.trace.query || '无' }}」· 选中 {{ data.trace.selected?.length || 0 }} 条 · 估算 {{ Number(data.trace.estimated_tokens || 0).toLocaleString('zh-CN') }} tokens
          </div>
        </CardContent>
        <CardFooter v-if="total > 0" class="flex-col items-stretch gap-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-[11px] tabular-nums text-muted-foreground">第 {{ currentPage }} / {{ pageCount }} 页 · 第 {{ pageFrom }}–{{ pageTo }} 条，共 {{ total }} 条</span>
            <div class="flex flex-wrap items-center gap-1.5">
              <Button variant="outline" size="sm" :disabled="loading || offset <= 0" @click="goPage(-1)">上一页</Button>
              <template v-for="(value, index) in pageNumbers" :key="value">
                <span v-if="index && value - pageNumbers[index - 1] > 1" class="px-0.5 text-xs text-muted-foreground" aria-hidden="true">…</span>
                <Button
                  :variant="value === currentPage ? 'default' : 'outline'"
                  size="sm"
                  :aria-current="value === currentPage ? 'page' : undefined"
                  :aria-label="'第 ' + value + ' 页'"
                  :disabled="loading || value === currentPage"
                  @click="goToPage(value)"
                >{{ value }}</Button>
              </template>
              <Button variant="outline" size="sm" :disabled="loading || offset + pageSize >= total" @click="goPage(1)">下一页</Button>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
            <form class="flex items-center gap-1.5 text-xs" @submit.prevent="submitJumpPage">
              <label for="mem-knowledge-page" class="text-muted-foreground">跳至</label>
              <Input
                id="mem-knowledge-page"
                v-model="pageDraft"
                type="number"
                min="1"
                :max="pageCount || 1"
                step="1"
                class="h-8 w-16 text-xs"
                :disabled="loading || !pageCount"
              />
              <span class="text-muted-foreground">页</span>
              <Button variant="outline" size="sm" type="submit" :disabled="loading || !pageCount">跳转</Button>
            </form>
            <form class="flex items-center gap-1.5 text-xs" @submit.prevent="applyPageSize">
              <label for="mem-knowledge-size" class="text-muted-foreground">每页</label>
              <Input
                id="mem-knowledge-size"
                v-model="pageSizeDraft"
                type="number"
                min="1"
                max="100"
                step="1"
                class="h-8 w-16 text-xs"
                :disabled="loading"
              />
              <span class="text-muted-foreground">条</span>
              <Button variant="outline" size="sm" type="submit" :disabled="loading">应用</Button>
            </form>
          </div>
          <p v-if="pageError" role="alert" class="text-xs text-destructive">{{ pageError }}</p>
        </CardFooter>
      </Card>

      <!-- 右侧：共享空间 + 自动检索设置 -->
      <div class="flex min-w-0 flex-col gap-6">
        <Card class="min-w-0">
          <CardHeader>
            <CardTitle>共享记忆空间</CardTitle>
            <CardDescription>所选会话加入后才能检索该空间；退出不影响空间内已保存的记忆。</CardDescription>
          </CardHeader>
          <CardContent class="flex flex-col gap-3">
            <form class="flex items-center gap-2" @submit.prevent="createSpace">
              <Input v-model="newSpaceName" maxlength="60" placeholder="新空间名称（如：共同项目）" class="h-8 text-xs" :disabled="spaceBusy" />
              <Button size="sm" type="submit" :disabled="spaceBusy || !newSpaceName.trim()">
                <Icon name="plus" />新建
              </Button>
            </form>
            <p v-if="!spaces.length" class="text-xs text-muted-foreground">暂无共享空间。</p>
            <ul v-else class="divide-y divide-border">
              <li v-for="space in spaces" :key="space.id" class="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                <div class="min-w-0">
                  <p class="truncate text-[13px] font-medium text-foreground">{{ space.name || space.id }}</p>
                  <p class="truncate font-mono text-[11px] text-muted-foreground">
                    {{ space.id }} · {{ joinedSpaceIds.has(space.id) ? '已加入' : '未加入' }}
                  </p>
                </div>
                <Button
                  size="sm"
                  :variant="joinedSpaceIds.has(space.id) ? 'outline' : 'default'"
                  :disabled="spaceBusy || !dataReady"
                  @click="toggleSpace(space.id)"
                >{{ joinedSpaceIds.has(space.id) ? '退出' : '加入' }}</Button>
              </li>
            </ul>
          </CardContent>
        </Card>

        <Card class="min-w-0">
          <CardHeader>
            <CardTitle>自动检索与整理额度</CardTitle>
            <CardDescription>控制对话时补充召回的 token 预算、半衰期及每日日记整理额度。</CardDescription>
          </CardHeader>
          <CardContent class="flex flex-col gap-3">
            <form class="flex flex-col gap-3" @submit.prevent="saveSettings">
              <div class="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
                <span class="text-xs font-medium">启用自动记忆召回</span>
                <Switch v-model="recallEnabled" :disabled="settingsSaving || !dataReady" aria-label="启用自动记忆召回" />
              </div>
              <div class="grid grid-cols-2 gap-3">
                <div class="flex flex-col gap-1">
                  <label for="mem-half-life" class="text-xs font-medium">半衰期（天）</label>
                  <Input id="mem-half-life" v-model="halfLifeDays" type="number" class="h-8 text-xs" :disabled="settingsSaving || !dataReady" />
                </div>
                <div class="flex flex-col gap-1">
                  <label for="mem-recall-tokens" class="text-xs font-medium">检索上限（token）</label>
                  <Input id="mem-recall-tokens" v-model="recallTokens" type="number" class="h-8 text-xs" :disabled="settingsSaving || !dataReady" />
                </div>
              </div>
              <div class="flex flex-col gap-1">
                <label for="mem-daily-limit" class="text-xs font-medium">每日整理额度（token）</label>
                <Input id="mem-daily-limit" v-model="dailyMemoryTokens" type="number" class="h-8 text-xs" :disabled="settingsSaving || !dataReady || unlimitedMemoryTokens" />
              </div>
              <div class="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
                <span class="text-xs font-medium">不限制每日整理额度</span>
                <Switch v-model="unlimitedMemoryTokens" :disabled="settingsSaving || !dataReady" aria-label="不限制每日整理额度" />
              </div>
              <div class="flex justify-end">
                <Button size="sm" type="submit" :disabled="settingsSaving || !dataReady">
                  <Icon name="check" />{{ settingsSaving ? '保存中…' : '保存记忆设置' }}
                </Button>
              </div>
            </form>
            <div v-if="data?.usage" class="flex flex-col gap-1 border-t border-border pt-2.5 text-[11px] text-muted-foreground">
              <p>聊天累计：{{ formatUsageBucket(data.usage.chat) }}</p>
              <p>记忆整理累计：{{ formatUsageBucket(data.usage.memory) }}</p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  </div>
</template>
