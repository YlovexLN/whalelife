<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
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
import Input from '@/components/ui/Input.vue'
import Select from '@/components/ui/Select.vue'
import Textarea from '@/components/ui/Textarea.vue'
import { api, post } from '@/lib/api'
import { navigate } from '@/lib/router'

const emit = defineEmits<{ (event: 'refresh'): void }>()

const config = ref<any>(null)
const selectedId = ref('')
const editName = ref('')
const editModel = ref('')
const prompt = ref('')
const promptRevision = ref('')
const configRevision = ref('')
const originalName = ref('')
const originalModel = ref('')
const originalPrompt = ref('')
// 当前表单属于哪个人格：只有它与选中的 id 一致且读取成功时才允许保存。
const loadedPersonaId = ref('')

const loading = ref(true)
const loadingPrompt = ref(false)
const saving = ref(false)
const testingSession = ref(false)
const error = ref('')
const notice = ref('')

const creating = ref(false)
const newName = ref('')
const newModel = ref('')
const newPrompt = ref('')

const personas = computed<any[]>(() => (Array.isArray(config.value?.personas) ? config.value.personas : []))
const providers = computed<any[]>(() => (Array.isArray(config.value?.providers) ? config.value.providers : []))
const models = computed<any[]>(() => (Array.isArray(config.value?.models) ? config.value.models : []))
const activePersona = computed(() => config.value?.activePersona ?? '')
const selected = computed(() => personas.value.find((persona) => persona.id === selectedId.value) ?? null)

const providerMap = computed(() => {
  const map = new Map<string, any>()
  for (const p of providers.value) map.set(p.id, p)
  return map
})

function isEligibleChatModel(model: any) {
  if (!model || model.type !== 'chat' || model.enabled !== true) return false
  if (model.configuration_error) return false
  const provider = providerMap.value.get(model.provider)
  if (!provider || provider.enabled !== true) return false
  return (provider.protocol ?? 'openai-compatible') === 'openai-compatible'
}

const eligibleChatModels = computed(() => models.value.filter(isEligibleChatModel))

function selectableChatModels(currentId: string) {
  const list = eligibleChatModels.value
  if (currentId && !list.some((m) => m.id === currentId)) {
    const existing = models.value.find((m) => m.id === currentId)
    if (existing) return [...list, existing]
  }
  return list
}

const dirty = computed(
  () =>
    editName.value.trim() !== originalName.value.trim() ||
    editModel.value !== originalModel.value ||
    prompt.value !== originalPrompt.value,
)

// 目标人格的正文还没读到（切换中/读取失败）时不允许保存，避免把当前表单写到别的人格。
const promptReady = computed(
  () => !!selected.value && loadedPersonaId.value === selectedId.value && !loadingPrompt.value,
)

function clearPromptForm() {
  editName.value = ''
  editModel.value = ''
  prompt.value = ''
  originalName.value = ''
  originalModel.value = ''
  originalPrompt.value = ''
  promptRevision.value = ''
  loadedPersonaId.value = ''
}

async function loadConfig() {
  loading.value = true
  error.value = ''
  try {
    const data = await api<any>('/api/model-config')
    config.value = data
    configRevision.value = String(data?.revision ?? '')
    const list = Array.isArray(data?.personas) ? data.personas : []
    if (!selectedId.value || !list.some((item: any) => item.id === selectedId.value)) {
      selectedId.value = data?.activePersona || list[0]?.id || ''
    }
  } catch (caught: any) {
    error.value = String(caught?.message ?? '无法读取人格列表')
  } finally {
    loading.value = false
  }
}

async function loadPrompt(id: string) {
  if (!id) {
    clearPromptForm()
    return
  }
  const target = id
  // 切换人格立即清空旧表单；读取完成前保存不可用。
  clearPromptForm()
  loadingPrompt.value = true
  error.value = ''
  try {
    const meta = personas.value.find((item) => item.id === target)
    const data = await api<any>('/api/persona?id=' + encodeURIComponent(target))
    if (selectedId.value !== target) return
    if (typeof data?.id === 'string' && data.id !== target) return
    const nextName = String(meta?.name ?? data?.name ?? target)
    const nextModel = typeof meta?.model === 'string' ? meta.model : ''
    const nextPrompt = String(data?.prompt ?? '')
    editName.value = nextName
    editModel.value = nextModel
    prompt.value = nextPrompt
    originalName.value = nextName
    originalModel.value = nextModel
    originalPrompt.value = nextPrompt
    promptRevision.value = String(data?.revision ?? '')
    configRevision.value = String(config.value?.revision ?? '')
    loadedPersonaId.value = target
  } catch (caught: any) {
    if (selectedId.value !== target) return
    // 读取失败时保持空表单，不能拿上一个人格的正文去保存。
    clearPromptForm()
    error.value = String(caught?.message ?? '无法读取人格正文')
  } finally {
    if (selectedId.value === target) loadingPrompt.value = false
  }
}

watch(selectedId, (id) => {
  notice.value = ''
  loadPrompt(id)
})

