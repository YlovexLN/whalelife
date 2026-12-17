<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { onMounted, ref } from 'vue'
import Alert from '@/components/ui/Alert.vue'
import Badge from '@/components/ui/Badge.vue'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import CardContent from '@/components/ui/CardContent.vue'
import CardDescription from '@/components/ui/CardDescription.vue'
import CardHeader from '@/components/ui/CardHeader.vue'
import CardTitle from '@/components/ui/CardTitle.vue'
import Icon from '@/components/ui/Icon.vue'
import { api } from '@/lib/api'

type SummaryItem = {
  id: string
  mode?: string
  status?: string
  status_message?: string
  session_name?: string
  updated_at?: string
  bytes?: number
  covered_messages?: number
  source_ids?: string[]
  chars?: number
  scope?: string
  time_range?: { start?: string; end?: string; incomplete?: boolean }
  last_error?: string
  retry_at?: string
  text?: string
}

const STATUS_LABELS: Record<string, string> = {
  ready: '可用',
  pending: '等待生成',
  needs_rebuild: '需要重建',
  failed: '整理失败',
  update_failed: '更新失败，沿用有效正文',
  other_scope: '其他历史范围',
  legacy: '旧版摘要',
  archived: '已存档',
}

const items = ref<SummaryItem[]>([])
const loading = ref(false)
const error = ref('')
const selectedId = ref('')
const detail = ref<SummaryItem | null>(null)
const detailLoading = ref(false)
const detailError = ref('')

function formatTime(value: unknown) {
  if (typeof value !== 'string' || !value) return '—'
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString('zh-CN', { hour12: false })
}

function formatBytes(value: unknown) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return '0 B'
  if (n < 1024) return Math.round(n) + ' B'
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB'
  return (n / 1048576).toFixed(1) + ' MB'
}

function summaryTitle(item: SummaryItem) {
  if (item.mode === 'diary') return '日记'
  if (item.mode === 'short' || item.id.startsWith('s_')) return '短期摘要'
  return '长期概览'
}

async function loadList() {
  loading.value = true
  error.value = ''
  try {
    const data = await api<{ items?: SummaryItem[] }>('/api/memory/summaries')
    items.value = Array.isArray(data?.items) ? data.items : []
    if (selectedId.value && !items.value.some((i) => i.id === selectedId.value)) {
      selectedId.value = ''
      detail.value = null
    }
  } catch (caught: any) {
    error.value = String(caught?.message ?? '无法读取日记与摘要列表')
  } finally {
    loading.value = false
  }
}

async function openDetail(id: string) {
  selectedId.value = id
  detailLoading.value = true
  detailError.value = ''
  try {
    detail.value = await api<SummaryItem>('/api/memory/summary?id=' + encodeURIComponent(id))
  } catch (caught: any) {
    detailError.value = String(caught?.message ?? '无法读取摘要正文')
    detail.value = null
  } finally {
    detailLoading.value = false
  }
}

onMounted(loadList)
</script>

<template>
  <div class="grid grid-cols-1 gap-6 @4xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
    <Card class="min-w-0">
      <CardHeader>
        <div class="flex items-center justify-between gap-2">
          <div>
            <CardTitle>日记与摘要</CardTitle>
            <CardDescription>日记按篇追加并保留来源条数；来源失效的内容不会带入上下文。</CardDescription>
          </div>
          <Button variant="outline" size="sm" :disabled="loading" @click="loadList">
            <Icon name="refresh" />刷新
          </Button>
        </div>
      </CardHeader>
      <CardContent class="flex flex-col gap-2.5">
        <Alert v-if="error" tone="danger" role="alert">{{ error }}</Alert>
        <p v-if="loading && !items.length" class="text-xs text-muted-foreground">正在读取…</p>
        <p v-else-if="!items.length" class="py-6 text-center text-xs text-muted-foreground">
          尚未保存日记或摘要。在上方「上下文与日记」开启自动整理并达到触发比例后才会生成。
        </p>
        <ul v-else class="flex flex-col gap-2">
          <li v-for="item in items" :key="item.id">
            <button
              type="button"
              class="flex w-full min-w-0 flex-col gap-1 rounded-lg border px-3 py-2.5 text-left transition-colors"
              :class="item.id === selectedId ? 'border-primary/40 bg-primary-soft' : 'border-border bg-card hover:bg-accent/60'"
              @click="openDetail(item.id)"
            >
              <div class="flex min-w-0 items-center justify-between gap-2">
                <span class="truncate text-[13px] font-medium text-foreground">
                  {{ summaryTitle(item) }}{{ item.session_name ? ' · ' + item.session_name : '' }}
                </span>
                <Badge :variant="item.status === 'ready' ? 'success' : item.status === 'failed' ? 'destructive' : 'outline'">
                  {{ STATUS_LABELS[item.status || ''] || '旧版摘要' }}
                </Badge>
              </div>
              <span class="text-[11px] tabular-nums text-muted-foreground">
                {{ formatTime(item.updated_at) }} · {{ formatBytes(item.bytes) }}
              </span>
              <span v-if="item.mode === 'diary'" class="text-[11px] text-muted-foreground">
                覆盖 {{ item.covered_messages ?? item.source_ids?.length ?? 0 }} 条原文 · {{ item.chars ?? 0 }} 字符
              </span>
              <span v-if="item.last_error" class="text-[11px] text-destructive break-all">{{ item.last_error }}</span>
            </button>
          </li>
        </ul>
      </CardContent>
    </Card>

    <Card class="min-w-0">
      <CardHeader>
        <CardTitle>{{ detail ? summaryTitle(detail) : '摘要详情' }}</CardTitle>
        <CardDescription v-if="detail">
          {{ detail.session_name ? detail.session_name + ' · ' : '' }}{{ detail.id }}
        </CardDescription>
        <CardDescription v-else>从左侧选择一篇日记或摘要查看状态与正文。</CardDescription>
      </CardHeader>
      <CardContent class="flex flex-col gap-3">
        <Alert v-if="detailError" tone="danger" role="alert">{{ detailError }}</Alert>
        <p v-if="detailLoading" class="text-xs text-muted-foreground">正在读取摘要正文…</p>
        <template v-else-if="detail">
          <p v-if="detail.status_message" class="text-xs text-muted-foreground">{{ detail.status_message }}</p>
          <p v-if="detail.mode === 'diary' && detail.time_range?.start" class="text-[11px] text-muted-foreground">
            原始记录时间：{{ formatTime(detail.time_range.start) }} 至 {{ formatTime(detail.time_range.end) }}{{ detail.time_range.incomplete ? '（部分时间缺失）' : '' }}
          </p>
          <Alert v-if="detail.last_error" tone="danger" role="alert">{{ detail.last_error }}</Alert>
          <pre
            v-if="detail.text"
            class="max-h-[480px] overflow-auto whitespace-pre-wrap break-all rounded-lg border border-border bg-muted/40 p-3 font-mono text-xs leading-relaxed text-foreground"
          >{{ detail.text }}</pre>
          <p v-else class="text-xs text-muted-foreground">当前没有可用正文。</p>
        </template>
      </CardContent>
    </Card>
  </div>
</template>
