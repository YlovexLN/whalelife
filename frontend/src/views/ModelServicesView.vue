<script setup vapor lang="ts">
/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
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
import Checkbox from '@/components/ui/Checkbox.vue'
import ConfirmBar from '@/components/ui/ConfirmBar.vue'
import Field from '@/components/ui/Field.vue'
import Icon from '@/components/ui/Icon.vue'
import Input from '@/components/ui/Input.vue'
import Select from '@/components/ui/Select.vue'
import Switch from '@/components/ui/Switch.vue'
import Textarea from '@/components/ui/Textarea.vue'
import { api, post } from '@/lib/api'
import {
  MODEL_TYPES,
  PROTOCOLS,
  DEEPSEEK_REASONING_EFFORT_LEVELS,
  REASONING_EFFORT_LEVELS,
  clearReferences,
  emptyModel,
  emptyProvider,
  normalizeReasoningCompatibility,
  personaDraft,
  reasoningCompatibilitySummary,
  savePayload,
  typeLabels,
} from '@/lib/model-config'
import type {
  ConfigSnapshot,
  ModelDraft,
  PluginModelPreset,
  ProviderDraft,
  ReasoningCompatibility,
} from '@/lib/model-config'
import { PROVIDER_TEMPLATES, templateById, type ProviderTemplate } from '@/lib/provider-templates'

const emit = defineEmits<{ (event: 'refresh'): void }>()

type ProviderRow = ProviderDraft & {
  uiKey: string
  saved: boolean
  has_key: boolean
  api_key: string
  clear_key: boolean
}
type ModelRow = ModelDraft & { uiKey: string; saved: boolean }

type ModelListItem = { id: string; context_window: number | null }
type TestResult = { ok: boolean; message: string; latency_ms?: number; dimensions?: number }
type CompatResult = {
  verified: boolean
  message: string
  requests?: number
  input_tokens?: number
  output_tokens?: number
  response_field?: string
  request_field?: string
  stage?: string
  compatibility?: ReasoningCompatibility | null
  applied?: boolean
}

const config = ref<ConfigSnapshot | null>(null)
const providers = ref<ProviderRow[]>([])
const models = ref<ModelRow[]>([])
const presets = ref<PluginModelPreset[]>([])
const selectedPresetKey = ref('')
const selectedTemplateId = ref('')
const providerPresetSelectKey = ref('')
const appliedPresetNotice = ref('')
const bindings = ref<Record<string, string | null>>({})
const personaModels = ref<Record<string, string | null>>({})
const baseline = ref('')
const loading = ref(true)
const saving = ref(false)
const error = ref('')
const notice = ref('')
const modelFilter = ref('')

let loadSeq = 0
let keySeq = 0
function nextKey() {
  keySeq += 1
  return 'row-' + keySeq
}

// 连接编辑态（对象引用随 id 变化仍稳定，用 uiKey 标识行）
const editingProviderKey = ref('')
const editingProviderSnapshot = ref<ProviderRow | null>(null)
const editingProviderRemoveOnCancel = ref(false)
const providerErrors = ref<Record<string, string>>({})
const deleteProviderKey = ref('')

// 模型编辑态与当前表单草稿字段
const editingModelKey = ref('')
const editingModelSnapshot = ref<ModelRow | null>(null)
const editingModelRemoveOnCancel = ref(false)
const modelFormErrors = ref<Record<string, string>>({})
const deleteModelKey = ref('')
const modelParamsText = ref('')
const modelParamsError = ref('')
const modelDimensionsText = ref('')
const modelDimensionsError = ref('')
const modelContextText = ref('')
const modelContextError = ref('')
const modelList = ref<{ uiKey: string; details: ModelListItem[] } | null>(null)
const modelListLoading = ref('')
const modelListError = ref('')
const testingId = ref('')
const testResults = ref<Record<string, TestResult>>({})
const compatRunning = ref('')
const compatResults = ref<Record<string, CompatResult>>({})

function cloneJson<T>(value: T): T {
  try {
    return JSON.parse(JSON.stringify(value)) as T
  } catch {
    return value
  }
}

function copyProvider(source: ProviderDraft, uiKey: string, saved = true): ProviderRow {
  return {
    uiKey,
    saved,
    id: source.id ?? '',
    name: source.name ?? '',
    protocol: source.protocol ?? 'openai-compatible',
    base_url: source.base_url ?? '',
    enabled: source.enabled !== false,
    timeout_seconds: typeof source.timeout_seconds === 'number' ? source.timeout_seconds : 120,
    proxy_url: source.proxy_url ?? '',
    has_key: source.has_key === true,
    api_key: '',
    clear_key: false,
  }
}

function cloneProviderRow(row: ProviderRow): ProviderRow {
  return { ...row }
}

function copyModel(source: ModelDraft, uiKey: string, saved = true): ModelRow {
  const parameters =
    source.parameters && typeof source.parameters === 'object' && !Array.isArray(source.parameters)
      ? cloneJson(source.parameters)
      : {}
  return {
    uiKey,
    saved,
    id: source.id ?? '',
    name: source.name ?? '',
    provider: source.provider ?? '',
    model: source.model ?? '',
    type: source.type ?? 'chat',
    enabled: source.enabled !== false,
    parameters,
    dimensions: source.dimensions ?? null,
    context_window: source.context_window ?? null,
    ...(source.reasoning_language != null ? { reasoning_language: source.reasoning_language } : {}),
    ...(source.reasoning_compatibility != null
      ? { reasoning_compatibility: normalizeReasoningCompatibility(source.reasoning_compatibility) }
      : {}),
    ...(source.configuration_error != null ? { configuration_error: source.configuration_error } : {}),
  }
}

function cloneModelRow(row: ModelRow): ModelRow {
  return {
    ...row,
    parameters: cloneJson(row.parameters ?? {}),
    ...(row.reasoning_compatibility !== undefined
      ? { reasoning_compatibility: cloneJson(row.reasoning_compatibility) }
      : {}),
  }
}

function canonicalProvider(provider: ProviderDraft) {
  return {
    id: provider.id,
    name: provider.name,
    protocol: provider.protocol,
    base_url: provider.base_url,
    enabled: provider.enabled,
    timeout_seconds: provider.timeout_seconds,
    proxy_url: provider.proxy_url,
    has_key: provider.has_key === true,
    api_key: provider.api_key ?? '',
    clear_key: provider.clear_key === true,
  }
}

function canonicalModel(model: ModelDraft) {
  return {
    id: model.id,
    name: model.name,
    provider: model.provider,
    model: model.model,
    type: model.type,
    enabled: model.enabled,
    parameters: model.parameters ?? {},
    dimensions: model.dimensions ?? null,
    context_window: model.context_window ?? null,
    reasoning_language:
      typeof model.reasoning_language === 'string' && model.reasoning_language.trim()
        ? model.reasoning_language.trim()
        : null,
    reasoning_compatibility: normalizeReasoningCompatibility(model.reasoning_compatibility),
  }
}

function canonicalState() {
  return JSON.stringify({
    providers: providers.value.map(canonicalProvider),
    models: models.value.map(canonicalModel),
    bindings: bindings.value,
    personaModels: personaModels.value,
  })
}

const dirty = computed(() => !!config.value && canonicalState() !== baseline.value)
const filteredModels = computed(() => {
  const filter = modelFilter.value
  if (!filter) return models.value
  const editing = editingModelKey.value
  return models.value.filter((model) => model.provider === filter || model.uiKey === editing)
})
const revisionShort = computed(() => {
  const revision = config.value?.revision ?? ''
  return revision ? revision.slice(0, 12) : '—'
})

function clearProviderEditorState() {
  editingProviderKey.value = ''
  editingProviderSnapshot.value = null
  editingProviderRemoveOnCancel.value = false
  providerPresetSelectKey.value = ''
}

function clearModelEditorState() {
  editingModelKey.value = ''
  editingModelSnapshot.value = null
  editingModelRemoveOnCancel.value = false
  modelParamsText.value = ''
  modelParamsError.value = ''
  modelDimensionsText.value = ''
  modelDimensionsError.value = ''
  modelContextText.value = ''
  modelContextError.value = ''
  modelList.value = null
  modelListLoading.value = ''
  modelListError.value = ''
}

function applySnapshot(data: ConfigSnapshot) {
  config.value = data
  providers.value = (Array.isArray(data?.providers) ? data.providers : []).map((provider) =>
    copyProvider(provider, nextKey(), true),
  )
  models.value = (Array.isArray(data?.models) ? data.models : []).map((model) =>
    copyModel(model, nextKey(), true),
  )
  bindings.value = { ...(data?.bindings ?? {}) }
  personaModels.value = personaDraft(data)
  baseline.value = canonicalState()
  modelFilter.value = ''
  providerErrors.value = {}
  modelFormErrors.value = {}
  deleteProviderKey.value = ''
  deleteModelKey.value = ''
  testResults.value = {}
  compatResults.value = {}
  clearProviderEditorState()
  clearModelEditorState()
}