async function reloadSelected() {
  await loadConfig()
  await loadPrompt(selectedId.value)
}

async function saveSelected(activate: boolean) {
  if (!selected.value || !config.value || saving.value || !promptReady.value) return
  const targetId = selectedId.value
  const trimmedName = editName.value.trim()
  if (!trimmedName) {
    error.value = '请填写人格名称。'
    return
  }
  saving.value = true
  error.value = ''
  notice.value = ''
  try {
    const result = await post<any>('/api/persona/config', {
      id: targetId,
      name: trimmedName,
      model: editModel.value || null,
      prompt: prompt.value,
      revision: promptRevision.value,
      configRevision: configRevision.value || config.value.revision,
      activate,
    })
    if (selectedId.value !== targetId) return
    if (result?.config) {
      config.value = result.config
      configRevision.value = String(result.config.revision ?? '')
    }
    const savedPersona = result?.persona
    if (savedPersona) {
      editName.value = String(savedPersona.name ?? trimmedName)
      editModel.value = typeof savedPersona.model === 'string' ? savedPersona.model : ''
      prompt.value = String(savedPersona.prompt ?? prompt.value)
      originalName.value = editName.value
      originalModel.value = editModel.value
      originalPrompt.value = prompt.value
      promptRevision.value = String(savedPersona.revision ?? promptRevision.value)
    } else {
      await reloadSelected()
    }
    notice.value = activate
      ? '已保存并启用「' + editName.value + '」，继续使用当前会话。'
      : '人格配置已保存。'
    emit('refresh')
  } catch (caught: any) {
    error.value = caught?.status === 409 ? '人格或配置已变化，请重新读取后再保存。' : String(caught?.message ?? '保存失败')
  } finally {
    saving.value = false
  }
}

async function startTestSession() {
  if (dirty.value) {
    error.value = '请先保存修改，再开启新会话测试。'
    return
  }
  if (testingSession.value) return
  testingSession.value = true
  error.value = ''
  try {
    await post('/api/session/current', { create: true })
    emit('refresh')
    navigate('chat')
  } catch (caught: any) {
    error.value = String(caught?.message ?? '开启新会话失败')
  } finally {
    testingSession.value = false
  }
}

async function createPersona() {
  if (!config.value || !newName.value.trim() || saving.value) return
  saving.value = true
  error.value = ''
  notice.value = ''
  try {
    const result = await post<any>('/api/persona/config', {
      name: newName.value.trim(),
      model: newModel.value || null,
      prompt: newPrompt.value,
      configRevision: config.value.revision,
      activate: false,
    })
    creating.value = false
    newName.value = ''
    newModel.value = ''
    newPrompt.value = ''
    if (result?.config) {
      config.value = result.config
      configRevision.value = String(result.config.revision ?? '')
    } else {
      await loadConfig()
    }
    if (result?.persona?.id) selectedId.value = result.persona.id
    notice.value = '新人格已创建。'
    emit('refresh')
  } catch (caught: any) {
    error.value = caught?.status === 409 ? '配置已变化，请刷新后重试。' : String(caught?.message ?? '创建失败')
  } finally {
    saving.value = false
  }
}

onMounted(async () => {
  await loadConfig()
  await loadPrompt(selectedId.value)
})
</script>

