<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed, ref, watch } from 'vue'
import Alert from '@/components/ui/Alert.vue'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import CardContent from '@/components/ui/CardContent.vue'
import CardDescription from '@/components/ui/CardDescription.vue'
import CardFooter from '@/components/ui/CardFooter.vue'
import CardHeader from '@/components/ui/CardHeader.vue'
import CardTitle from '@/components/ui/CardTitle.vue'
import Icon from '@/components/ui/Icon.vue'
import Select from '@/components/ui/Select.vue'
import Textarea from '@/components/ui/Textarea.vue'
import { api, post } from '@/lib/api'

const props = defineProps<{ sessionId: string }>()

type LocalFactHistory = { at?: string; text?: string }
type LocalFactsResponse = { text: string; revision: string; history?: LocalFactHistory[] }

const text = ref('')
const original = ref('')
const revision = ref('')
const history = ref<LocalFactHistory[]>([])
const selectedHistory = ref('0')
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const notice = ref('')
let seq = 0
// 表单当前所属档案：只有与 props.sessionId 一致、且读取成功时才能保存。
const loadedSessionId = ref('')
const dataReady = computed(() => loadedSessionId.value === props.sessionId && revision.value !== '')

const charCount = computed(() => Array.from(text.value).length)
const overLimit = computed(() => charCount.value > 100)
const dirty = computed(() => text.value !== original.value)

function formatTime(value: unknown) {
  if (typeof value !== 'string' || !value) return '—'
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString('zh-CN', { hour12: false })
}

function previewText(value?: string) {
  const chars = Array.from(value || '（空白）')
  return chars.length > 36 ? chars.slice(0, 36).join('') + '…' : chars.join('')
}

function resetForSession() {
  text.value = ''
  original.value = ''
  revision.value = ''
  history.value = []
  selectedHistory.value = '0'
  loadedSessionId.value = ''
  error.value = ''
  notice.value = ''
}

async function load() {
  if (!props.sessionId) return
  const target = props.sessionId
  const cur = ++seq
  loading.value = true
  error.value = ''
  try {
    const data = await api<LocalFactsResponse>('/api/memory/local-facts?id=' + encodeURIComponent(target))
    if (cur !== seq || props.sessionId !== target) return
    text.value = String(data?.text ?? '')
    original.value = text.value
    revision.value = String(data?.revision ?? '')
    history.value = Array.isArray(data?.history) ? data.history : []
    selectedHistory.value = '0'
    loadedSessionId.value = target
  } catch (caught: any) {
    if (cur !== seq || props.sessionId !== target) return
    // 读取失败时清掉旧档案的正文，避免拿上一个档案的内容去保存。
    resetForSession()
    error.value = String(caught?.message ?? '无法读取独立事实')
  } finally {
    if (cur === seq) loading.value = false
  }
}

watch(() => props.sessionId, () => {
  resetForSession()
  load()
}, { immediate: true })

function loadHistoryItem() {
  const item = history.value[Number(selectedHistory.value)]
  if (!item) return
  text.value = String(item.text ?? '')
  notice.value = '已将历史版本载入编辑框，核对后点击保存。'
}

async function save() {
  const target = props.sessionId
  if (!target || saving.value || overLimit.value || !dataReady.value) return
  saving.value = true
  error.value = ''
  notice.value = ''
  try {
    const res = await post<LocalFactsResponse>('/api/memory/local-facts', {
      id: target,
      text: text.value,
      revision: revision.value,
    })
    if (props.sessionId !== target) return
    text.value = String(res?.text ?? text.value)
    original.value = text.value
    revision.value = String(res?.revision ?? revision.value)
    loadedSessionId.value = target
    notice.value = '独立事实已保存，下一轮对话起生效。'
    await load()
  } catch (caught: any) {
    if (props.sessionId !== target) return
    error.value = caught?.status === 409 ? '独立事实版本已变化，请重新读取后再保存。' : String(caught?.message ?? '保存独立事实失败')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Card class="min-w-0">
    <CardHeader>
      <CardTitle>所选档案的独立事实</CardTitle>
      <CardDescription>仅绑定当前会话档案，切换人格时保留；你和 AI 均可更新，最多 100 个字符（含标点、空格和换行）。</CardDescription>
    </CardHeader>
    <CardContent class="flex flex-col gap-3">
      <Alert v-if="error" tone="danger" role="alert">{{ error }}</Alert>
      <Alert v-if="notice" tone="success" role="status">{{ notice }}</Alert>
      <p v-if="loading && !dataReady" class="text-xs text-muted-foreground">正在读取独立事实…</p>
      <p v-else-if="!dataReady" class="text-xs text-muted-foreground">尚未读取到当前档案的独立事实，保存暂不可用；请点击「重新读取」。</p>
      <template v-else>
        <Textarea
          v-model="text"
          :rows="4"
          :disabled="saving"
          placeholder="记录仅属于当前会话的精简事实（最多 100 字）…"
        />
        <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span :class="overLimit ? 'font-medium text-destructive' : 'text-muted-foreground'" class="tabular-nums">
            {{ charCount }} / 100 字符{{ overLimit ? '（超出上限，无法保存）' : dirty ? ' · 有未保存修改' : '' }}
          </span>
        </div>
        <div v-if="history.length" class="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/35 p-3">
          <span class="text-xs font-medium text-foreground">历史版本</span>
          <Select v-model="selectedHistory" class="h-8 min-w-[200px] flex-1 text-xs" :disabled="saving">
            <option v-for="(item, idx) in history" :key="idx" :value="String(idx)">
              {{ formatTime(item.at) }} · {{ previewText(item.text) }}
            </option>
          </Select>
          <Button variant="outline" size="sm" :disabled="saving" @click="loadHistoryItem">载入编辑框</Button>
        </div>
      </template>
    </CardContent>
    <CardFooter class="justify-end gap-2">
      <Button variant="outline" size="sm" :disabled="loading || saving" @click="load">
        <Icon name="refresh" />重新读取
      </Button>
      <Button size="sm" :disabled="saving || overLimit || !dirty || !dataReady" @click="save">
        <Icon name="check" />{{ saving ? '保存中…' : '保存独立事实' }}
      </Button>
    </CardFooter>
  </Card>
</template>