async function load() {
  const seq = ++loadSeq
  loading.value = true
  error.value = ''
  notice.value = ''
  try {
    const [data, presetResponse] = await Promise.all([
      api<ConfigSnapshot>('/api/model-config'),
      api<{ presets?: PluginModelPreset[] }>('/api/model-config/presets').catch(() => ({ presets: [] })),
    ])
    if (seq !== loadSeq) return
    applySnapshot(data)
    presets.value = Array.isArray(presetResponse?.presets)
      ? presetResponse.presets.filter(
          (item): item is PluginModelPreset =>
            !!item &&
            typeof item.id === 'string' &&
            typeof item.label === 'string' &&
            typeof item.protocol === 'string' &&
            typeof item.baseUrl === 'string',
        )
      : []
    selectedPresetKey.value = ''
    appliedPresetNotice.value = ''
  } catch (caught: any) {
    if (seq !== loadSeq) return
    error.value = String(caught?.message ?? '无法读取模型配置')
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

async function discard() {
  if (saving.value) return
  await load()
  if (!error.value) notice.value = '已放弃未保存改动。'
}

function providerForModel(model: ModelDraft) {
  return providers.value.find((provider) => provider.id === model.provider)
}

function providerLabel(id: string) {
  const provider = providers.value.find((item) => item.id === id)
  return provider ? provider.name || provider.id : id || '未选择连接'
}

function protocolOptions(current: string) {
  const list: string[] = [...PROTOCOLS]
  if (current && !list.includes(current)) list.push(current)
  return list
}

function modelTypeOptions(current: string) {
  const list: string[] = [...MODEL_TYPES]
  if (current && !list.includes(current)) list.push(current)
  return list
}

function isModelType(value: string) {
  return (MODEL_TYPES as readonly string[]).includes(value)
}

function parameterCount(model: ModelDraft) {
  const parameters = model.parameters
  return parameters && typeof parameters === 'object' && !Array.isArray(parameters)
    ? Object.keys(parameters).length
    : 0
}

function normalizedBaseUrl(value: string) {
  try {
    const url = new URL(value.trim())
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return null
    return url.href.replace(/\/+$/, '')
  } catch {
    return null
  }
}

function validId(value: string) {
  return /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$/.test(value)
}

function providerFormProblem(provider: ProviderRow) {
  if (!validId(provider.id))
    return '连接 ID 需为 1–80 个字母、数字、点、短横线或下划线，且以字母或数字开头'
  if (providers.value.some((other) => other.uiKey !== provider.uiKey && other.id === provider.id))
    return '连接 ID 不能重复'
  if (!provider.name.trim()) return '请填写连接名称'
  if (!/^[a-z][a-z0-9._-]{0,63}$/.test(provider.protocol))
    return '协议标识需为 1–64 个小写字母、数字、点、短横线或下划线，并以字母开头'
  if (!provider.base_url.trim()) return '请填写 API 地址'
  let parsed: URL
  try {
    parsed = new URL(provider.base_url.trim())
  } catch {
    return 'API 地址必须是完整的 HTTP 或 HTTPS 地址'
  }
  if (
    !['http:', 'https:'].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  )
    return 'API 地址仅支持 HTTP/HTTPS，不可包含用户名、密码、查询参数或片段'
  if (
    !Number.isInteger(provider.timeout_seconds) ||
    provider.timeout_seconds < 1 ||
    provider.timeout_seconds > 600
  )
    return '请求超时必须为 1–600 秒的整数'
  if ((provider.api_key ?? '').trim() && provider.clear_key)
    return '不能同时输入新密钥并清除密钥'
  const original = config.value?.providers.find((item) => item.id === provider.id)
  if (original?.has_key && !(provider.api_key ?? '').trim() && !provider.clear_key) {
    const current = normalizedBaseUrl(provider.base_url)
    if (current !== original.base_url || provider.protocol !== original.protocol)
      return '修改 API 地址或协议后请重新输入密钥，或明确清除旧密钥'
  }
  return ''
}

function modelFormProblem(model: ModelRow) {
  if (editingModelKey.value === model.uiKey) {
    const local = modelParamsError.value || modelDimensionsError.value || modelContextError.value
    if (local) return local
  }
  if (!validId(model.id))
    return '模型 ID 需为 1–80 个字母、数字、点、短横线或下划线，且以字母或数字开头'
  if (models.value.some((other) => other.uiKey !== model.uiKey && other.id === model.id))
    return '模型 ID 不能重复'
  if (!model.name.trim()) return '请填写模型显示名称'
  if (!model.provider || !providers.value.some((provider) => provider.id === model.provider))
    return '请选择所属连接'
  if (!model.model.trim()) return '请填写模型标识'
  if (!isModelType(model.type)) return '模型用途无效'
  if (model.type !== 'embedding' && model.dimensions != null)
    return '预期向量维度仅适用于向量模型'
  if (model.type !== 'chat' && model.context_window != null)
    return '上下文窗口仅适用于对话模型'
  if (
    model.dimensions != null &&
    (!Number.isInteger(model.dimensions) || model.dimensions < 1 || model.dimensions > 65536)
  )
    return '预期向量维度必须为空或 1–65536 的整数'
  if (
    model.context_window != null &&
    (!Number.isInteger(model.context_window) ||
      model.context_window < 1 ||
      model.context_window > 10000000)
  )
    return '上下文窗口必须为空或 1–10000000 的整数'
  if (!model.parameters || typeof model.parameters !== 'object' || Array.isArray(model.parameters))
    return '模型参数必须是 JSON 对象'
  const provider = providerForModel(model)
  const language =
    typeof model.reasoning_language === 'string' ? model.reasoning_language.trim() : ''
  if (language) {
    if (language !== 'zh') return '思考语言当前仅支持留空（跟随模型）或 zh（优先中文）'
    if (model.type !== 'chat' || provider?.protocol !== 'openai-compatible')
      return '思考语言仅适用于 OpenAI 兼容协议的对话模型'
  }
  if (
    normalizeReasoningCompatibility(model.reasoning_compatibility) &&
    (model.type !== 'chat' || provider?.protocol !== 'openai-compatible')
  )
    return '思考字段兼容设置仅适用于 OpenAI 兼容协议的对话模型'
  return ''
}

function providerIsSavedUnchanged(provider: ProviderRow) {
  if (!provider.saved) return false
  const original = config.value?.providers.find((item) => item.id === provider.id)
  if (!original) return false
  if ((provider.api_key ?? '') !== '' || provider.clear_key) return false
  return (
    original.name === provider.name &&
    original.protocol === provider.protocol &&
    normalizedBaseUrl(provider.base_url) === original.base_url &&
    original.enabled === provider.enabled &&
    original.timeout_seconds === provider.timeout_seconds &&
    original.proxy_url === provider.proxy_url
  )
}

function isModelSavedUnchanged(model: ModelRow) {
  if (!model.saved) return false
  const original = config.value?.models.find((item) => item.id === model.id)
  if (!original) return false
  if (JSON.stringify(canonicalModel(model)) !== JSON.stringify(canonicalModel(original))) return false
  const provider = providerForModel(model)
  return !!provider && providerIsSavedUnchanged(provider)
}

function providerDraftPayload(provider: ProviderRow) {
  const name = provider.name.trim()
  return {
    id: provider.id,
    ...(name ? { name: provider.name } : {}),
    protocol: provider.protocol,
    base_url: provider.base_url,
    enabled: provider.enabled,
    timeout_seconds: provider.timeout_seconds,
    proxy_url: provider.proxy_url,
    ...(provider.api_key ? { api_key: provider.api_key } : {}),
    ...(provider.clear_key ? { clear_key: true } : {}),
  }
}

function modelDraftPayload(model: ModelRow) {
  const name = model.name.trim()
  return {
    id: model.id,
    ...(name ? { name: model.name } : {}),
    provider: model.provider,
    model: model.model,
    type: model.type,
    enabled: model.enabled,
    parameters: model.parameters ?? {},
    dimensions: model.dimensions ?? null,
    context_window: model.context_window ?? null,
    reasoning_language:
      typeof model.reasoning_language === 'string' && model.reasoning_language.trim()
        ? model.reasoning_language.trim()
        : null,
    reasoning_compatibility: normalizeReasoningCompatibility(model.reasoning_compatibility),
  }
}

// ---------- 连接操作 ----------
function addProvider() {
  if (saving.value) return
  const base = emptyProvider(providers.value)
  const key = nextKey()
  providers.value.push({
    uiKey: key,
    saved: false,
    id: base.id,
    name: base.name,
    protocol: base.protocol,
    base_url: base.base_url,
    enabled: base.enabled,
    timeout_seconds: base.timeout_seconds,
    proxy_url: base.proxy_url,
    has_key: false,
    api_key: '',
    clear_key: false,
  })
  const created = providers.value.find((provider) => provider.uiKey === key)
  if (!created) return
  editingProviderKey.value = created.uiKey
  editingProviderSnapshot.value = cloneProviderRow(created)
  editingProviderRemoveOnCancel.value = true
  deleteProviderKey.value = ''
  delete providerErrors.value[created.uiKey]
}

function startProviderEdit(provider: ProviderRow) {
  if (saving.value) return
  editingProviderKey.value = provider.uiKey
  editingProviderSnapshot.value = cloneProviderRow(provider)
  editingProviderRemoveOnCancel.value = false
  provider.api_key = provider.api_key ?? ''
  provider.clear_key = provider.clear_key === true
  delete providerErrors.value[provider.uiKey]
  deleteProviderKey.value = ''
}

function finishProviderEdit(provider: ProviderRow) {
  const problem = providerFormProblem(provider)
  if (problem) {
    providerErrors.value[provider.uiKey] = problem
    return
  }
  delete providerErrors.value[provider.uiKey]
  if (editingProviderKey.value === provider.uiKey) clearProviderEditorState()
}

function cancelProviderEdit(provider: ProviderRow) {
  const key = provider.uiKey
  if (editingProviderRemoveOnCancel.value) {
    if (models.value.some((model) => model.provider === provider.id)) {
      providerErrors.value[key] = '仍有模型引用该连接，无法取消新增；请先删除引用它的模型。'
      return
    }
    const index = providers.value.findIndex((item) => item.uiKey === key)
    if (index >= 0) providers.value.splice(index, 1)
    if (modelFilter.value === provider.id) modelFilter.value = ''
  } else if (editingProviderSnapshot.value) {
    const index = providers.value.findIndex((item) => item.uiKey === key)
    if (index >= 0) providers.value.splice(index, 1, cloneProviderRow(editingProviderSnapshot.value))
  }
  delete providerErrors.value[key]
  if (editingProviderKey.value === key) clearProviderEditorState()
}

function requestDeleteProvider(provider: ProviderRow) {
  deleteProviderKey.value = ''
  const referencing = models.value.filter((model) => model.provider === provider.id)
  if (referencing.length) {
    const names = referencing
      .slice(0, 3)
      .map((model) => model.name || model.id)
      .join('、')
    providerErrors.value[provider.uiKey] =
      '仍有 ' +
      referencing.length +
      ' 个模型引用该连接（' +
      names +
      (referencing.length > 3 ? ' 等' : '') +
      '），请先删除这些模型后再删除连接。'
    return
  }
  delete providerErrors.value[provider.uiKey]
  deleteProviderKey.value = provider.uiKey
}

function confirmDeleteProvider(provider: ProviderRow) {
  const referencing = models.value.filter((model) => model.provider === provider.id)
  if (referencing.length) {
    providerErrors.value[provider.uiKey] =
      '仍有 ' + referencing.length + ' 个模型引用该连接，请先删除这些模型后再删除连接。'
    deleteProviderKey.value = ''
    return
  }
  const index = providers.value.findIndex((item) => item.uiKey === provider.uiKey)
  if (index >= 0) providers.value.splice(index, 1)
  if (modelFilter.value === provider.id) modelFilter.value = ''
  delete providerErrors.value[provider.uiKey]
  if (editingProviderKey.value === provider.uiKey) clearProviderEditorState()
  deleteProviderKey.value = ''
}

function setProviderEnabled(provider: ProviderRow, value: boolean) {
  provider.enabled = value
}

function setProviderName(provider: ProviderRow, value: string) {
  provider.name = value
  delete providerErrors.value[provider.uiKey]
}

function setProviderId(provider: ProviderRow, value: string) {
  const previous = provider.id
  provider.id = value
  delete providerErrors.value[provider.uiKey]
  if (previous && previous !== value) {
    for (const model of models.value) if (model.provider === previous) model.provider = value
    if (modelFilter.value === previous) modelFilter.value = value
  }
}

function setProviderProtocol(provider: ProviderRow, value: string) {
  provider.protocol = value
  if (value !== 'openai-compatible') {
    for (const model of models.value) {
      if (model.provider !== provider.id) continue
      model.reasoning_language = null
      model.reasoning_compatibility = null
    }
  }
  delete providerErrors.value[provider.uiKey]
}

function setProviderBaseUrl(provider: ProviderRow, value: string) {
  provider.base_url = value
  delete providerErrors.value[provider.uiKey]
}

function setProviderKey(provider: ProviderRow, value: string) {
  provider.api_key = value
  delete providerErrors.value[provider.uiKey]
}

function setProviderProxy(provider: ProviderRow, value: string) {
  provider.proxy_url = value
  delete providerErrors.value[provider.uiKey]
}

function setProviderTimeout(provider: ProviderRow, raw: string) {
  const trimmed = raw.trim()
  delete providerErrors.value[provider.uiKey]
  if (!trimmed) {
    provider.timeout_seconds = 120
    return
  }
  const value = Number(trimmed)
  if (Number.isInteger(value)) provider.timeout_seconds = value
}

function setProviderClearKey(provider: ProviderRow, checked: boolean) {
  provider.clear_key = checked
  if (checked) provider.api_key = ''
  delete providerErrors.value[provider.uiKey]
}

function presetKey(preset: PluginModelPreset) {
  return (preset.owner ?? '') + '::' + preset.id
}

function presetLabel(preset: PluginModelPreset) {
  const typesText = Array.isArray(preset.types)
    ? preset.types.map((type) => typeLabels[type] ?? type).join('/')
    : ''
  return (
    preset.label +
    (preset.owner ? ' · ' + preset.owner : '') +
    (typesText ? '（' + typesText + '）' : '')
  )
}

function fillProviderFromPreset(provider: ProviderRow, key: string) {
  providerPresetSelectKey.value = key
  if (!key || saving.value) return
  const preset = presets.value.find((item) => presetKey(item) === key)
  if (!preset) return
  provider.name = preset.label
  provider.protocol = preset.protocol
  provider.base_url = preset.baseUrl
  if (preset.protocol !== 'openai-compatible') {
    for (const model of models.value) {
      if (model.provider !== provider.id) continue
      model.reasoning_language = null
      model.reasoning_compatibility = null
    }
  }
  delete providerErrors.value[provider.uiKey]
  appliedPresetNotice.value =
    '已从插件 ' +
    (preset.owner || '未知插件') +
    ' 预设填充连接「' +
    preset.label +
    '」；请核对 API 地址并填写密钥。' +
    (preset.note ? ' 说明：' + preset.note : '')
  notice.value = appliedPresetNotice.value
  providerPresetSelectKey.value = ''
}

function applyPresetAsNewDraft(key: string) {
  selectedPresetKey.value = key
  if (!key || saving.value) return
  const preset = presets.value.find((item) => presetKey(item) === key)
  if (!preset) return
  const baseProvider = emptyProvider(providers.value)
  const providerUiKey = nextKey()
  const providerRow: ProviderRow = {
    uiKey: providerUiKey,
    saved: false,
    id: baseProvider.id,
    name: preset.label,
    protocol: preset.protocol,
    base_url: preset.baseUrl,
    enabled: true,
    timeout_seconds: baseProvider.timeout_seconds,
    proxy_url: '',
    has_key: false,
    api_key: '',
    clear_key: false,
  }
  providers.value.push(providerRow)
  const createdProvider = providers.value.find((item) => item.uiKey === providerUiKey)
  if (createdProvider) {
    editingProviderKey.value = createdProvider.uiKey
    editingProviderSnapshot.value = cloneProviderRow(createdProvider)
    editingProviderRemoveOnCancel.value = true
    deleteProviderKey.value = ''
    delete providerErrors.value[createdProvider.uiKey]
  }
  const presetType =
    Array.isArray(preset.types) && preset.types.length && isModelType(preset.types[0])
      ? preset.types[0]
      : 'chat'
  const baseModel = emptyModel(models.value, providerRow.id)
  const modelUiKey = nextKey()
  models.value.push({
    uiKey: modelUiKey,
    saved: false,
    id: baseModel.id,
    name: preset.label + ' ' + (typeLabels[presetType] ?? presetType),
    provider: providerRow.id,
    model: '',
    type: presetType,
    enabled: true,
    parameters: {},
    dimensions: null,
    context_window: null,
  })
  const createdModel = models.value.find((item) => item.uiKey === modelUiKey)
  if (createdModel) openModelEditor(createdModel, true)
  appliedPresetNotice.value =
    '已根据插件 ' +
    (preset.owner || '未知插件') +
    ' 预设创建连接与模型草稿「' +
    preset.label +
    '」，请核对地址、填写密钥与模型标识后保存。' +
    (preset.note ? ' 说明：' + preset.note : '')
  notice.value = appliedPresetNotice.value
  selectedPresetKey.value = ''
}

// 内置模板新建：与插件预设共用同一套草稿流程，只是来源换成主干内置模板。
function templateLabel(template: ProviderTemplate) {
  const typesText = template.types.map((type) => typeLabels[type] ?? type).join('/')
  return template.label + (typesText ? '（' + typesText + '）' : '')
}

function applyTemplateAsNewDraft(id: string) {
  selectedTemplateId.value = id
  if (!id || saving.value) return
  const template = templateById(id)
  if (!template) return
  const baseProvider = emptyProvider(providers.value)
  const providerUiKey = nextKey()
  const providerRow: ProviderRow = {
    uiKey: providerUiKey,
    saved: false,
    id: baseProvider.id,
    name: template.label,
    protocol: template.protocol,
    base_url: template.baseUrl,
    enabled: true,
    timeout_seconds: baseProvider.timeout_seconds,
    proxy_url: '',
    has_key: false,
    api_key: '',
    clear_key: false,
  }
  providers.value.push(providerRow)
  const createdProvider = providers.value.find((item) => item.uiKey === providerUiKey)
  if (createdProvider) {
    editingProviderKey.value = createdProvider.uiKey
    editingProviderSnapshot.value = cloneProviderRow(createdProvider)
    editingProviderRemoveOnCancel.value = true
    deleteProviderKey.value = ''
    delete providerErrors.value[createdProvider.uiKey]
  }
  const modelType = template.types[0] ?? 'chat'
  const baseModel = emptyModel(models.value, providerRow.id)
  const modelUiKey = nextKey()
  models.value.push({
    uiKey: modelUiKey,
    saved: false,
    id: baseModel.id,
    name: template.label + ' ' + (typeLabels[modelType] ?? modelType),
    provider: providerRow.id,
    model: '',
    type: modelType,
    enabled: true,
    parameters: {},
    dimensions: null,
    context_window: null,
  })
  const createdModel = models.value.find((item) => item.uiKey === modelUiKey)
  if (createdModel) openModelEditor(createdModel, true)
  appliedPresetNotice.value =
    '已按模板创建连接与模型草稿「' +
    template.label +
    '」，请核对地址、填写密钥' +
    (template.example ? '与模型标识（如 ' + template.example + '）' : '与模型标识') +
    '后保存。' +
    (template.note ? ' 说明：' + template.note : '')
  notice.value = appliedPresetNotice.value
  selectedTemplateId.value = ''
}

// ---------- 模型操作 ----------
function addModel() {
  if (saving.value) return
  if (!providers.value.length) {
    error.value = '请先新增一个模型连接，再添加模型。'
    return
  }
  const preferred =
    modelFilter.value && providers.value.some((provider) => provider.id === modelFilter.value)
      ? modelFilter.value
      : providers.value[0].id
  const base = emptyModel(models.value, preferred)
  const key = nextKey()
  models.value.push({
    uiKey: key,
    saved: false,
    id: base.id,
    name: base.name,
    provider: base.provider,
    model: base.model,
    type: base.type,
    enabled: base.enabled,
    parameters: {},
    dimensions: base.dimensions ?? null,
    context_window: base.context_window ?? null,
  })
  const created = models.value.find((model) => model.uiKey === key)
  if (created) openModelEditor(created, true)
}

function openModelEditor(model: ModelRow, removeOnCancel: boolean) {
  editingModelKey.value = model.uiKey
  editingModelSnapshot.value = cloneModelRow(model)
  editingModelRemoveOnCancel.value = removeOnCancel
  modelParamsText.value = JSON.stringify(model.parameters ?? {}, null, 2)
  modelParamsError.value = ''
  modelDimensionsText.value = model.dimensions == null ? '' : String(model.dimensions)
  modelDimensionsError.value = ''
  modelContextText.value = model.context_window == null ? '' : String(model.context_window)
  modelContextError.value = ''
  modelList.value = null
  modelListError.value = ''
  modelListLoading.value = ''
  delete modelFormErrors.value[model.uiKey]
  deleteModelKey.value = ''
}

function startModelEdit(model: ModelRow) {
  if (saving.value) return
  openModelEditor(model, false)
}

function closeModelEditor() {
  clearModelEditorState()
}

function finishModelEdit(model: ModelRow) {
  const problem = modelFormProblem(model)
  if (problem) {
    modelFormErrors.value[model.uiKey] = problem
    return
  }
  delete modelFormErrors.value[model.uiKey]
  if (editingModelKey.value === model.uiKey) closeModelEditor()
}

function cancelModelEdit(model: ModelRow) {
  const key = model.uiKey
  if (editingModelRemoveOnCancel.value) {
    const index = models.value.findIndex((item) => item.uiKey === key)
    if (index >= 0) models.value.splice(index, 1)
  } else if (editingModelSnapshot.value) {
    const index = models.value.findIndex((item) => item.uiKey === key)
    if (index >= 0) models.value.splice(index, 1, cloneModelRow(editingModelSnapshot.value))
  }
  delete modelFormErrors.value[key]
  delete testResults.value[key]
  delete compatResults.value[key]
  if (editingModelKey.value === key) closeModelEditor()
}

function requestDeleteModel(model: ModelRow) {
  if (saving.value) return
  deleteModelKey.value = model.uiKey
}

function confirmDeleteModel(model: ModelRow) {
  const key = model.uiKey
  clearReferences(model.id, bindings.value, personaModels.value)
  const index = models.value.findIndex((item) => item.uiKey === key)
  if (index >= 0) models.value.splice(index, 1)
  delete modelFormErrors.value[key]
  delete testResults.value[key]
  delete compatResults.value[key]
  if (modelList.value?.uiKey === key) {
    modelList.value = null
    modelListError.value = ''
  }
  if (editingModelKey.value === key) closeModelEditor()
  deleteModelKey.value = ''
  notice.value = '已移除模型并清空相关绑定引用，保存配置后生效。'
}

function setModelEnabled(model: ModelRow, value: boolean) {
  model.enabled = value
}

function setModelName(model: ModelRow, value: string) {
  model.name = value
  delete modelFormErrors.value[model.uiKey]
}

function setModelId(model: ModelRow, value: string) {
  model.id = value
  delete modelFormErrors.value[model.uiKey]
}

function setModelIdentifier(model: ModelRow, value: string) {
  model.model = value
  delete modelFormErrors.value[model.uiKey]
}

function setModelProvider(model: ModelRow, value: string) {
  model.provider = value
  const nextProvider = providers.value.find((provider) => provider.id === value)
  if (nextProvider && nextProvider.protocol !== 'openai-compatible') {
    model.reasoning_language = null
    model.reasoning_compatibility = null
  }
  if (modelFilter.value) modelFilter.value = ''
  if (editingModelKey.value === model.uiKey) {
    modelList.value = null
    modelListError.value = ''
  }
  delete modelFormErrors.value[model.uiKey]
}

function setModelType(model: ModelRow, value: string) {
  model.type = value
  if (value !== 'embedding') {
    model.dimensions = null
    if (editingModelKey.value === model.uiKey) {
      modelDimensionsText.value = ''
      modelDimensionsError.value = ''
    }
  }
  if (value !== 'chat') {
    model.context_window = null
    model.reasoning_language = null
    model.reasoning_compatibility = null
    if (editingModelKey.value === model.uiKey) {
      modelContextText.value = ''
      modelContextError.value = ''
    }
  }
  delete modelFormErrors.value[model.uiKey]
}

function onParamsInput(model: ModelRow, raw: string) {
  modelParamsText.value = raw
  delete modelFormErrors.value[model.uiKey]
  const trimmed = raw.trim()
  if (!trimmed) {
    model.parameters = {}
    modelParamsError.value = ''
    return
  }
  try {
    const parsed = JSON.parse(trimmed)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      modelParamsError.value = '模型参数必须是 JSON 对象'
      return
    }
    model.parameters = parsed
    modelParamsError.value = ''
  } catch (caught: any) {
    modelParamsError.value = 'JSON 解析失败：' + String(caught?.message ?? caught)
  }
}

function onDimensionsInput(model: ModelRow, raw: string) {
  modelDimensionsText.value = raw
  delete modelFormErrors.value[model.uiKey]
  const trimmed = raw.trim()
  if (!trimmed) {
    model.dimensions = null
    modelDimensionsError.value = ''
    return
  }
  const value = Number(trimmed)
  if (!Number.isInteger(value) || value < 1 || value > 65536) {
    modelDimensionsError.value = '预期向量维度必须为 1–65536 的整数'
    return
  }
  model.dimensions = value
  modelDimensionsError.value = ''
}

function onContextInput(model: ModelRow, raw: string) {
  modelContextText.value = raw
  delete modelFormErrors.value[model.uiKey]
  const trimmed = raw.trim()
  if (!trimmed) {
    model.context_window = null
    modelContextError.value = ''
    return
  }
  const value = Number(trimmed)
  if (!Number.isInteger(value) || value < 1 || value > 10000000) {
    modelContextError.value = '上下文窗口必须为 1–10000000 的整数'
    return
  }
  model.context_window = value
  modelContextError.value = ''
}

function reasoningEffortLevels(model: ModelRow) {
  const provider = providerForModel(model)
  let isDeepSeek = false
  if (provider?.base_url) {
    try {
      isDeepSeek = new URL(provider.base_url).hostname.toLowerCase() === 'api.deepseek.com'
    } catch {
      isDeepSeek = false
    }
  }
  return isDeepSeek ? DEEPSEEK_REASONING_EFFORT_LEVELS : REASONING_EFFORT_LEVELS
}

function reasoningEffortValue(model: ModelRow): string {
  const parameters = model.parameters
  if (!parameters || typeof parameters !== 'object' || Array.isArray(parameters)) return ''
  if (!Object.prototype.hasOwnProperty.call(parameters, 'reasoning_effort')) return ''
  const raw = parameters.reasoning_effort
  const levels = reasoningEffortLevels(model)
  if (typeof raw === 'string' && levels.some((item) => item.value === raw)) return raw
  return 'custom'
}

function reasoningEffortNote(model: ModelRow): string {
  if (editingModelKey.value === model.uiKey && modelParamsError.value)
    return '下方模型参数 JSON 存在语法错误，请先修正后再调整思考等级。'
  const parameters = model.parameters as Record<string, any>
  if (parameters?.thinking && typeof parameters.thinking === 'object' && parameters.thinking.type === 'disabled')
    return '模型参数中已设置 thinking.type = "disabled"，调整等级不会自动开启思考。'
  if (reasoningEffortValue(model) === 'custom')
    return 'JSON 中已包含自定义 reasoning_effort，主动选择其他档位才会覆盖。'
  return '默认不指定等级，由服务决定；同步写入下方 parameters.reasoning_effort，留空将移除该键。'
}

function setModelReasoningEffort(model: ModelRow, value: string) {
  if (value === 'custom') return
  if (editingModelKey.value === model.uiKey && modelParamsError.value) {
    modelFormErrors.value[model.uiKey] = '请先修正下方模型参数 JSON 错误，再调整思考等级'
    return
  }
  const base =
    model.parameters && typeof model.parameters === 'object' && !Array.isArray(model.parameters)
      ? cloneJson(model.parameters)
      : {}
  if (value) base.reasoning_effort = value
  else delete base.reasoning_effort
  model.parameters = base
  if (editingModelKey.value === model.uiKey) {
    modelParamsText.value = JSON.stringify(base, null, 2)
    modelParamsError.value = ''
  }
  delete modelFormErrors.value[model.uiKey]
}

function modelReasoningLanguageValue(model: ModelRow): string {
  return typeof model.reasoning_language === 'string' ? model.reasoning_language : ''
}

function setModelReasoningLanguage(model: ModelRow, value: string) {
  const trimmed = value.trim()
  model.reasoning_language = trimmed ? trimmed : null
  delete modelFormErrors.value[model.uiKey]
}

function setModelCompatFillMissing(model: ModelRow, checked: boolean) {
  const current = normalizeReasoningCompatibility(model.reasoning_compatibility) ?? {}
  const next: ReasoningCompatibility = { ...current }
  if (checked) next.fill_missing = true
  else delete next.fill_missing
  model.reasoning_compatibility = normalizeReasoningCompatibility(next)
  delete modelFormErrors.value[model.uiKey]
}

function applyCompatResult(model: ModelRow, result: CompatResult) {
  const mapping = normalizeReasoningCompatibility(result.compatibility)
  if (!result.verified || !mapping) return
  const existing = normalizeReasoningCompatibility(model.reasoning_compatibility)
  model.reasoning_compatibility = normalizeReasoningCompatibility({
    ...(existing?.fill_missing ? { fill_missing: true } : {}),
    ...(mapping.response_field ? { response_field: mapping.response_field } : {}),
    ...(mapping.request_field ? { request_field: mapping.request_field } : {}),
  })
  result.applied = true
  delete modelFormErrors.value[model.uiKey]
  notice.value = '已将兼容性探测结果写入当前模型草稿，请点击「保存配置」落盘生效。'
}

function clearModelCompatibility(model: ModelRow) {
  model.reasoning_compatibility = null
  const latest = compatResults.value[model.uiKey]
  if (latest) latest.applied = false
  delete modelFormErrors.value[model.uiKey]
  notice.value = '已清除当前模型的思考字段兼容性草稿，保存配置后生效。'
}

function currentModelTextProblem() {
  return modelParamsError.value || modelDimensionsError.value || modelContextError.value || ''
}

function draftProbeProblem(model: ModelRow) {
  if (editingModelKey.value === model.uiKey) {
    const local = currentModelTextProblem()
    if (local) return local
  }
  if (!providerForModel(model)) return '请先选择所属连接。'
  if (!model.model.trim()) return '请先填写模型标识。'
  if (!model.parameters || typeof model.parameters !== 'object' || Array.isArray(model.parameters))
    return '模型参数必须是 JSON 对象。'
  return ''
}

// ---------- 模型列表 ----------
async function fetchModelList(model: ModelRow) {
  if (modelListLoading.value || saving.value) return
  const provider = providerForModel(model)
  if (!provider) {
    modelListError.value = '请先选择所属连接。'
    return
  }
  const key = model.uiKey
  modelListLoading.value = key
  modelListError.value = ''
  modelList.value = null
  try {
    const raw = providerIsSavedUnchanged(provider)
      ? await post<any>('/api/model-config/models', { providerId: provider.id })
      : await post<any>('/api/model-config/models/draft', {
          provider: providerDraftPayload(provider),
        })
    const ids: string[] = Array.isArray(raw?.models)
      ? raw.models.filter((value: unknown): value is string => typeof value === 'string')
      : []
    const detailsRaw: any[] = Array.isArray(raw?.details) ? raw.details : []
    const contextMap = new Map<string, number | null>()
    for (const entry of detailsRaw) {
      if (typeof entry?.id === 'string') {
        contextMap.set(
          entry.id,
          typeof entry.context_window === 'number' ? entry.context_window : null,
        )
      }
    }
    const ordered: string[] = []
    for (const id of ids) if (!ordered.includes(id)) ordered.push(id)
    for (const entry of detailsRaw) {
      if (typeof entry?.id === 'string' && !ordered.includes(entry.id)) ordered.push(entry.id)
    }
    const details: ModelListItem[] = ordered.map((id) => ({
      id,
      context_window: contextMap.get(id) ?? null,
    }))
    modelList.value = { uiKey: key, details }
  } catch (caught: any) {
    modelListError.value = String(caught?.message ?? '获取模型列表失败')
  } finally {
    if (modelListLoading.value === key) modelListLoading.value = ''
  }
}

function applyModelListItem(model: ModelRow, item: ModelListItem) {
  model.model = item.id
  if (model.type === 'chat' && typeof item.context_window === 'number') {
    model.context_window = item.context_window
    if (editingModelKey.value === model.uiKey) {
      modelContextText.value = String(item.context_window)
      modelContextError.value = ''
    }
  }
  delete modelFormErrors.value[model.uiKey]
}

// ---------- 连通测试与兼容性探测 ----------
function applyTestResponse(key: string, response: any) {
  const ok = response?.ok !== false
  const result: TestResult = {
    ok,
    message: String(response?.message ?? (ok ? '连接成功' : '测试失败')),
  }
  if (typeof response?.latency_ms === 'number') result.latency_ms = response.latency_ms
  if (typeof response?.dimensions === 'number') result.dimensions = response.dimensions
  testResults.value[key] = result
}

async function testSaved(model: ModelRow) {
  if (testingId.value || compatRunning.value || saving.value) return
  const key = model.uiKey
  testingId.value = key
  delete testResults.value[key]
  try {
    const response = await post<any>('/api/model-config/test', { modelId: model.id })
    applyTestResponse(key, response)
  } catch (caught: any) {
    testResults.value[key] = { ok: false, message: String(caught?.message ?? '测试失败') }
  } finally {
    testingId.value = ''
  }
}

async function probeDraft(model: ModelRow) {
  if (testingId.value || compatRunning.value || saving.value) return
  const problem = draftProbeProblem(model)
  if (problem) {
    testResults.value[model.uiKey] = { ok: false, message: problem }
    return
  }
  const provider = providerForModel(model)
  if (!provider) {
    testResults.value[model.uiKey] = { ok: false, message: '请先选择所属连接。' }
    return
  }
  const key = model.uiKey
  testingId.value = key
  delete testResults.value[key]
  try {
    const response = await post<any>('/api/model-config/probe', {
      provider: providerDraftPayload(provider),
      model: modelDraftPayload(model),
    })
    applyTestResponse(key, response)
  } catch (caught: any) {
    testResults.value[key] = { ok: false, message: String(caught?.message ?? '测试失败') }
  } finally {
    testingId.value = ''
  }
}

function canProbeCompatibility(model: ModelRow) {
  const provider = providerForModel(model)
  return model.type === 'chat' && provider?.protocol === 'openai-compatible'
}

function stageLabel(stage?: string) {
  if (stage === 'sample') return '采样'
  if (stage === 'mapping') return 'AI 映射'
  if (stage === 'tool') return '工具请求验证'
  if (stage === 'continuation') return '工具续轮验证'
  return stage ?? ''
}

// 兼容性探测最多调用模型 4 次并产生用量；可随时取消（中止请求后服务端会取消未完成的检测）。
let compatAbort: AbortController | null = null

// 用于判断探测期间草稿是否变化：连接协议/地址/密钥、模型标识与参数都算。
function compatibilityProbeSignature(model: ModelRow) {
  const provider = providerForModel(model)
  return JSON.stringify({
    provider: provider ? providerDraftPayload(provider) : null,
    model: modelDraftPayload(model),
  })
}

function cancelCompatibility() {
  compatAbort?.abort()
}

async function probeCompatibility(model: ModelRow) {
  if (compatRunning.value || testingId.value || saving.value) return
  if (!canProbeCompatibility(model)) {
    compatResults.value[model.uiKey] = {
      verified: false,
      message: '兼容性探测仅支持 OpenAI 兼容协议的对话模型。',
    }
    return
  }
  const problem = draftProbeProblem(model)
  if (problem) {
    compatResults.value[model.uiKey] = { verified: false, message: problem }
    return
  }
  const provider = providerForModel(model)
  if (!provider) return
  const key = model.uiKey
  compatRunning.value = key
  delete compatResults.value[key]
  const controller = new AbortController()
  compatAbort = controller
  // 记录发起探测时的连接与模型参数：回包时若草稿已改动，丢弃过期结果，不写进新配置。
  const probeSnapshot = compatibilityProbeSignature(model)
  try {
    const raw = await post<any>('/api/model-config/compatibility', {
      provider: providerDraftPayload(provider),
      model: modelDraftPayload(model),
    }, { signal: controller.signal })
    if (compatibilityProbeSignature(model) !== probeSnapshot) {
      compatResults.value[key] = {
        verified: false,
        message: '探测期间模型配置已变化，已丢弃这次结果；请用当前草稿重新探测。',
      }
      return
    }
    const verified = raw?.verified === true
    const usage = raw?.usage ?? {}
    const diagnostic = raw?.diagnostic ?? {}
    const compatibility = normalizeReasoningCompatibility(raw?.compatibility)
    const result: CompatResult = {
      verified,
      message: String(raw?.message ?? (verified ? '兼容性探测通过' : '兼容性探测未通过')),
    }
    if (typeof raw?.requests === 'number') result.requests = raw.requests
    if (typeof usage?.input_tokens === 'number') result.input_tokens = usage.input_tokens
    if (typeof usage?.output_tokens === 'number') result.output_tokens = usage.output_tokens
    if (typeof compatibility?.response_field === 'string')
      result.response_field = compatibility.response_field
    if (typeof compatibility?.request_field === 'string')
      result.request_field = compatibility.request_field
    if (typeof diagnostic?.stage === 'string') result.stage = diagnostic.stage
    if (verified && compatibility) {
      result.compatibility = compatibility
      const existing = normalizeReasoningCompatibility(model.reasoning_compatibility)
      model.reasoning_compatibility = normalizeReasoningCompatibility({
        ...(existing?.fill_missing ? { fill_missing: true } : {}),
        ...(compatibility.response_field ? { response_field: compatibility.response_field } : {}),
        ...(compatibility.request_field ? { request_field: compatibility.request_field } : {}),
      })
      result.applied = true
      notice.value = '兼容性探测通过，已自动填入当前模型草稿，请点击「保存配置」落盘。'
    }
    compatResults.value[key] = result
  } catch (caught: any) {
    const aborted = controller.signal.aborted || caught?.name === 'AbortError'
    compatResults.value[key] = {
      verified: false,
      message: aborted
        ? '兼容检测已取消，未应用任何设置。'
        : String(caught?.message ?? '兼容性探测失败'),
    }
  } finally {
    if (compatAbort === controller) compatAbort = null
    compatRunning.value = ''
  }
}

// ---------- 保存 ----------
async function save() {
  const snapshot = config.value
  if (!snapshot || saving.value || loading.value) return
  error.value = ''
  notice.value = ''
  if (editingProviderKey.value) {
    const current = providers.value.find((provider) => provider.uiKey === editingProviderKey.value)
    if (current) {
      const problem = providerFormProblem(current)
      if (problem) {
        providerErrors.value[current.uiKey] = problem
        error.value = '请先修正当前连接表单中的错误：' + problem
        return
      }
    }
  }
  if (editingModelKey.value) {
    const current = models.value.find((model) => model.uiKey === editingModelKey.value)
    if (current) {
      const problem = modelFormProblem(current)
      if (problem) {
        modelFormErrors.value[current.uiKey] = problem
        error.value = '请先修正当前模型表单中的错误：' + problem
        return
      }
    }
  }
  for (const provider of providers.value) {
    const problem = providerFormProblem(provider)
    if (problem) {
      providerErrors.value[provider.uiKey] = problem
      if (editingProviderKey.value !== provider.uiKey) {
        editingProviderKey.value = provider.uiKey
        editingProviderSnapshot.value = cloneProviderRow(provider)
        editingProviderRemoveOnCancel.value = false
      }
      error.value = '请先修正连接表单中的错误：' + problem
      return
    }
    delete providerErrors.value[provider.uiKey]
  }
  for (const model of models.value) {
    const problem = modelFormProblem(model)
    if (problem) {
      modelFormErrors.value[model.uiKey] = problem
      if (editingModelKey.value !== model.uiKey) openModelEditor(model, false)
      error.value = '请先修正模型表单中的错误：' + problem
      return
    }
    delete modelFormErrors.value[model.uiKey]
  }
  saving.value = true
  try {
    const payload = savePayload(
      snapshot,
      providers.value,
      models.value,
      bindings.value,
      personaModels.value,
    )
    const updated = await post<ConfigSnapshot>('/api/model-config', payload)
    applySnapshot(updated)
    notice.value = '配置已保存，将用于下一次请求。'
    emit('refresh')
  } catch (caught: any) {
    if (caught?.status === 409) error.value = '配置已被其他窗口修改，请刷新后重试'
    else error.value = String(caught?.message ?? '保存失败')
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>

<template>
  <PageHeader
    eyebrow="工作空间"
    title="模型服务"
    description="统一维护模型连接、模型条目与密钥；密钥只保存在主干，浏览器只读取是否已保存。"
  >
    <template #actions>
      <Badge v-if="dirty" variant="warning">有未保存改动</Badge>
      <Badge variant="secondary" class="font-mono tabular-nums" :title="config?.revision ?? ''">
        revision {{ revisionShort }}
      </Badge>
      <Button variant="outline" size="sm" :disabled="loading || saving" @click="load">
        <Icon name="refresh" />刷新
      </Button>
    </template>
  </PageHeader>

  <Alert v-if="error" tone="danger" role="alert" class="mb-4 break-all">{{ error }}</Alert>
  <Alert v-if="notice" tone="success" role="status" class="mb-4 break-all">{{ notice }}</Alert>

  <div v-if="loading && !config" class="text-sm text-muted-foreground">正在读取模型配置…</div>

  <template v-else-if="config">
    <section class="@container">
      <div class="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div class="min-w-0">
          <h2 class="text-lg font-semibold leading-snug tracking-tight">模型连接</h2>
          <p class="mt-0.5 text-xs leading-normal text-muted-foreground">
            连接描述服务地址、协议与密钥；删除连接前需先移除引用它的模型。
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <div class="w-full sm:w-56">
            <Select
              aria-label="从模板新建连接"
              :model-value="selectedTemplateId"
              :disabled="saving || loading"
              @update:model-value="applyTemplateAsNewDraft"
            >
              <option value="">从模板新建连接…</option>
              <option v-for="template in PROVIDER_TEMPLATES" :key="template.id" :value="template.id">
                {{ templateLabel(template) }}
              </option>
            </Select>
          </div>
          <div v-if="presets.length" class="w-full sm:w-64">
            <Select
              aria-label="从插件预设新建草稿"
              :model-value="selectedPresetKey"
              :disabled="saving || loading"
              @update:model-value="applyPresetAsNewDraft($event)"
            >
              <option value="">从插件预设新建连接…</option>
              <option v-for="preset in presets" :key="presetKey(preset)" :value="presetKey(preset)">
                {{ presetLabel(preset) }}
              </option>
            </Select>
          </div>
          <Button size="sm" variant="outline" :disabled="saving || loading" @click="addProvider">
            <Icon name="plus" />新增连接
          </Button>
        </div>
      </div>

      <div v-if="providers.length" class="grid grid-cols-1 gap-4 @xl:grid-cols-2">
        <Card
          v-for="provider in providers"
          :key="provider.uiKey"
          :class="editingProviderKey === provider.uiKey ? 'col-span-full min-w-0' : 'min-w-0'"
        >
          <CardHeader>
            <div class="flex min-w-0 items-start justify-between gap-3">
              <div class="min-w-0 flex-1">
                <CardTitle class="min-w-0 truncate">
                  {{
                    editingProviderKey === provider.uiKey
                      ? provider.saved
                        ? "编辑连接"
                        : "新增连接"
                      : provider.name || provider.id || "未命名连接"
                  }}
                </CardTitle>
                <CardDescription class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <span class="break-all font-mono">{{ provider.id || "（未填写 ID）" }}</span>
                  <Badge variant="outline">{{ provider.protocol || "未设置协议" }}</Badge>
                  <Badge v-if="provider.clear_key" variant="warning">保存后清除密钥</Badge>
                  <Badge v-else-if="provider.has_key" variant="success">已保存</Badge>
                  <Badge v-else variant="outline">未保存密钥</Badge>
                  <Badge v-if="provider.api_key" variant="warning">将更新密钥</Badge>
                </CardDescription>
              </div>
              <div class="flex shrink-0 items-center gap-2">
                <span class="text-[11px] leading-none text-muted-foreground">
                  {{ provider.enabled ? "已启用" : "已停用" }}
                </span>
                <Switch
                  :model-value="provider.enabled"
                  :disabled="saving"
                  @update:model-value="setProviderEnabled(provider, $event)"
                />
              </div>
            </div>
          </CardHeader>

          <CardContent class="flex flex-col gap-3">
            <template v-if="editingProviderKey === provider.uiKey">
              <div
                v-if="presets.length"
                class="rounded-lg border border-border bg-muted/40 p-3"
              >
                <Field
                  label="从插件预设填充"
                  :for="'provider-preset-' + provider.uiKey"
                  hint="选择插件提供的公开服务地址与协议；填充后仍可手动调整，密钥需自行填写。"
                >
                  <Select
                    :id="'provider-preset-' + provider.uiKey"
                    :model-value="providerPresetSelectKey"
                    :disabled="saving"
                    @update:model-value="fillProviderFromPreset(provider, $event)"
                  >
                    <option value="">选择插件预设快速填入…</option>
                    <option
                      v-for="preset in presets"
                      :key="presetKey(preset)"
                      :value="presetKey(preset)"
                    >
                      {{ presetLabel(preset) }} · {{ preset.baseUrl }}
                    </option>
                  </Select>
                </Field>
              </div>
              <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
                <Field label="名称" required :for="'provider-name-' + provider.uiKey">
                  <Input
                    :id="'provider-name-' + provider.uiKey"
                    :model-value="provider.name"
                    placeholder="例如：DeepSeek 官方"
                    :disabled="saving"
                    @update:model-value="setProviderName(provider, $event)"
                  />
                </Field>
                <Field
                  label="连接 ID"
                  required
                  :for="'provider-id-' + provider.uiKey"
                  :hint="
                    provider.saved
                      ? '已保存连接的 ID 不可修改。'
                      : '1–80 个字母、数字、点、短横线或下划线，且以字母或数字开头。'
                  "
                >
                  <Input
                    :id="'provider-id-' + provider.uiKey"
                    :model-value="provider.id"
                    :disabled="saving || provider.saved"
                    placeholder="例如：deepseek"
                    @update:model-value="setProviderId(provider, $event)"
                  />
                </Field>
                <Field
                  label="协议"
                  required
                  :for="'provider-protocol-' + provider.uiKey"
                  hint="OpenAI 兼容协议支持模型列表、连通测试与兼容性探测；DashScope 原生协议当前仅支持向量模型。"
                >
                  <Select
                    :id="'provider-protocol-' + provider.uiKey"
                    :model-value="provider.protocol"
                    :disabled="saving"
                    @update:model-value="setProviderProtocol(provider, $event)"
                  >
                    <option
                      v-for="protocol in protocolOptions(provider.protocol)"
                      :key="protocol"
                      :value="protocol"
                    >
                      {{ protocol }}
                    </option>
                  </Select>
                </Field>
                <Field
                  label="API 地址"
                  required
                  :for="'provider-url-' + provider.uiKey"
                  hint="完整的 HTTP 或 HTTPS 地址，不能包含用户名、密码、查询参数或片段。"
                >
                  <Input
                    :id="'provider-url-' + provider.uiKey"
                    :model-value="provider.base_url"
                    placeholder="https://api.example.com/v1"
                    :disabled="saving"
                    @update:model-value="setProviderBaseUrl(provider, $event)"
                  />
                </Field>
                <Field
                  label="API Key"
                  :for="'provider-key-' + provider.uiKey"
                  :hint="
                    provider.has_key
                      ? '已保存密钥；留空保留已有密钥。修改 API 地址或协议后需重新输入或清除旧密钥。'
                      : '尚未保存密钥；保存配置时写入主干。'
                  "
                >
                  <Input
                    :id="'provider-key-' + provider.uiKey"
                    type="password"
                    :model-value="provider.api_key"
                    placeholder="留空保留已有密钥"
                    autocomplete="new-password"
                    :disabled="saving || provider.clear_key"
                    @update:model-value="setProviderKey(provider, $event)"
                  />
                </Field>
                <Field
                  label="超时时间（秒）"
                  :for="'provider-timeout-' + provider.uiKey"
                  hint="1–600 秒的整数，默认 120。"
                >
                  <Input
                    :id="'provider-timeout-' + provider.uiKey"
                    type="number"
                    :model-value="String(provider.timeout_seconds)"
                    :disabled="saving"
                    @update:model-value="setProviderTimeout(provider, $event)"
                  />
                </Field>
                <div class="md:col-span-2">
                  <Field
                    label="代理地址"
                    :for="'provider-proxy-' + provider.uiKey"
                    hint="可选；仅支持 HTTP/HTTPS 代理，不包含用户名、密码、查询参数或片段。"
                  >
                    <Input
                      :id="'provider-proxy-' + provider.uiKey"
                      :model-value="provider.proxy_url"
                      placeholder="http://127.0.0.1:7890"
                      :disabled="saving"
                      @update:model-value="setProviderProxy(provider, $event)"
                    />
                  </Field>
                </div>
                <div
                  v-if="provider.has_key"
                  class="flex items-center justify-between gap-4 rounded-lg border border-border bg-muted/40 px-3 py-2 md:col-span-2"
                >
                  <div class="min-w-0">
                    <label
                      :for="'provider-clear-key-' + provider.uiKey"
                      class="text-[13px] font-medium"
                    >清除已保存密钥</label>
                    <p class="text-[11px] leading-normal text-muted-foreground">
                      勾选后保存配置时移除主干中保存的密钥；与输入新密钥不能同时进行。
                    </p>
                  </div>
                  <Checkbox
                    :id="'provider-clear-key-' + provider.uiKey"
                    :model-value="provider.clear_key"
                    :disabled="saving"
                    @update:model-value="setProviderClearKey(provider, $event)"
                  />
                </div>
              </div>
            </template>
            <template v-else>
              <p class="break-all font-mono text-xs leading-relaxed text-muted-foreground">
                {{ provider.base_url || "未填写 API 地址" }}
              </p>
              <div
                class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] leading-normal tabular-nums text-muted-foreground"
              >
                <span>超时 {{ provider.timeout_seconds }} 秒</span>
                <span v-if="provider.proxy_url" class="break-all font-mono">
                  代理 {{ provider.proxy_url }}
                </span>
                <span v-if="provider.api_key" class="text-warning">已输入新密钥，保存后生效</span>
              </div>
            </template>

            <Alert v-if="providerErrors[provider.uiKey]" tone="danger" role="alert" class="break-all">
              {{ providerErrors[provider.uiKey] }}
            </Alert>
            <ConfirmBar
              v-if="deleteProviderKey === provider.uiKey"
              :message="'确认删除连接「' + (provider.name || provider.id) + '」？保存配置后生效。'"
              confirm-label="确认删除"
              :busy="saving"
              @confirm="confirmDeleteProvider(provider)"
              @cancel="deleteProviderKey = ''"
            />
          </CardContent>

          <CardFooter class="flex-wrap justify-between gap-2">
            <template v-if="editingProviderKey === provider.uiKey">
              <span class="min-w-0 text-[11px] leading-normal text-muted-foreground">
                {{ provider.saved ? "修改将在保存配置后生效。" : "新增连接将在保存配置后生效。" }}
              </span>
              <div class="flex shrink-0 items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  :disabled="saving"
                  @click="cancelProviderEdit(provider)"
                >取消</Button>
                <Button size="sm" :disabled="saving" @click="finishProviderEdit(provider)">
                  <Icon name="check" />完成
                </Button>
              </div>
            </template>
            <template v-else>
              <Button
                variant="outline"
                size="sm"
                :disabled="saving"
                @click="startProviderEdit(provider)"
              >
                <Icon name="sliders" />编辑
              </Button>
              <Button
                variant="ghost"
                size="sm"
                class="text-destructive hover:text-destructive"
                :disabled="saving"
                @click="requestDeleteProvider(provider)"
              >删除</Button>
            </template>
          </CardFooter>
        </Card>
      </div>

      <Card v-else>
        <CardContent class="flex flex-col items-center gap-2 py-12 text-center">
          <span class="grid size-11 place-items-center rounded-lg bg-muted text-muted-foreground">
            <Icon name="cube" class="size-5" />
          </span>
          <p class="text-sm font-semibold">还没有模型连接</p>
          <p class="max-w-[40ch] text-xs leading-relaxed text-muted-foreground">
            新增一个连接并填写 API 地址与密钥后，就可以添加模型、获取模型列表并测试连通性。
          </p>
          <Button
            size="sm"
            class="mt-1"
            :disabled="saving || loading"
            @click="addProvider"
          >
            <Icon name="plus" />新增连接
          </Button>
        </CardContent>
      </Card>
    </section>

    <section class="@container mt-6">
      <div class="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div class="min-w-0">
          <h2 class="text-lg font-semibold leading-snug tracking-tight">模型条目</h2>
          <p class="mt-0.5 text-xs leading-normal text-muted-foreground">
            每条模型引用一个连接；删除模型会同步清空用途绑定与人格覆盖中的引用。
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <div class="w-full sm:w-60">
            <Select v-model="modelFilter" aria-label="按连接筛选" :disabled="saving || loading">
              <option value="">全部连接</option>
              <option v-for="provider in providers" :key="provider.uiKey" :value="provider.id">
                {{ provider.name || provider.id }}（{{ provider.id }}）
              </option>
            </Select>
          </div>
          <Button
            size="sm"
            :disabled="saving || loading || !providers.length"
            @click="addModel"
          >
            <Icon name="plus" />新增模型
          </Button>
        </div>
      </div>

      <div
        v-if="filteredModels.length"
        class="grid grid-cols-1 gap-4 @xl:grid-cols-2 @5xl:grid-cols-3"
      >
        <Card
          v-for="model in filteredModels"
          :key="model.uiKey"
          :class="editingModelKey === model.uiKey ? 'col-span-full min-w-0' : 'min-w-0'"
        >
          <CardHeader>
            <div class="flex min-w-0 items-start justify-between gap-3">
              <div class="min-w-0 flex-1">
                <CardTitle class="min-w-0 truncate">
                  {{ model.name || model.id || "未命名模型" }}
                </CardTitle>
                <CardDescription class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <span class="break-all font-mono">{{ model.id || "（未填写 ID）" }}</span>
                  <Badge variant="secondary">{{ typeLabels[model.type] ?? model.type }}</Badge>
                  <span class="min-w-0 truncate">连接：{{ providerLabel(model.provider) }}</span>
                  <Badge v-if="!model.saved" variant="outline">未保存</Badge>
                </CardDescription>
              </div>
              <div class="flex shrink-0 items-center gap-2">
                <span class="text-[11px] leading-none text-muted-foreground">
                  {{ model.enabled ? "已启用" : "已停用" }}
                </span>
                <Switch
                  :model-value="model.enabled"
                  :disabled="saving"
                  @update:model-value="setModelEnabled(model, $event)"
                />
              </div>
            </div>
          </CardHeader>

          <CardContent class="flex flex-col gap-3">
            <template v-if="editingModelKey === model.uiKey">
              <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
                <Field label="名称" required :for="'model-name-' + model.uiKey">
                  <Input
                    :id="'model-name-' + model.uiKey"
                    :model-value="model.name"
                    placeholder="例如：DeepSeek 对话"
                    :disabled="saving"
                    @update:model-value="setModelName(model, $event)"
                  />
                </Field>
                <Field
                  label="模型 ID"
                  required
                  :for="'model-id-' + model.uiKey"
                  :hint="
                    model.saved
                      ? '已保存模型的 ID 不可修改。'
                      : '1–80 个字母、数字、点、短横线或下划线，且以字母或数字开头。'
                  "
                >
                  <Input
                    :id="'model-id-' + model.uiKey"
                    :model-value="model.id"
                    :disabled="saving || model.saved"
                    placeholder="例如：deepseek-chat"
                    @update:model-value="setModelId(model, $event)"
                  />
                </Field>
                <Field
                  label="所属连接"
                  required
                  :for="'model-provider-' + model.uiKey"
                  :hint="providers.length ? '模型必须引用一个已启用的连接。' : '请先新增模型连接。'"
                >
                  <Select
                    :id="'model-provider-' + model.uiKey"
                    :model-value="model.provider"
                    :disabled="saving || !providers.length"
                    @update:model-value="setModelProvider(model, $event)"
                  >
                    <option v-if="!providerForModel(model)" :value="model.provider">
                      {{ model.provider ? model.provider + "（连接不存在）" : "请选择连接" }}
                    </option>
                    <option
                      v-for="provider in providers"
                      :key="provider.uiKey"
                      :value="provider.id"
                    >
                      {{ provider.name || provider.id }} · {{ provider.id }}
                    </option>
                  </Select>
                </Field>
                <Field
                  label="用途"
                  required
                  :for="'model-type-' + model.uiKey"
                  hint="向量模型可填写预期维度，对话模型可填写上下文窗口。"
                >
                  <Select
                    :id="'model-type-' + model.uiKey"
                    :model-value="model.type"
                    :disabled="saving"
                    @update:model-value="setModelType(model, $event)"
                  >
                    <option
                      v-for="type in modelTypeOptions(model.type)"
                      :key="type"
                      :value="type"
                    >
                      {{ typeLabels[type] ?? type }}
                    </option>
                  </Select>
                </Field>
                <div class="md:col-span-2">
                  <Field
                    label="模型标识"
                    required
                    :for="'model-identifier-' + model.uiKey"
                    hint="可点击「获取模型列表」从当前连接拉取，或手动填写服务支持的模型标识。"
                  >
                    <div class="flex min-w-0 items-center gap-2">
                      <Input
                        :id="'model-identifier-' + model.uiKey"
                        :model-value="model.model"
                        placeholder="例如：deepseek-chat"
                        class="flex-1"
                        :disabled="saving"
                        @update:model-value="setModelIdentifier(model, $event)"
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        class="shrink-0"
                        :disabled="saving || modelListLoading !== ''"
                        @click="fetchModelList(model)"
                      >
                        <Icon name="refresh" />
                        {{ modelListLoading === model.uiKey ? "获取中…" : "获取模型列表" }}
                      </Button>
                    </div>
                    <Alert v-if="modelListError" tone="danger" role="alert" class="mt-2 break-all">
                      {{ modelListError }}
                    </Alert>
                    <div
                      v-if="modelList && modelList.uiKey === model.uiKey"
                      class="mt-2 rounded-lg border border-border bg-muted/40 p-2"
                    >
                      <p class="text-[11px] leading-normal text-muted-foreground">
                        点击模型可填入模型标识{{ model.type === "chat" ? "，并带出上下文窗口" : "" }}：
                      </p>
                      <p
                        v-if="!modelList.details.length"
                        class="mt-1 text-xs text-muted-foreground"
                      >服务未返回任何模型，可手动填写模型标识。</p>
                      <ul v-else class="mt-1 max-h-56 divide-y divide-border overflow-y-auto">
                        <li v-for="item in modelList.details" :key="item.id">
                          <button
                            type="button"
                            class="flex w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            @click="applyModelListItem(model, item)"
                          >
                            <span class="min-w-0 break-all font-mono text-[11px]">{{ item.id }}</span>
                            <span
                              v-if="typeof item.context_window === 'number'"
                              class="shrink-0 text-[11px] tabular-nums text-muted-foreground"
                            >{{ item.context_window }} tokens</span>
                          </button>
                        </li>
                      </ul>
                    </div>
                  </Field>
                </div>
                <Field
                  v-if="model.type === 'embedding'"
                  label="预期向量维度"
                  :for="'model-dimensions-' + model.uiKey"
                  hint="可选；1–65536 的整数，留空表示不校验。"
                >
                  <Input
                    :id="'model-dimensions-' + model.uiKey"
                    type="number"
                    :model-value="modelDimensionsText"
                    placeholder="例如：1536"
                    :disabled="saving"
                    @update:model-value="onDimensionsInput(model, $event)"
                  />
                  <p
                    v-if="modelDimensionsError"
                    role="alert"
                    class="text-[11px] leading-normal text-destructive break-all"
                  >{{ modelDimensionsError }}</p>
                </Field>
                <Field
                  v-if="model.type === 'chat'"
                  label="上下文窗口（token）"
                  :for="'model-context-' + model.uiKey"
                  hint="可选；1–10000000 的整数，留空表示未知。"
                >
                  <Input
                    :id="'model-context-' + model.uiKey"
                    type="number"
                    :model-value="modelContextText"
                    placeholder="例如：128000"
                    :disabled="saving"
                    @update:model-value="onContextInput(model, $event)"
                  />
                  <p
                    v-if="modelContextError"
                    role="alert"
                    class="text-[11px] leading-normal text-destructive break-all"
                  >{{ modelContextError }}</p>
                </Field>
                <Field
                  v-if="model.type === 'chat'"
                  label="思考语言"
                  :for="'model-reasoning-lang-' + model.uiKey"
                  hint="选择「优先中文」后会在提示中建议模型用中文思考，最终回复仍按人格与用户要求生成；留空不设（跟随模型）。"
                >
                  <Select
                    :id="'model-reasoning-lang-' + model.uiKey"
                    :model-value="modelReasoningLanguageValue(model)"
                    :disabled="saving || providerForModel(model)?.protocol !== 'openai-compatible'"
                    @update:model-value="setModelReasoningLanguage(model, $event)"
                  >
                    <option value="">跟随模型（不设）</option>
                    <option value="zh">优先中文（zh）</option>
                    <option
                      v-if="modelReasoningLanguageValue(model) && modelReasoningLanguageValue(model) !== 'zh'"
                      :value="modelReasoningLanguageValue(model)"
                    >
                      自定义（{{ modelReasoningLanguageValue(model) }}）
                    </option>
                  </Select>
                </Field>
                <Field
                  v-if="model.type === 'chat'"
                  label="思考强度 / 等级"
                  :for="'model-reasoning-effort-' + model.uiKey"
                  :hint="reasoningEffortNote(model)"
                >
                  <Select
                    :id="'model-reasoning-effort-' + model.uiKey"
                    :model-value="reasoningEffortValue(model)"
                    :disabled="saving || !!modelParamsError || providerForModel(model)?.protocol !== 'openai-compatible'"
                    @update:model-value="setModelReasoningEffort(model, $event)"
                  >
                    <option value="">默认（不指定）</option>
                    <option
                      v-for="item in reasoningEffortLevels(model)"
                      :key="item.value"
                      :value="item.value"
                    >
                      {{ item.label }}（{{ item.value }}）
                    </option>
                    <option v-if="reasoningEffortValue(model) === 'custom'" value="custom">
                      自定义（保留现有 JSON 参数）
                    </option>
                  </Select>
                </Field>
                <div
                  v-if="canProbeCompatibility(model)"
                  class="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3 md:col-span-2"
                >
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="min-w-0">
                      <p class="text-[13px] font-medium">思考字段兼容性（草稿）</p>
                      <p class="mt-0.5 break-all font-mono text-[11px] leading-normal text-muted-foreground">
                        {{ reasoningCompatibilitySummary(model.reasoning_compatibility) }}
                      </p>
                    </div>
                    <Button
                      v-if="normalizeReasoningCompatibility(model.reasoning_compatibility)"
                      variant="ghost"
                      size="sm"
                      class="text-destructive hover:text-destructive"
                      :disabled="saving"
                      @click="clearModelCompatibility(model)"
                    >清除已保存兼容性</Button>
                  </div>
                  <p class="text-[11px] leading-relaxed text-muted-foreground">
                    兼容性探测最多调用模型 4 次，会产生用量，只使用合成测试，不写入聊天；探测中可随时取消。验证通过后自动填入草稿，保存配置后生效。
                  </p>
                  <div class="flex items-center justify-between gap-4 border-t border-border/70 pt-2">
                    <div class="min-w-0">
                      <label
                        :for="'model-compat-fill-' + model.uiKey"
                        class="text-xs font-medium"
                      >缺失思考字段补空（实验性）</label>
                      <p class="text-[11px] leading-normal text-muted-foreground">
                        仅在接口未返回思考内容且工具续轮报错时考虑开启；保存配置后生效。
                      </p>
                    </div>
                    <Checkbox
                      :id="'model-compat-fill-' + model.uiKey"
                      :model-value="normalizeReasoningCompatibility(model.reasoning_compatibility)?.fill_missing === true"
                      :disabled="saving"
                      @update:model-value="setModelCompatFillMissing(model, $event)"
                    />
                  </div>
                </div>
                <div class="md:col-span-2">
                  <Field
                    label="模型参数（JSON）"
                    :for="'model-params-' + model.uiKey"
                    hint="可选；需为 JSON 对象，例如 {&quot;temperature&quot;: 0.7}。不能覆盖模型、消息、工具、认证或上下文窗口字段。"
                  >
                    <Textarea
                      :id="'model-params-' + model.uiKey"
                      :model-value="modelParamsText"
                      :rows="4"
                      :disabled="saving"
                      placeholder="{}"
                      class="font-mono text-xs"
                      @update:model-value="onParamsInput(model, $event)"
                    />
                    <Alert
                      v-if="modelParamsError"
                      tone="danger"
                      role="alert"
                      class="mt-2 break-all"
                    >{{ modelParamsError }}</Alert>
                  </Field>
                </div>
              </div>
            </template>
            <template v-else>
              <p class="break-all font-mono text-xs leading-relaxed text-muted-foreground">
                {{ model.model || "未填写模型标识" }}
              </p>
              <div
                class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] leading-normal tabular-nums text-muted-foreground"
              >
                <span v-if="model.dimensions != null">预期维度 {{ model.dimensions }}</span>
                <span v-if="model.context_window != null">
                  上下文 {{ model.context_window }} token
                </span>
                <span v-if="model.reasoning_language">
                  思考语言 {{ model.reasoning_language === 'zh' ? '优先中文' : model.reasoning_language }}
                </span>
                <span v-if="model.type === 'chat' && reasoningEffortValue(model)">
                  思考等级 {{ reasoningEffortValue(model) === 'custom' ? '自定义' : reasoningEffortValue(model) }}
                </span>
                <span
                  v-if="normalizeReasoningCompatibility(model.reasoning_compatibility)"
                  class="break-all font-mono"
                >
                  兼容：{{ reasoningCompatibilitySummary(model.reasoning_compatibility) }}
                </span>
                <span v-if="parameterCount(model)">参数 {{ parameterCount(model) }} 项</span>
                <span
                  v-if="model.dimensions == null && model.context_window == null && !model.reasoning_language && !normalizeReasoningCompatibility(model.reasoning_compatibility) && !parameterCount(model)"
                >
                  未设置附加参数
                </span>
              </div>
            </template>

            <Alert
              v-if="modelFormErrors[model.uiKey]"
              tone="danger"
              role="alert"
              class="break-all"
            >{{ modelFormErrors[model.uiKey] }}</Alert>
            <Alert
              v-if="model.configuration_error"
              tone="danger"
              role="alert"
              class="break-all"
            >{{ model.configuration_error }}</Alert>
            <Alert
              v-if="testResults[model.uiKey]"
              :tone="testResults[model.uiKey].ok ? 'success' : 'danger'"
              :role="testResults[model.uiKey].ok ? 'status' : 'alert'"
              class="break-all"
            >
              <span class="font-medium">{{ testResults[model.uiKey].message }}</span>
              <span
                v-if="typeof testResults[model.uiKey].latency_ms === 'number'"
                class="ml-2 tabular-nums"
              >耗时 {{ testResults[model.uiKey].latency_ms }} ms</span>
              <span
                v-if="typeof testResults[model.uiKey].dimensions === 'number'"
                class="ml-2 tabular-nums"
              >维度 {{ testResults[model.uiKey].dimensions }}</span>
            </Alert>
            <Alert v-if="compatRunning === model.uiKey" tone="info" role="status">
              <span class="flex flex-wrap items-center justify-between gap-2">
                <span>正在运行兼容性探测（最多调用模型 4 次，最多约 180 秒），期间请勿重复操作。</span>
                <Button variant="outline" size="sm" class="shrink-0" @click="cancelCompatibility">
                  <Icon name="alert" />取消检测
                </Button>
              </span>
            </Alert>
            <Alert
              v-if="compatResults[model.uiKey]"
              :tone="compatResults[model.uiKey].verified ? 'success' : 'danger'"
              :role="compatResults[model.uiKey].verified ? 'status' : 'alert'"
              class="break-all"
            >
              <span class="font-medium">{{ compatResults[model.uiKey].message }}</span>
              <span
                v-if="typeof compatResults[model.uiKey].requests === 'number'"
                class="ml-2 tabular-nums"
              >请求 {{ compatResults[model.uiKey].requests }} 次</span>
              <span
                v-if="typeof compatResults[model.uiKey].input_tokens === 'number' || typeof compatResults[model.uiKey].output_tokens === 'number'"
                class="ml-2 tabular-nums"
              >
                输入 {{ compatResults[model.uiKey].input_tokens ?? "—" }} / 输出
                {{ compatResults[model.uiKey].output_tokens ?? "—" }} tokens
              </span>
              <span
                v-if="!compatResults[model.uiKey].verified && compatResults[model.uiKey].stage"
                class="ml-2"
              >失败阶段：{{ stageLabel(compatResults[model.uiKey].stage) }}</span>
              <span
                v-if="compatResults[model.uiKey].response_field || compatResults[model.uiKey].request_field"
                class="mt-1 block font-mono text-[11px]"
              >
                读取 {{ compatResults[model.uiKey].response_field || "—" }} → 回传
                {{ compatResults[model.uiKey].request_field || "—" }}
              </span>
              <div
                v-if="compatResults[model.uiKey].verified && compatResults[model.uiKey].compatibility"
                class="mt-2 flex flex-wrap items-center gap-2"
              >
                <Badge v-if="compatResults[model.uiKey].applied" variant="success">
                  已写入当前草稿（待保存）
                </Badge>
                <Button
                  v-else
                  variant="outline"
                  size="sm"
                  :disabled="saving"
                  @click="applyCompatResult(model, compatResults[model.uiKey])"
                >应用探测结果</Button>
                <Button
                  v-if="normalizeReasoningCompatibility(model.reasoning_compatibility)"
                  variant="ghost"
                  size="sm"
                  :disabled="saving"
                  @click="clearModelCompatibility(model)"
                >清除已保存兼容性</Button>
              </div>
            </Alert>
            <ConfirmBar
              v-if="deleteModelKey === model.uiKey"
              :message="'确认删除模型「' + (model.name || model.id) + '」？用途绑定与人格覆盖中的引用会一并清空，保存配置后生效。'"
              confirm-label="确认删除"
              :busy="saving"
              @confirm="confirmDeleteModel(model)"
              @cancel="deleteModelKey = ''"
            />
          </CardContent>

          <CardFooter class="flex-wrap justify-between gap-2">
            <div
              v-if="editingModelKey === model.uiKey"
              class="flex flex-wrap items-center gap-2"
            >
              <Button
                variant="outline"
                size="sm"
                :disabled="saving || testingId !== '' || compatRunning !== ''"
                @click="probeDraft(model)"
              >
                <Icon name="spark" />{{ testingId === model.uiKey ? "测试中…" : "测试草稿" }}
              </Button>
              <Button
                v-if="canProbeCompatibility(model)"
                variant="outline"
                size="sm"
                :disabled="saving || compatRunning !== '' || testingId !== ''"
                title="可能需要较长时间（最多约 180 秒）"
                @click="probeCompatibility(model)"
              >
                <Icon name="sliders" />{{
                  compatRunning === model.uiKey ? "探测中…" : "兼容性探测"
                }}
              </Button>
            </div>
            <div v-else class="flex flex-wrap items-center gap-2">
              <Button
                v-if="isModelSavedUnchanged(model)"
                variant="outline"
                size="sm"
                :disabled="saving || testingId !== '' || compatRunning !== ''"
                @click="testSaved(model)"
              >
                <Icon name="spark" />{{ testingId === model.uiKey ? "测试中…" : "测试连接" }}
              </Button>
              <Button
                v-else
                variant="outline"
                size="sm"
                :disabled="saving || testingId !== '' || compatRunning !== ''"
                @click="probeDraft(model)"
              >
                <Icon name="spark" />{{ testingId === model.uiKey ? "测试中…" : "测试草稿" }}
              </Button>
              <Button
                v-if="canProbeCompatibility(model)"
                variant="outline"
                size="sm"
                :disabled="saving || compatRunning !== '' || testingId !== ''"
                title="可能需要较长时间（最多约 180 秒）"
                @click="probeCompatibility(model)"
              >
                <Icon name="sliders" />{{
                  compatRunning === model.uiKey ? "探测中…" : "兼容性探测"
                }}
              </Button>
            </div>
            <div class="flex shrink-0 items-center gap-2">
              <template v-if="editingModelKey === model.uiKey">
                <Button
                  variant="ghost"
                  size="sm"
                  :disabled="saving"
                  @click="cancelModelEdit(model)"
                >取消</Button>
                <Button size="sm" :disabled="saving" @click="finishModelEdit(model)">
                  <Icon name="check" />完成
                </Button>
              </template>
              <template v-else>
                <Button
                  variant="outline"
                  size="sm"
                  :disabled="saving"
                  @click="startModelEdit(model)"
                >
                  <Icon name="sliders" />编辑
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  class="text-destructive hover:text-destructive"
                  :disabled="saving"
                  @click="requestDeleteModel(model)"
                >删除</Button>
              </template>
            </div>
          </CardFooter>
        </Card>
      </div>

      <Card v-else>
        <CardContent class="flex flex-col items-center gap-2 py-12 text-center">
          <span class="grid size-11 place-items-center rounded-lg bg-muted text-muted-foreground">
            <Icon name="cube" class="size-5" />
          </span>
          <p class="text-sm font-semibold">
            {{ models.length ? "该连接下没有模型条目" : "还没有模型条目" }}
          </p>
          <p class="max-w-[40ch] text-xs leading-relaxed text-muted-foreground">
            {{
              !providers.length
                ? "请先在上方新增模型连接，再添加模型并测试连通性。"
                : models.length
                  ? "切换到「全部连接」查看其他模型，或为当前连接新增模型。"
                  : "添加模型后可以获取模型列表、测试连通性并探测兼容性。"
            }}
          </p>
          <Button
            v-if="models.length && modelFilter"
            variant="outline"
            size="sm"
            class="mt-1"
            @click="modelFilter = ''"
          >查看全部模型</Button>
          <Button
            v-else-if="providers.length"
            size="sm"
            class="mt-1"
            :disabled="saving || loading"
            @click="addModel"
          >
            <Icon name="plus" />新增模型
          </Button>
        </CardContent>
      </Card>
    </section>

    <div
      class="sticky bottom-0 z-10 mt-6 flex flex-wrap items-center justify-end gap-2 rounded-xl border border-border bg-card/95 px-4 py-3 backdrop-blur"
    >
      <div class="mr-auto flex min-w-0 flex-wrap items-center gap-2">
        <Badge v-if="dirty" variant="warning">有未保存改动</Badge>
        <span class="min-w-0 text-[11px] leading-normal text-muted-foreground">
          保存后新配置将用于下一次请求。
        </span>
      </div>
      <Button
        variant="outline"
        size="sm"
        :disabled="saving || loading || !dirty"
        @click="discard"
      >放弃改动</Button>
      <Button size="sm" :disabled="saving || loading || !dirty" @click="save">
        <Icon name="check" />{{ saving ? "保存中…" : "保存配置" }}
      </Button>
    </div>
  </template>
</template>