<template>
  <PageHeader
    eyebrow="工作空间"
    title="人格配置"
    description="编辑人格名称、专属对话模型与系统提示词；保存后会立即用于下一次对话。"
  >
    <template #actions>
      <Badge variant="secondary" class="tabular-nums">{{ personas.length }} 个人格</Badge>
      <Button variant="outline" size="sm" @click="creating = !creating">
        <Icon :name="creating ? 'chevron-down' : 'plus'" />{{ creating ? '取消新建' : '新建人格' }}
      </Button>
    </template>
  </PageHeader>

  <Alert v-if="error" tone="danger" role="alert" class="mb-4">{{ error }}</Alert>
  <Alert v-if="notice" tone="success" role="status" class="mb-4">{{ notice }}</Alert>

  <Card v-if="creating" class="mb-6">
    <CardHeader>
      <CardTitle>新建人格</CardTitle>
      <CardDescription>填写名称、可选专属对话模型与人格提示词正文。</CardDescription>
    </CardHeader>
    <CardContent class="grid gap-4">
      <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div class="grid gap-1.5">
          <label for="new-persona-name" class="text-[13px] font-medium">名称</label>
          <Input id="new-persona-name" v-model="newName" maxlength="100" placeholder="例如：写作助手" />
        </div>
        <div class="grid gap-1.5">
          <label for="new-persona-model" class="text-[13px] font-medium">专属对话模型（可选）</label>
          <Select id="new-persona-model" v-model="newModel">
            <option value="">跟随默认对话模型</option>
            <option v-for="model in eligibleChatModels" :key="model.id" :value="model.id">{{ model.name || model.id }}</option>
          </Select>
        </div>
      </div>
      <div class="grid gap-1.5">
        <label for="new-persona-prompt" class="text-[13px] font-medium">人格正文</label>
        <Textarea id="new-persona-prompt" v-model="newPrompt" :rows="5" placeholder="描述语气、边界、偏好与回答方式…" />
      </div>
    </CardContent>
    <CardFooter class="justify-end">
      <Button variant="ghost" size="sm" @click="creating = false">取消</Button>
      <Button size="sm" :disabled="saving || !newName.trim()" @click="createPersona">
        <Icon name="check" />{{ saving ? '创建中…' : '创建' }}
      </Button>
    </CardFooter>
  </Card>

  <div class="@container">
    <section class="grid grid-cols-1 gap-6 @3xl:grid-cols-[260px_minmax(0,1fr)]" aria-label="人格列表与编辑">
      <Card class="self-start">
        <CardHeader>
          <CardTitle>全部人格</CardTitle>
          <CardDescription>点击切换编辑对象。</CardDescription>
        </CardHeader>
        <CardContent>
          <p v-if="loading" class="text-xs text-muted-foreground">正在读取…</p>
          <p v-else-if="!personas.length" class="text-xs text-muted-foreground">尚未配置人格。</p>
          <ul v-else class="grid gap-1">
            <li v-for="persona in personas" :key="persona.id">
              <button
                type="button"
                :class="[
                  'flex w-full min-w-0 items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-[13px] transition-colors',
                  persona.id === selectedId
                    ? 'bg-primary-soft font-semibold text-accent-foreground'
                    : 'text-foreground hover:bg-accent',
                ]"
                @click="selectedId = persona.id"
              >
                <span class="min-w-0 truncate">{{ persona.name || persona.id }}</span>
                <Badge v-if="persona.id === activePersona" variant="success">当前</Badge>
              </button>
            </li>
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <CardTitle>{{ selected ? (selected.name || selected.id) : '选择人格' }}</CardTitle>
            <div class="flex items-center gap-2">
              <Badge v-if="selected && selected.id === activePersona" variant="success">当前聊天人格</Badge>
              <Button v-if="selected" variant="ghost" size="sm" :disabled="saving || loadingPrompt" @click="reloadSelected">
                <Icon name="refresh" />重新读取
              </Button>
            </div>
          </div>
          <CardDescription v-if="selected" class="font-mono text-xs break-all">{{ selected.id }}</CardDescription>
        </CardHeader>
        <CardContent class="grid gap-4">
          <p v-if="loadingPrompt" class="text-xs text-muted-foreground">正在读取人格正文…</p>
          <p v-else-if="selected && !promptReady" class="text-xs text-muted-foreground">尚未读取到所选人格的正文，保存暂不可用；请点击「重新读取」。</p>
          <template v-else-if="selected">
            <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div class="grid gap-1.5">
                <label for="edit-persona-name" class="text-[13px] font-medium">人格名称</label>
                <Input id="edit-persona-name" v-model="editName" maxlength="100" :disabled="saving" placeholder="例如：写作助手" />
              </div>
              <div class="grid gap-1.5">
                <label for="edit-persona-model" class="text-[13px] font-medium">专属对话模型</label>
                <Select id="edit-persona-model" v-model="editModel" :disabled="saving">
                  <option value="">跟随默认对话模型</option>
                  <option v-for="model in selectableChatModels(editModel)" :key="model.id" :value="model.id">
                    {{ model.name || model.id }}{{ isEligibleChatModel(model) ? '' : '（当前不可用）' }}
                  </option>
                </Select>
              </div>
            </div>
            <div class="grid gap-1.5">
              <label for="edit-persona-prompt" class="text-[13px] font-medium">人格内容（系统提示词）</label>
              <Textarea
                id="edit-persona-prompt"
                v-model="prompt"
                :rows="14"
                :disabled="saving"
                placeholder="填写人格系统提示词…"
                class="font-mono text-xs leading-relaxed"
              />
            </div>
          </template>
          <p v-else class="text-xs text-muted-foreground">从左侧选择一个人格开始编辑。</p>
        </CardContent>
        <CardFooter v-if="selected" class="flex-wrap justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-[11px] text-muted-foreground">
              {{ dirty ? '有未保存的修改' : selected.id === activePersona ? '已保存 · 当前聊天正在使用' : '已保存 · 尚未指定为聊天人格' }}
            </span>
            <Button
              v-if="selected.id === activePersona"
              variant="outline"
              size="sm"
              :disabled="saving || testingSession || dirty"
              @click="startTestSession"
            >
              <Icon name="chat" />{{ testingSession ? '开启中…' : '新会话测试' }}
            </Button>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" :disabled="saving || !dirty || !promptReady" @click="saveSelected(false)">
              <Icon name="check" />{{ saving ? '保存中…' : '保存' }}
            </Button>
            <Button
              size="sm"
              :disabled="saving || !promptReady || (!dirty && selected.id === activePersona)"
              @click="saveSelected(true)"
            >
              <Icon name="spark" />{{ selected.id === activePersona ? '保存并保持启用' : '保存并启用' }}
            </Button>
          </div>
        </CardFooter>
      </Card>
    </section>
  </div>
</template>
