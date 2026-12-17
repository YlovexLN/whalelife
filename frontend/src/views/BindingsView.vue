<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed, onMounted, ref } from 'vue'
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
import Icon from '@/components/ui/Icon.vue'
import Select from '@/components/ui/Select.vue'
import Switch from '@/components/ui/Switch.vue'
import { api, post } from '@/lib/api'
import { MODEL_ROLES, typeLabel } from '@/lib/model-config'
import { navigate } from '@/lib/router'

const props = withDefaults(defineProps<{ status?: any }>(), { status: null })
const emit = defineEmits<{ (event: 'refresh'): void }>()

interface SessionItem {
  id: string
  name: string
  updatedAt?: string
}

interface Slot {
  key: (typeof MODEL_ROLES)[number]
  label: string
  hint: string
}

const slots: Slot[] = [
  { key: 'chat', label: '对话模型', hint: '默认用于日常对话与工具调用（需 openai-compatible 且已启用）。' },
  { key: 'embedding', label: '向量模型', hint: '用于记忆与知识检索的语义向量化。' },
  { key: 'rerank', label: '重排模型', hint: '对候选记忆进行二次相关度排序。' },
  { key: 'image', label: '图像模型', hint: '用于图像生成或视觉理解工具。' },
  { key: 'stt', label: '语音识别', hint: '把用户发来的语音消息转成文字。' },
  { key: 'tts', label: '语音合成', hint: '把回复文本合成语音。' },
]

const config = ref<any>(null)
const bindings = ref<Record<string, string>>({})
const personaModels = ref<Record<string, string>>({})
const activePersona = ref('')
const channelReasoningVisible = ref(false)
const channelReasoningSaving = ref(false)
const channelReasoningNotice = ref('')
const channelReasoningError = ref('')

const sessions = ref<SessionItem[]>([])
const currentSessionId = ref('')
const selectedSessionId = ref('')
const sessionBusy = ref(false)
const sessionError = ref('')
const sessionNotice = ref('')

const loading = ref(true)
const saving = ref(false)
const error = ref('')
const notice = ref('')
const initialHash = ref('')

const providers = computed<any[]>(() => (Array.isArray(config.value?.providers) ? config.value.providers : []))
const models = computed<any[]>(() => (Array.isArray(config.value?.models) ? config.value.models : []))
const personas = computed<any[]>(() => (Array.isArray(config.value?.personas) ? config.value.personas : []))

const providerMap = computed(() => {
  const map = new Map<string, any>()
  for (const p of providers.value) map.set(p.id, p)
  return map
})

/** 对齐 core/model-config.ts validateBinding：只允许用途匹配、模型与提供商均启用、无配置错误，且 chat 须为 openai-compatible。 */
function isEligibleModel(model: any, type: string) {
  if (!model || model.type !== type || model.enabled !== true) return false
  if (model.configuration_error) return false
  const provider = providerMap.value.get(model.provider)
  if (!provider || provider.enabled !== true) return false
  if (type === 'chat' && (provider.protocol ?? 'openai-compatible') !== 'openai-compatible') return false
  return true
}

function modelsFor(type: string, selectedId?: string) {
  const list = models.value.filter((m) => isEligibleModel(m, type))
  if (selectedId && !list.some((m) => m.id === selectedId)) {
    const existing = models.value.find((m) => m.id === selectedId)
    if (existing) return [...list, existing]
  }
  return list
}

const selectedPersonaInfo = computed(() => personas.value.find((p) => p.id === activePersona.value) ?? null)
const clockText = computed(() => {
  const clock = props.status?.clock
  if (!clock?.local) return '刷新后查看'
  return clock.weekday ? `${clock.local} ${clock.weekday}` : String(clock.local)
})
const activePersonaRoutingText = computed(() => {
  const persona = selectedPersonaInfo.value
  if (!persona) return '未选择当前人格。'
  const overrideId = personaModels.value[persona.id] || ''
  const chatId = bindings.value.chat || ''
  const effectiveId = overrideId || chatId
  const target = effectiveId ? models.value.find((m) => m.id === effectiveId) : null
  if (overrideId) {
    return '该人格已指定专属对话模型：' + (target ? target.name || target.id : overrideId) + '。'
  }
  if (chatId) {
    return '该人格将跟随默认对话模型：' + (target ? target.name || target.id : chatId) + '。'
  }
  return '当前未绑定默认对话模型，请先在下方「对话模型」或「人格模型覆盖」中指定。'
})

function snapshotHash() {
  return JSON.stringify({
    activePersona: activePersona.value,
    bindings: bindings.value,
    personaModels: personaModels.value,
  })
}

const dirty = computed(() => snapshotHash() !== initialHash.value)
const sessionDirty = computed(() => Boolean(selectedSessionId.value) && selectedSessionId.value !== currentSessionId.value)

function applyConfig(data: any) {
  config.value = data
  const nextBindings: Record<string, string> = {}
  for (const role of MODEL_ROLES) {
    const val = data?.bindings?.[role]
    nextBindings[role] = typeof val === 'string' ? val : ''
  }
  bindings.value = nextBindings
  const nextPersonaModels: Record<string, string> = {}
  for (const persona of data?.personas ?? []) {
    nextPersonaModels[persona.id] = typeof persona.model === 'string' ? persona.model : ''
  }
  personaModels.value = nextPersonaModels
  activePersona.value = typeof data?.activePersona === 'string' ? data.activePersona : (props.status?.persona ?? '')
  channelReasoningVisible.value = data?.channelReasoningVisible === true
  initialHash.value = snapshotHash()
}

async function loadConfig() {
  loading.value = true
  error.value = ''
  notice.value = ''
  try {
    const data = await api<any>('/api/model-config')
    applyConfig(data)
  } catch (caught: any) {
    error.value = String(caught?.message ?? '无法读取使用配置')
  } finally {
    loading.value = false
  }
}

async function loadSessions() {
  sessionError.value = ''
  try {
    const [cur, list] = await Promise.all([
      api<{ id: string }>('/api/session/current'),
      api<{ items: SessionItem[] }>('/api/session/list'),
    ])
    currentSessionId.value = cur?.id ?? ''
    selectedSessionId.value = currentSessionId.value
    const items = Array.isArray(list?.items) ? [...list.items] : []
    if (currentSessionId.value && !items.some((s) => s.id === currentSessionId.value)) {
      items.unshift({ id: currentSessionId.value, name: currentSessionId.value })
    }
    sessions.value = items
  } catch (caught: any) {
    sessionError.value = String(caught?.message ?? '无法读取当前会话')
  }
}

async function loadAll() {
  await Promise.all([loadConfig(), loadSessions()])
}

async function save() {
  if (!config.value || saving.value) return
  saving.value = true
  error.value = ''
  notice.value = ''
  try {
    // 主干 validateBinding 只认 null 为留空；空字符串会按模型 ID 查找并报 400。
    const normalizedBindings: Record<string, string | null> = {}
    for (const role of MODEL_ROLES) {
      const v = (bindings.value[role] ?? '').trim()
      normalizedBindings[role] = v ? v : null
    }
    const normalizedPersonaModels: Record<string, string | null> = {}
    for (const persona of personas.value) {
      const v = (personaModels.value[persona.id] ?? '').trim()
      normalizedPersonaModels[persona.id] = v ? v : null
    }
    const payload: Record<string, unknown> = {
      revision: config.value.revision,
      providers: config.value.providers,
      models: config.value.models,
      bindings: normalizedBindings,
      personaModels: normalizedPersonaModels,
    }
    if (activePersona.value) payload.activePersona = activePersona.value
    const saved = await post<any>('/api/model-config', payload)
    applyConfig(saved)
    notice.value = '使用配置已保存，下一次请求起生效。'
    emit('refresh')
  } catch (caught: any) {
    error.value = caught?.status === 409 ? '配置已变化，请刷新后重试。' : String(caught?.message ?? '保存失败')
  } finally {
    saving.value = false
  }
}

async function applySessionSwitch() {
  if (!sessionDirty.value || sessionBusy.value) return
  sessionBusy.value = true
  sessionError.value = ''
  sessionNotice.value = ''
  try {
    const res = await post<{ id: string }>('/api/session/current', { id: selectedSessionId.value })
    currentSessionId.value = res?.id ?? selectedSessionId.value
    selectedSessionId.value = currentSessionId.value
    sessionNotice.value = '当前活跃会话已切换。'
    await loadSessions()
    emit('refresh')
  } catch (caught: any) {
    sessionError.value = String(caught?.message ?? '切换会话失败')
  } finally {
    sessionBusy.value = false
  }
}

async function createNewSession() {
  if (sessionBusy.value) return
  sessionBusy.value = true
  sessionError.value = ''
  sessionNotice.value = ''
  try {
    const res = await post<{ id: string }>('/api/session/current', { create: true })
    currentSessionId.value = res?.id ?? ''
    selectedSessionId.value = currentSessionId.value
    sessionNotice.value = '已新建并切换到新会话。'
    await loadSessions()
    emit('refresh')
  } catch (caught: any) {
    sessionError.value = String(caught?.message ?? '新建会话失败')
  } finally {
    sessionBusy.value = false
  }
}

async function toggleChannelReasoning(next: boolean) {
  if (!config.value || channelReasoningSaving.value) return
  const prev = channelReasoningVisible.value
  channelReasoningVisible.value = next
  channelReasoningSaving.value = true
  channelReasoningError.value = ''
  channelReasoningNotice.value = ''
  try {
    const saved = await post<any>('/api/config/channel-reasoning', {
      enabled: next,
      revision: config.value.revision,
    })
    if (saved && typeof saved === 'object' && 'revision' in saved) {
      // 更新 revision 避免紧接着保存模型绑定报 409，同时保留用户尚未提交的绑定草稿。
      config.value = { ...config.value, revision: saved.revision, channelReasoningVisible: saved.channelReasoningVisible }
      channelReasoningVisible.value = saved.channelReasoningVisible === true
    }
    channelReasoningNotice.value = channelReasoningVisible.value
      ? '已开启：支持思考展示的聊天渠道会收到最终回复的思考过程。'
      : '已关闭：聊天渠道只收到最终回复正文。'
  } catch (caught: any) {
    channelReasoningVisible.value = prev
    channelReasoningError.value = caught?.status === 409 ? '配置已变化，请刷新后重试。' : String(caught?.message ?? '保存思考展示开关失败')
  } finally {
    channelReasoningSaving.value = false
  }
}

onMounted(loadAll)
</script>

<template>
  <PageHeader
    eyebrow="工作空间"
    title="使用配置"
    description="设置当前聊天人格、活跃会话、默认用途模型、人格专属模型与聊天渠道思考展示。"
  >
    <template #actions>
      <Button variant="outline" size="sm" :disabled="loading" @click="loadAll">
        <Icon name="refresh" />刷新
      </Button>
      <Button size="sm" :disabled="saving || !dirty" @click="save">
        <Icon name="check" />{{ saving ? '保存中…' : '保存配置' }}
      </Button>
    </template>
  </PageHeader>

  <Alert v-if="error" tone="danger" role="alert" class="mb-4">{{ error }}</Alert>
  <Alert v-if="notice" tone="success" role="status" class="mb-4">{{ notice }}</Alert>

  <div class="@container flex flex-col gap-6">
    <!-- 顶部行：当前聊天人格 + 当前活跃会话 -->
    <section class="grid grid-cols-1 gap-6 @3xl:grid-cols-2" aria-label="当前人格与会话">
      <Card>
        <CardHeader>
          <div class="flex min-w-0 items-center justify-between gap-2">
            <CardTitle>当前聊天人格</CardTitle>
            <Badge v-if="selectedPersonaInfo" variant="secondary">{{ selectedPersonaInfo.name || selectedPersonaInfo.id }}</Badge>
          </div>
          <CardDescription>控制本机控制台对话页默认使用的人格；修改后点击右上角「保存配置」生效。</CardDescription>
        </CardHeader>
        <CardContent class="grid gap-2.5">
          <label for="active-persona-select" class="text-[13px] font-medium">选择人格</label>
          <Select id="active-persona-select" v-model="activePersona" :disabled="loading || saving || !personas.length">
            <option v-for="persona in personas" :key="persona.id" :value="persona.id">
              {{ persona.name || persona.id }}（{{ persona.id }}）
            </option>
          </Select>
          <p class="text-xs leading-relaxed text-muted-foreground">{{ activePersonaRoutingText }}</p>
          <p class="border-t border-border pt-2.5 text-[11px] tabular-nums text-muted-foreground">
            主干当前时间（读取时）：{{ clockText }}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div class="flex min-w-0 items-center justify-between gap-2">
            <CardTitle>当前活跃会话</CardTitle>
            <Badge v-if="currentSessionId" variant="outline" class="max-w-[180px] truncate font-mono">{{ currentSessionId }}</Badge>
          </div>
          <CardDescription>控制台对话页与关联操作默认指向当前会话；可切换既有会话或立即开启新会话。</CardDescription>
        </CardHeader>
        <CardContent class="grid gap-2.5">
          <Alert v-if="sessionError" tone="danger" role="alert">{{ sessionError }}</Alert>
          <Alert v-if="sessionNotice" tone="success" role="status">{{ sessionNotice }}</Alert>
          <label for="current-session-select" class="text-[13px] font-medium">活跃会话</label>
          <Select id="current-session-select" v-model="selectedSessionId" :disabled="sessionBusy || !sessions.length">
            <option v-for="item in sessions" :key="item.id" :value="item.id">
              {{ item.name || item.id }}（{{ item.id }}）
            </option>
          </Select>
        </CardContent>
        <CardFooter class="flex-wrap justify-between gap-2">
          <Button variant="ghost" size="sm" @click="navigate('chat')">
            <Icon name="chat" />前往对话
          </Button>
          <div class="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" :disabled="sessionBusy" @click="createNewSession">
              <Icon name="plus" />新建会话
            </Button>
            <Button size="sm" :disabled="sessionBusy || !sessionDirty" @click="applySessionSwitch">
              <Icon name="check" />切换会话
            </Button>
          </div>
        </CardFooter>
      </Card>
    </section>

    <!-- 主配置行：默认模型用途 + 人格覆盖与渠道思考开关 -->
    <section class="grid grid-cols-1 gap-6 @3xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]" aria-label="模型用途与人格覆盖">
      <Card>
        <CardHeader>
          <CardTitle>默认用途绑定</CardTitle>
          <CardDescription>仅列出已启用、配置完整且用途匹配的模型；留空表示暂不启用该能力。</CardDescription>
        </CardHeader>
        <CardContent>
          <div v-if="loading" class="text-xs text-muted-foreground">正在读取配置…</div>
          <div v-else class="grid gap-4">
            <div v-for="slot in slots" :key="slot.key" class="grid gap-1.5">
              <label :for="'binding-' + slot.key" class="flex min-w-0 items-baseline justify-between gap-3">
                <span class="text-[13px] font-medium">{{ slot.label }}</span>
                <span class="font-mono text-[11px] text-muted-foreground">{{ slot.key }}</span>
              </label>
              <Select :id="'binding-' + slot.key" v-model="bindings[slot.key]" :disabled="saving">
                <option value="">未绑定</option>
                <option
                  v-for="model in modelsFor(slot.key, bindings[slot.key])"
                  :key="model.id"
                  :value="model.id"
                >
                  {{ model.name || model.id }} · {{ model.model }}{{ isEligibleModel(model, slot.key) ? '' : '（当前不可用）' }}
                </option>
              </Select>
              <p class="text-[11px] leading-normal text-muted-foreground">{{ slot.hint }}</p>
            </div>
          </div>
        </CardContent>
      </Card>

      <div class="flex flex-col gap-6">
        <Card>
          <CardHeader>
            <CardTitle>人格模型覆盖</CardTitle>
            <CardDescription>仅可选已启用的对话模型；留空则沿用上方「对话模型」绑定。</CardDescription>
          </CardHeader>
          <CardContent>
            <p v-if="!personas.length" class="text-xs text-muted-foreground">还没有人格配置。</p>
            <div v-else class="grid gap-3">
              <div v-for="persona in personas" :key="persona.id" class="grid gap-1.5">
                <label :for="'persona-model-' + persona.id" class="flex min-w-0 items-baseline justify-between gap-3">
                  <span class="min-w-0 truncate text-[13px] font-medium">{{ persona.name || persona.id }}</span>
                  <span class="shrink-0 font-mono text-[11px] text-muted-foreground break-all">{{ persona.id }}</span>
                </label>
                <Select :id="'persona-model-' + persona.id" v-model="personaModels[persona.id]" :disabled="saving">
                  <option value="">沿用对话模型</option>
                  <option
                    v-for="model in modelsFor('chat', personaModels[persona.id])"
                    :key="model.id"
                    :value="model.id"
                  >
                    {{ model.name || model.id }}{{ isEligibleModel(model, 'chat') ? '' : '（当前不可用）' }}
                  </option>
                </Select>
              </div>
            </div>
          </CardContent>
          <CardFooter class="justify-end">
            <Button variant="ghost" size="sm" :disabled="saving" @click="loadConfig">放弃改动</Button>
            <Button size="sm" :disabled="saving || !dirty" @click="save">
              <Icon name="check" />{{ saving ? '保存中…' : '保存配置' }}
            </Button>
          </CardFooter>
        </Card>

        <Card>
          <CardHeader>
            <div class="flex min-w-0 items-center justify-between gap-3">
              <div class="min-w-0">
                <CardTitle>向聊天渠道显示思考过程</CardTitle>
                <CardDescription>开启后，支持展示思考内容的外部聊天渠道会附带最终回复的思考过程；仅影响后续回复。</CardDescription>
              </div>
              <Switch
                :model-value="channelReasoningVisible"
                :disabled="loading || channelReasoningSaving"
                aria-label="向聊天渠道显示思考过程"
                @update:model-value="toggleChannelReasoning"
              />
            </div>
          </CardHeader>
          <CardContent v-if="channelReasoningError || channelReasoningNotice" class="pt-0">
            <Alert v-if="channelReasoningError" tone="danger" role="alert">{{ channelReasoningError }}</Alert>
            <Alert v-if="channelReasoningNotice" tone="success" role="status">{{ channelReasoningNotice }}</Alert>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div class="flex min-w-0 items-center justify-between gap-2">
              <CardTitle>已配置模型</CardTitle>
              <Button variant="ghost" size="sm" @click="navigate('models')">管理服务</Button>
            </div>
            <CardDescription>模型连接与参数在「模型服务」中维护，这里只做绑定。</CardDescription>
          </CardHeader>
          <CardContent>
            <p v-if="!models.length" class="text-xs text-muted-foreground">尚未配置模型。</p>
            <ul v-else class="divide-y divide-border">
              <li v-for="model in models" :key="model.id" class="flex min-w-0 items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                <span class="min-w-0 truncate text-[13px]">{{ model.name || model.id }}</span>
                <div class="flex shrink-0 items-center gap-2">
                  <Badge v-if="!model.enabled" variant="outline">已停用</Badge>
                  <span class="font-mono text-[11px] text-muted-foreground">{{ typeLabel(model.type) }}</span>
                </div>
              </li>
            </ul>
          </CardContent>
        </Card>
      </div>
    </section>
  </div>
</template>
