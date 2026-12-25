<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import ConfirmBar from '@/components/ui/ConfirmBar.vue'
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
import {
  applyPersonaMutation,
  createPersonaSaveOutcome,
  createFailureAction,
  draftConfigRevisionFor,
  draftPromptRevisionFor,
  matchesPendingCreate,
  mergePersonaSavedFields,
  notePersonaConfigRead,
  notePersonaTargetApplied,
  pendingForSubmit,
  personaConfigReadSeq,
  personaListMeta,
  personaOutcomeOutdated,
  personaSaveKeptLatestList,
  personaSaveNeedsVerify,
  personaTargetSuperseded,
  personaVerifyBlocked,
  personaVerifyExhausted,
  sameCreateSubmission,
  startPersonaMutation,
  sharedPersonaApplyInFlight,
  sharedPersonaCreateDraft,
  sharedPersonaCreateOutcome,
  sharedPersonaDelete,
  sharedPersonaDrafts,
  sharedPersonaNotice,
  sharedPersonaSaveOutcomes,
  sharedPersonaSaveIntents,
  sharedPersonaSelection,
  sharedPersonaSubmitInFlight,
  type SharedPersonaSaveIntent,
  type PersonaCreatePending,
  type PersonaDraftState,
  type PersonaSaveOutcomeState,
} from '@/lib/persona-drafts'
import {
  availableTransferDirections,
  checkPersonaEditing,
  checkPersonaExportable,
  decodeTransferDownload,
  encodeTransferFile,
  markPersonaEditing,
  onlyPersonaAdded,
  personaTransferTab,
  pluginsForDirection,
  triggerDownload,
  validateImportDraft,
  type TransferPlugin,
  type TransferRecord,
} from '@/lib/persona-transfer'

const emit = defineEmits<{ (event: 'refresh'): void }>()

const config = ref<any>(null)
let configRequestSeq = 0
// 列表读取期间到达的保存回执：等这次读取落地后再按人格逐个应用。
const waitingSaveOutcomes = new Set<string>()


/** 应用较新的配置快照并使更早的读取响应失效，避免迟到响应覆盖刚创建后的列表与版本。 */
function applyConfigSnapshot(data: any) {
  configRequestSeq += 1
  config.value = data
  notePersonaConfigRead()
  // 快照已就绪：即使更早发出的列表请求随后返回（或失败），列表也不应停留在「正在读取」。
  loading.value = false
}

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
const deleteConfirm = ref(false)
const deleting = ref(false)
// 删除的进行中与最终结果放模块级共享：请求在切页后完成时，重新挂载的页面仍能锁住目标人格并接收成功或失败结果。
const deleteOutcome = reactive(sharedPersonaDelete)
const deletingTarget = computed(() => (deleteOutcome.status === 'pending' ? deleteOutcome.id : ''))
const targetDeleting = computed(() => deleting.value || (!!selectedId.value && deletingTarget.value === selectedId.value))
const error = ref('')
const notice = ref('')

// 新建人格表单与“创建中”状态共用模块级响应式对象：站内切页重建后仍保留输入，并能识别进行中的创建，避免重复提交。
// 换版（整页跳转）前用 sessionStorage 备份新建草稿，返回新版点「新建人格」仍能恢复；创建成功后清除备份。
const CREATE_DRAFT_STORAGE_KEY = 'whalelife.personaCreateDraft'
function readCreateDraftStorage() {
  try {
    const raw = window.sessionStorage.getItem(CREATE_DRAFT_STORAGE_KEY)
    if (!raw) return
    const data = JSON.parse(raw)
    if (!data || typeof data !== 'object') return
    const hasValue = String(data.name ?? '').trim() || String(data.model ?? '') || String(data.prompt ?? '').trim()
    if (!hasValue) return
    if (!sharedPersonaCreateDraft.name && !sharedPersonaCreateDraft.model && !sharedPersonaCreateDraft.prompt) {
      sharedPersonaCreateDraft.name = String(data.name ?? '')
      sharedPersonaCreateDraft.model = String(data.model ?? '')
      sharedPersonaCreateDraft.prompt = String(data.prompt ?? '')
    }
  } catch {
    // 存储不可用时退回模块级内存草稿
  }
}
readCreateDraftStorage()
const createDraft = reactive(sharedPersonaCreateDraft)
watch(
  () => [createDraft.name, createDraft.model, createDraft.prompt, createDraft.open] as const,
  ([name, model, prompt]) => {
    try {
      if (String(name).trim() || String(model) || String(prompt).trim()) {
        window.sessionStorage.setItem(CREATE_DRAFT_STORAGE_KEY, JSON.stringify({ name, model, prompt }))
      } else {
        window.sessionStorage.removeItem(CREATE_DRAFT_STORAGE_KEY)
      }
    } catch {
      // sessionStorage 配额不足时内存草稿仍在，换版前也会提示
    }
  },
  { deep: true },
)
// 创建成功的结果也放模块级共享：请求在切页后完成时，当前重新挂载的页面仍能同步列表、配置版本与选中项。
const createOutcome = reactive(sharedPersonaCreateOutcome)
let appliedOutcomeVersion = createOutcome.version
// 提示也放模块级共享：创建结果在切页后才到达时，返回本页仍能看到「上次创建已完成」等说明。
const sharedNotice = sharedPersonaNotice
function setNotice(text: string) {
  notice.value = text
  sharedNotice.text = text
}

function applyCreateOutcome() {
  error.value = ''
  if (createOutcome.config) applyConfigSnapshot(createOutcome.config)
  else void loadConfig()
  if (createOutcome.personaId) selectPersona(createOutcome.personaId)
  if (createOutcome.notice) setNotice(createOutcome.notice)
  emit('refresh')
}

watch(
  () => createOutcome.version,
  () => {
    if (createOutcome.version === appliedOutcomeVersion) return
    appliedOutcomeVersion = createOutcome.version
    applyCreateOutcome()
  },
)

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

// 列表已被其他窗口刷新、而当前表单仍是旧快照时提前提示差异；保存会命中 409 而不会覆盖别人。
const formOutdated = computed(() => {
  if (!selected.value || !promptReady.value) return false
  const listName = String(selected.value.name ?? '')
  const listModel = typeof selected.value.model === 'string' ? selected.value.model : ''
  return listName !== originalName.value || listModel !== originalModel.value
})

// 按人格保留未保存草稿：草稿表为模块级共享，站内切换页面后仍保留；切换编辑对象不丢输入，另一窗口仍能收到未保存提醒。
const personaDrafts = sharedPersonaDrafts
const draftIds = ref<Set<string>>(new Set())

function hasDraft(id: string) {
  return draftIds.value.has(id)
}

function refreshDraftIds() {
  draftIds.value = new Set(personaDrafts.keys())
}

function formIsDirty() {
  return (
    editName.value.trim() !== originalName.value.trim() ||
    editModel.value !== originalModel.value ||
    prompt.value !== originalPrompt.value
  )
}

// 把当前表单（属于 loadedPersonaId）同步进草稿表：有修改就记下并持有编辑锁，改回原样就释放。
function syncLoadedDraft() {
  const id = loadedPersonaId.value
  if (!id) return
  if (formIsDirty()) {
    const existing = personaDrafts.get(id)
    personaDrafts.set(id, {
      name: editName.value,
      model: editModel.value,
      prompt: prompt.value,
      originalName: originalName.value,
      originalModel: originalModel.value,
      originalPrompt: originalPrompt.value,
      // 基线版本只取首次形成草稿时的值，不随后续列表刷新或新建人格自动前移。
      promptRevision: draftPromptRevisionFor(existing, promptRevision.value),
      configRevision: draftConfigRevisionFor(existing, configRevision.value),
      dirty: true,
    })
    markPersonaEditing(id, true)
  } else if (personaDrafts.delete(id)) {
    markPersonaEditing(id, false)
  }
  refreshDraftIds()
}

function restoreDraft(id: string): boolean {
  const draft = personaDrafts.get(id)
  if (!draft) return false
  // 在途提交未回执时保留用户草稿自身名称/模型（否则「写入前暂扣」切回会把刚提交的新名称覆盖成服务端旧名）；
  // 防覆盖由在途期间锁住保存按钮 + 回执到达后的最新列表核对合并共同保证。
  editName.value = draft.name
  editModel.value = draft.model
  prompt.value = draft.prompt
  originalName.value = draft.originalName
  originalModel.value = draft.originalModel
  originalPrompt.value = draft.originalPrompt
  promptRevision.value = draft.promptRevision
  configRevision.value = draft.configRevision
  loadedPersonaId.value = id
  loadingPrompt.value = false
  return true
}

function discardDraft(id: string) {
  if (personaDrafts.delete(id)) {
    markPersonaEditing(id, false)
    refreshDraftIds()
  }
}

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
  const seq = ++configRequestSeq
  loading.value = true
  error.value = ''
  try {
    const data = await api<any>('/api/model-config')
    if (seq !== configRequestSeq) return
    config.value = data
    notePersonaConfigRead()
    const list = Array.isArray(data?.personas) ? data.personas : []
    if (!selectedId.value || !list.some((item: any) => item.id === selectedId.value)) {
      selectedId.value = data?.activePersona || list[0]?.id || ''
    }
  } catch (caught: any) {
    if (seq !== configRequestSeq) return
    error.value = String(caught?.message ?? '无法读取人格列表')
  } finally {
    if (seq === configRequestSeq) {
      loading.value = false
      // 保存回执在列表读取期间到达时先等待：读取结束后再用最新列表按人格逐个应用，避免旧回执/旧列表抢跑表单。
      if (waitingSaveOutcomes.size) {
        const ids = [...waitingSaveOutcomes]
        waitingSaveOutcomes.clear()
        for (const id of ids) {
          const pending = saveOutcomes[id]
          if (pending && pending.version && pending.version !== pending.applied) void applySaveOutcomeFor(pending)
        }
      }
    }
  }
}

let promptSeq = 0
let promptLoadingTarget = ''

async function loadPrompt(id: string) {
  if (!id) {
    promptSeq += 1
    clearPromptForm()
    loadingPrompt.value = false
    promptLoadingTarget = ''
    return
  }
  if (loadingPrompt.value && promptLoadingTarget === id) return
  const target = id
  // 该人格有未保存草稿：直接恢复草稿，不重新请求覆盖用户输入。
  if (restoreDraft(target)) {
    promptSeq += 1
    error.value = ''
    loadingPrompt.value = false
    promptLoadingTarget = ''
    return
  }
  const seq = ++promptSeq
  // 名称、模型与配置版本都取自同一次 config 快照；等待正文期间列表被刷新时，
  // 仍用同一快照保存，使后续保存以旧版本提交并由主干返回 409 冲突，绝不覆盖别人已保存的改名/模型。
  const snapshot = config.value
  const snapshotRevision = String(snapshot?.revision ?? '')
  const snapshotMeta = (Array.isArray(snapshot?.personas) ? snapshot.personas : []).find((item: any) => item.id === target)
  // 切换人格立即清空旧表单；读取完成前保存不可用。
  clearPromptForm()
  loadingPrompt.value = true
  promptLoadingTarget = target
  error.value = ''
  try {
    const data = await api<any>('/api/persona?id=' + encodeURIComponent(target))
    if (seq !== promptSeq || selectedId.value !== target) return
    if (typeof data?.id === 'string' && data.id !== target) return
    // 晚到结果不覆盖用户已开始编辑的表单（例如首次进入时重复发起的读取）。
    if (loadedPersonaId.value === target && formIsDirty()) return
    const nextName = String(snapshotMeta?.name ?? data?.name ?? target)
    const nextModel = typeof snapshotMeta?.model === 'string' ? snapshotMeta.model : ''
    const nextPrompt = String(data?.prompt ?? '')
    editName.value = nextName
    editModel.value = nextModel
    prompt.value = nextPrompt
    originalName.value = nextName
    originalModel.value = nextModel
    originalPrompt.value = nextPrompt
    promptRevision.value = String(data?.revision ?? '')
    configRevision.value = snapshotRevision
    loadedPersonaId.value = target
  } catch (caught: any) {
    if (seq !== promptSeq || selectedId.value !== target) return
    // 读取失败时保持空表单，不能拿上一个人格的正文去保存。
    clearPromptForm()
    error.value = String(caught?.message ?? '无法读取人格正文')
  } finally {
    if (seq === promptSeq) {
      loadingPrompt.value = false
      if (promptLoadingTarget === target) promptLoadingTarget = ''
    }
  }
}

function selectPersona(id: string) {
  // 切换编辑对象时清掉上一条提示；创建结果随后会用 setNotice 重新写上。
  notice.value = ''
  sharedNotice.text = ''
  selectedId.value = id
  sharedPersonaSelection.id = id
}

watch(selectedId, (id, previousId) => {
  // 先把上一个人格的未保存修改收进草稿表（同时保持编辑锁），再切换。
  if (previousId && previousId !== id) syncLoadedDraft()
  reloadConfirm.value = false
  deleteConfirm.value = false
  void loadPrompt(id)
})

watch([editName, editModel, prompt, loadedPersonaId], () => {
  syncLoadedDraft()
})

async function reloadSelected() {
  if (dirty.value || personaDrafts.has(selectedId.value)) {
    reloadConfirm.value = true
    return
  }
  await performReload()
}

const reloadConfirm = ref(false)

async function performReload() {
  reloadConfirm.value = false
  discardDraft(selectedId.value)
  // 明确放弃后立刻清空旧表单：若先切页、后收到列表响应，卸载时的 syncLoadedDraft 不能把已放弃的输入写回草稿表。
  clearPromptForm()
  await loadConfig()
  await loadPrompt(selectedId.value)
  // 重新读取后若还有未核对完的保存回执（之前核对失败），顺手再核对一次。
  for (const outcome of Object.values(saveOutcomes)) {
    if (outcome.version && outcome.version !== outcome.applied) await applySaveOutcomeFor(outcome, true)
  }
}

// 保存回执按人格分开：保存甲只更新甲的回执，乙尚未完成的核对、锁与回执保持不动（P9/P10）。
const saveOutcomes = reactive(sharedPersonaSaveOutcomes)
// 在途保存（POST 已发出、响应未返回）跨组件卸载保留；用版本号触发按钮锁定状态刷新。
const submitInflightTick = ref(0)
function bumpSubmitInflightTick() {
  submitInflightTick.value += 1
}
let globalSubmitToken = 0
// 当前选中人格有未收到响应的在途保存时，锁住保存提交按钮（正文仍可正常补写，不丢草稿）。
const saveSubmitInFlightLocked = computed(() => {
  void submitInflightTick.value
  return !!saveOutcomes[selectedId.value]?.inflightSubmit || sharedPersonaSubmitInFlight.has(selectedId.value)
})

/**
 * 把某人格的表单/草稿名称与模型对齐到最新服务端列表（防止在途/迟到旧值覆盖另一窗口确认的值），
 * 只保留用户补写的正文 prompt。
 */
function syncDraftMetaFromServer(id: string, meta: { name: string; model: string }) {
  const draft = personaDrafts.get(id)
  if (draft) {
    draft.name = meta.name
    draft.model = meta.model
    draft.originalName = meta.name
    draft.originalModel = meta.model
    refreshDraftIds()
  }
  if (loadedPersonaId.value === id && selectedId.value === id) {
    editName.value = meta.name
    editModel.value = meta.model
    originalName.value = meta.name
    originalModel.value = meta.model
  }
}
function saveOutcomeFor(id: string): PersonaSaveOutcomeState {
  let outcome = saveOutcomes[id]
  if (!outcome) {
    outcome = createPersonaSaveOutcome()
    outcome.id = id
    saveOutcomes[id] = outcome
  }
  return outcome
}
// 保存回执正在向服务端核对最新配置：该人格暂时不能保存，避免拿写入前的名称/模型覆盖别处的修改。
const saveVerifyPending = computed(() => personaVerifyBlocked(saveOutcomes[selectedId.value]))
// 自动核对重试已耗尽：保存按钮恢复可点，但保存前会先重试核对，保留草稿。
const saveVerifyExhausted = computed(() => personaVerifyExhausted(saveOutcomes[selectedId.value]))

/**
 * 应用保存成功结果：列表快照、当前聊天人格标记、提示与草稿基线都以服务端结果为准。
 * 用户在保存等待期间（或切页重建后的表单里）补写的新输入保留，并以本次结果为新的基线。
 * skipConfig：结果在页面卸载期间到达、挂载时已重新读取列表时为 true，不再用旧回执的快照覆盖较新的读取结果。
 */
/**
 * 把本次保存结果当作该人格的草稿/表单新基线（不触碰列表、当前标记与提示）。
 * 旧回执被判定过期而整段跳过时也要执行：这次保存确实写入了磁盘，
 * 补写必须能基于保存后的正文版本继续提交，否则会出现已保存却被 409 拒绝的情况。
 * 若期间有别的窗口真实改过正文，磁盘版本已不同，保存仍会按冲突被拒绝。
 */
function reconcileSavedBaseline(outcome: PersonaSaveOutcomeState) {
  const id = outcome.id
  const submitted = outcome.submitted
  const saved = outcome.persona
  if (!id || !submitted) return
  const savedName = saved ? String(saved.name ?? submitted.name) : submitted.name
  const savedModel = saved
    ? (typeof saved.model === 'string' ? saved.model : '')
    : (submitted.model ?? '')
  const savedPrompt = saved ? String(saved.prompt ?? submitted.prompt) : submitted.prompt
  const savedRevision = saved ? String(saved.revision ?? '') : ''
  // 旧回执的名称/模型可能已过期：名称/模型基线以当前列表最新值为准，
  // 避免下一次只补写正文时把旧回执的名称/模型写回磁盘。
  const meta = personas.value.find((item: any) => item.id === id)
  // 人格存在但未指定专属模型（列表不带 model）时按跟随默认（空串）处理，不能沿用旧回执的模型值。
  const latestMeta = personaListMeta(meta, { name: savedName, model: savedModel })
  const currentName = latestMeta.name
  const currentModel = latestMeta.model
  const draft = personaDrafts.get(id)
  const draftIsNewer =
    !!draft &&
    (draft.name.trim() !== submitted.name ||
      (draft.model || null) !== submitted.model ||
      draft.prompt !== submitted.prompt)
  if (draftIsNewer) {
    // 草稿同样按字段合并：未再编辑的名称/模型跟随最新列表，保留真正补写的正文。
    const mergedDraft = mergePersonaSavedFields(
      { name: draft.name, model: draft.model, prompt: draft.prompt },
      submitted,
      { name: savedName, model: savedModel, prompt: savedPrompt },
      { name: currentName, model: currentModel, prompt: savedPrompt },
      !!meta,
    )
    draft.name = mergedDraft.name
    draft.model = mergedDraft.model
    draft.prompt = mergedDraft.prompt
    draft.originalPrompt = savedPrompt
    if (savedRevision) draft.promptRevision = savedRevision
    if (meta) {
      draft.originalName = currentName
      draft.originalModel = currentModel
    }
    // 不把本次旧回执对应的配置版本套到当前基线：配置可能已被别的窗口推进，
    // 留着原版本让保存前的核对按最新名称/模型/正文决定能否只合并正文，否则返回 409 保留草稿。
    refreshDraftIds()
  } else if (draft) {
    discardDraft(id)
  }
  if (selectedId.value !== id || loadedPersonaId.value !== id) return
  if (meta) {
    const merged = mergePersonaSavedFields(
      { name: editName.value, model: editModel.value, prompt: prompt.value },
      submitted,
      { name: savedName, model: savedModel, prompt: savedPrompt },
      { name: currentName, model: currentModel, prompt: savedPrompt },
      true,
    )
    editName.value = merged.name
    editModel.value = merged.model
    prompt.value = merged.prompt
    originalName.value = currentName
    originalModel.value = currentModel
  }
  originalPrompt.value = savedPrompt
  if (savedRevision) promptRevision.value = savedRevision
  // configRevision 保持原值，不能把旧回执的字段配上较新的配置版本。
  if (formIsDirty()) syncLoadedDraft()
}

/** 保存/启用成功后按「当前真正的聊天人格」给出提示：别处已切换时不能还说已启用本次提交的人格。 */
function setSaveNotice(outcome: PersonaSaveOutcomeState, savedName: string) {
  const activeId = String(config.value?.activePersona ?? '')
  const confirmed = personas.value.find((item: any) => item.id === activeId)
  const confirmedName = String(confirmed?.name ?? '')
  if (outcome.activate && activeId && activeId === outcome.id && confirmedName) {
    setNotice('已保存并启用「' + (confirmedName || savedName) + '」，继续使用当前会话。')
    return
  }
  if (confirmedName) setNotice('人格已保存，当前聊天人格为「' + confirmedName + '」')
  else setNotice(outcome.notice || '人格已保存。')
}

let applyAlive = true
const verifyRetries = new Map<string, { timer: ReturnType<typeof setTimeout> | null; count: number }>()

function clearVerifyRetry(id = '') {
  if (id) {
    const entry = verifyRetries.get(id)
    if (entry?.timer) clearTimeout(entry.timer)
    verifyRetries.delete(id)
    return
  }
  for (const entry of verifyRetries.values()) if (entry.timer) clearTimeout(entry.timer)
  verifyRetries.clear()
}

function scheduleVerifyRetry(outcome: PersonaSaveOutcomeState, version: number) {
  if (!applyAlive) return
  const id = outcome.id
  const entry = verifyRetries.get(id) ?? { timer: null, count: 0 }
  if (entry.timer) clearTimeout(entry.timer)
  entry.count += 1
  if (entry.count > 6) {
    entry.timer = null
    verifyRetries.set(id, entry)
    // 自动重试耗尽：解除保存锁定但保留草稿；核对仍需完成（保存前会先重试，或手动点「重试核对」）。
    outcome.exhausted = true
    outcome.verifying = 0
    setNotice('人格已保存，但未能核对最新配置。未保存的补写仍保留：可点击「重试核对」或直接「保存」先核对再提交；整页刷新会丢失未保存的补写。')
    return
  }
  entry.timer = setTimeout(() => {
    entry.timer = null
    if (!applyAlive || outcome.version !== version || outcome.applied === version) return
    void applySaveOutcomeFor(outcome, true)
  }, 300 * entry.count)
  verifyRetries.set(id, entry)
}

/**
 * 应用该人格的一份保存回执：先判断是否已被更晚的操作/结果取代（只需最新列表即可定案）；
 * 若提交后重读过列表而版本与回执不同，先向服务端核对最新配置（核对期间若本页又读到更新的配置则重新核对，
 * 避免把较新的配置改回旧值），确认后才更新列表、表单、草稿基线与提示。
 * 核对期间该人格的保存被锁住；核对失败时不套用旧快照，保持锁定并稍后重试，重试耗尽后允许保存但先重试核对。
 */
async function runSaveOutcomeApply(outcome: PersonaSaveOutcomeState, version: number, skipConfig: boolean): Promise<void> {
  const id = outcome.id
  const submitted = outcome.submitted
  const saved = outcome.persona
  // 已有更晚发起的操作结果先被应用（配置版本可能因内容回到原值而相同）：旧回执不得覆盖较新的列表与当前标记。
  if (!applyPersonaMutation(outcome.seq)) {
    if (!personaTargetSuperseded(id, outcome.seq)) reconcileSavedBaseline(outcome)
    outcome.applied = version
    outcome.verifying = 0
    outcome.exhausted = false
    return
  }
  // 结果晚于后续成功操作才到达（如启用回执之后又保存/启用/删除了别人格）：旧回执不再覆盖较新的列表与当前标记，
  // 只按最新列表推进该人格的名称/模型基线（把真正补写的正文与最新名称、模型合并）。
  if (
    personaOutcomeOutdated(
      outcome.configRevisionBefore,
      String(outcome.config?.revision ?? ''),
      String(config.value?.revision ?? ''),
    )
  ) {
    if (!personaTargetSuperseded(id, outcome.seq)) reconcileSavedBaseline(outcome)
    outcome.applied = version
    outcome.verifying = 0
    outcome.exhausted = false
    return
  }
  const nextConfigRevision = String(outcome.config?.revision ?? '')
  // 保存等待期间（含切页重建后）重新读取过配置：模块级读取代号避免重建后局部计数复位。
  const keptList = personaSaveKeptLatestList({
    skipConfig,
    reading: loading.value,
    readAtSubmit: outcome.configReadAtSubmit,
    readNow: personaConfigReadSeq(),
  })
  const needsVerify = personaSaveNeedsVerify({
    keptList,
    hasOutcomeConfig: !!outcome.config,
    currentRevision: String(config.value?.revision ?? ''),
    outcomeRevision: nextConfigRevision,
  })
  if (needsVerify) {
    // 核对完成前表单/草稿可能还带着写入前的名称与模型：先锁住该人格的保存，再读取最新配置。
    outcome.verifying = version
    outcome.exhausted = false
    let latest: any = null
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const readsBefore = personaConfigReadSeq()
      try {
        latest = await api<any>('/api/model-config')
      } catch (caught: any) {
        if (!applyAlive || outcome.version !== version || outcome.applied === version) return
        outcome.verifyError = String(caught?.message ?? '无法读取最新配置')
        setNotice('人格已保存，但暂时无法核对最新配置，正在重试…')
        scheduleVerifyRetry(outcome, version)
        return
      }
      if (!applyAlive || outcome.version !== version || outcome.applied === version) return
      if (!latest || typeof latest !== 'object') {
        outcome.verifyError = '无法读取最新配置'
        setNotice('人格已保存，但暂时无法核对最新配置，正在重试…')
        scheduleVerifyRetry(outcome, version)
        return
      }
      // 核对期间别的保存/读取已更新了本页配置：这份读取可能更早，重新核对一次，避免把较新的配置改回旧值。
      if (personaConfigReadSeq() === readsBefore) break
      latest = null
    }
    if (!latest) {
      outcome.verifyError = '配置在核对期间多次更新'
      setNotice('人格已保存，但暂时无法核对最新配置，正在重试…')
      scheduleVerifyRetry(outcome, version)
      return
    }
    clearVerifyRetry(id)
    outcome.verifyError = ''
    outcome.verifying = 0
    outcome.exhausted = false
    if (String(latest?.revision ?? '') !== String(config.value?.revision ?? '')) applyConfigSnapshot(latest)
  } else {
    outcome.verifying = 0
    outcome.exhausted = false
    if (!keptList) {
      if (outcome.config) applyConfigSnapshot(outcome.config)
      else void loadConfig()
    } else if (!config.value) {
      void loadConfig()
    }
  }
  const savedRevision = saved ? String(saved.revision ?? '') : ''
  const savedName = saved ? String(saved.name ?? submitted?.name ?? '') : (submitted?.name ?? '')
  const savedModel = saved ? (typeof saved.model === 'string' ? saved.model : '') : (submitted?.model ?? '')
  const savedPrompt = saved ? String(saved.prompt ?? submitted?.prompt ?? '') : (submitted?.prompt ?? '')
  notePersonaTargetApplied(id, outcome.seq)
  const freshRevision = String(config.value?.revision ?? '')
  if (keptList) {
    // 列表已是最新（含重读确认）：按实际当前聊天人格给出提示，不再重复确认读取。
    setSaveNotice(outcome, savedName)
  } else if (outcome.notice) {
    setNotice(outcome.notice)
  }
  // 最新列表里读到的人格：旧回执的名称/模型可能已被别处恢复或改名，不能拿来回填表单。
  const freshMeta = keptList ? personas.value.find((item: any) => item.id === id) : null
  const fresh = personaListMeta(freshMeta, { name: savedName, model: savedModel })
  const targetName = fresh.name
  const targetModel = fresh.model
  // 已读到较新列表且该人格仍在其中：配置版本以最新读取为准；未改动的名称/模型也用最新列表值作基线。
  const formConfigRevision = keptList ? (freshMeta ? freshRevision : '') : nextConfigRevision
  if (submitted) {
    const draft = personaDrafts.get(id)
    const draftIsNewer =
      !!draft &&
      (draft.name.trim() !== submitted.name ||
        (draft.model || null) !== submitted.model ||
        draft.prompt !== submitted.prompt)
    if (draftIsNewer) {
      // 保存后又补写了：草稿按字段与最新列表合并（未再编辑的名称/模型跟随服务端，保留补写正文），
      // 不能把提交时的旧名称/模型留在草稿里，否则下一次保存会把它们写回磁盘。
      const mergedDraft = mergePersonaSavedFields(
        { name: draft.name, model: draft.model, prompt: draft.prompt },
        submitted,
        { name: savedName, model: savedModel, prompt: savedPrompt },
        { name: targetName, model: targetModel, prompt: savedPrompt },
        keptList,
      )
      draft.name = mergedDraft.name
      draft.model = mergedDraft.model
      draft.prompt = mergedDraft.prompt
      draft.originalName = targetName
      draft.originalModel = targetModel
      draft.originalPrompt = savedPrompt
      if (savedRevision) draft.promptRevision = savedRevision
      if (formConfigRevision) draft.configRevision = formConfigRevision
      refreshDraftIds()
    } else if (draft) {
      discardDraft(id)
    }
    const editingSaved = selectedId.value === id && loadedPersonaId.value === id
    if (editingSaved) {
      const merged = mergePersonaSavedFields(
        { name: editName.value, model: editModel.value, prompt: prompt.value },
        submitted,
        { name: savedName, model: savedModel, prompt: savedPrompt },
        { name: targetName, model: targetModel, prompt: savedPrompt },
        keptList,
      )
      const formNewer =
        merged.name.trim() !== targetName ||
        (merged.model || null) !== (targetModel || null) ||
        merged.prompt !== savedPrompt
      editName.value = merged.name
      editModel.value = merged.model
      prompt.value = merged.prompt
      originalName.value = targetName
      originalModel.value = targetModel
      originalPrompt.value = savedPrompt
      if (savedRevision) promptRevision.value = savedRevision
      if (formConfigRevision) configRevision.value = formConfigRevision
      if (formNewer) {
        // 保存等待期间（或切页重建后）又补写/改名：保留输入，基线推进到最新服务端值。
        syncLoadedDraft()
      } else if (personaDrafts.has(id) && !formIsDirty()) {
        // 重建后恢复的旧草稿就是已提交值：回执到达后按最新列表落定并清掉，避免下次保存带回旧名称/模型。
        discardDraft(id)
      }
    }
  }
  outcome.applied = version
  outcome.verifying = 0
  outcome.exhausted = false
  emit('refresh')
}

async function applySaveOutcomeFor(outcome: PersonaSaveOutcomeState, skipConfig = false) {
  if (!applyAlive) return
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const version = outcome.version
    if (!version || version === outcome.applied) return
    // 列表正在重新读取：等这次读取落地后再应用，避免把旧回执或旧列表写进表单/草稿。
    if (!skipConfig && loading.value) {
      waitingSaveOutcomes.add(outcome.id)
      return
    }
    waitingSaveOutcomes.delete(outcome.id)
    const inflight = sharedPersonaApplyInFlight.get(outcome.id)
    if (inflight && inflight.version === version) {
      // 上一次应用（可能来自已卸载的页面实例）还在核对：等它结束后由本实例接着核对。
      await inflight.promise
      if (!applyAlive) return
      skipConfig = true
      continue
    }
    let run: Promise<void>
    run = runSaveOutcomeApply(outcome, version, skipConfig).finally(() => {
      if (sharedPersonaApplyInFlight.get(outcome.id)?.promise === run) sharedPersonaApplyInFlight.delete(outcome.id)
    })
    sharedPersonaApplyInFlight.set(outcome.id, { version, promise: run })
    try {
      await run
    } catch {
      // 状态未落定：保持待核对，稍后由重试或重新挂载继续。
    }
    return
  }
}

/**
 * 本次点「保存」产生的核对+提交意图：完全在模块级执行（不依赖任何组件实例是否挂载），
 * 核对请求成功后才发出这一次原目标 POST（共 1 次写入），并使用核对读取到的最新服务端名称/模型；
 * 核对失败则保留草稿并明确提示本次尚未提交。单独点「重试核对」不走此函数。
 */
async function executeIntentAfterVerify(id: string, intent: SharedPersonaSaveIntent, outcome: PersonaSaveOutcomeState) {
  let latest: any = null
  try {
    latest = await api<any>('/api/model-config')
  } catch {
    latest = null
  }
  // 若用户期间又点了新的保存/重试，以最新意图为准，丢弃旧意图的后续动作
  if (sharedPersonaSaveIntents.get(id) !== intent) return
  if (!latest || typeof latest !== 'object') {
    sharedPersonaSaveIntents.delete(id)
    outcome.verifying = 0
    outcome.exhausted = true
    outcome.verifyError = '无法读取最新配置'
    sharedPersonaNotice.text = '本次修改尚未提交：暂时无法核对最新配置，已保留补写内容；请恢复网络后再次点击「保存」。'
    notifyPersonasRefresh()
    return
  }
  sharedPersonaSaveIntents.delete(id)
  // 核对到的最新列表已确认：推进该人格的核对状态（不触发旧回执的旧提示）
  outcome.applied = outcome.version || outcome.applied
  outcome.verifying = 0
  outcome.exhausted = false
  outcome.verifyError = ''
  clearVerifyRetry(id)
  await runIntentPost(id, intent, latest)
}

function notifyPersonasRefresh() {
  saveIntentVersion.value += 1
}
const saveIntentVersion = ref(0)

async function runIntentPost(id: string, intent: SharedPersonaSaveIntent, latestConfig: any) {
  try {
    const meta = (Array.isArray(latestConfig?.personas) ? latestConfig.personas : []).find(
      (item: any) => item?.id === id,
    )
    if (!meta || !latestConfig?.revision) throw new Error('未能在最新配置中找到该人格')
    const detail = await api<any>('/api/persona?id=' + encodeURIComponent(id))
    const seq = startPersonaMutation()
    const result = await post<any>('/api/persona/config', {
      id,
      name: String(meta.name ?? ''),
      model: typeof meta.model === 'string' && meta.model ? meta.model : null,
      prompt: intent.prompt,
      revision: String(detail?.revision ?? ''),
      configRevision: String(latestConfig.revision),
      activate: intent.activate,
    })
    notePersonaTargetApplied(id, seq)
    const savedName = String(result?.persona?.name ?? meta.name ?? '')
    const activeId = String(result?.config?.activePersona ?? latestConfig.activePersona ?? '')
    const activeName = activeId === id ? savedName : String(
      (result?.config?.personas || latestConfig.personas || []).find((p: any) => p.id === activeId)?.name ?? '',
    )
    const text = intent.activate && activeId === id
      ? '已保存并启用「' + savedName + '」，继续使用当前会话。'
      : activeName
        ? '人格已保存，当前聊天人格为「' + activeName + '」'
        : '人格配置已保存。'
    sharedPersonaNotice.text = text
    // 已提交的正文与草稿合并：若用户期间没有继续补写新正文，清掉已落盘草稿，保留最新名称/模型基线。
    const draft = sharedPersonaDrafts.get(id)
    if (draft && draft.prompt === intent.prompt) sharedPersonaDrafts.delete(id)
    const outcome = saveOutcomeFor(id)
    clearVerifyRetry(id)
    outcome.seq = seq
    outcome.id = id
    outcome.config = result?.config ?? null
    outcome.persona = result?.persona ?? null
    outcome.submitted = { name: String(meta.name ?? ''), model: meta.model || null, prompt: intent.prompt }
    outcome.configRevisionBefore = String(latestConfig.revision)
    outcome.configReadAtSubmit = personaConfigReadSeq()
    outcome.activate = intent.activate
    outcome.notice = text
    outcome.verifyError = ''
    outcome.exhausted = false
    outcome.verifying = 0
    outcome.version += 1
    outcome.applied = outcome.version
    bumpSubmitInflightTick()
    notifyPersonasRefresh()
  } catch (err: any) {
    sharedPersonaNotice.text = '本次修改尚未提交：' + String(err?.message ?? '保存失败') + '。已保留当前补写内容，请再次点击「保存」。'
    notifyPersonasRefresh()
  }
}

watch(saveIntentVersion, () => {
  // 切页重建的页面收到模块级意图提交结果时，同步提示并刷新列表
  if (sharedPersonaNotice.text) notice.value = sharedPersonaNotice.text
  void loadConfig()
  for (const outcome of Object.values(saveOutcomes)) {
    if (outcome.version && outcome.version !== outcome.applied) void applySaveOutcomeFor(outcome)
  }
})

/** 重试核对已保存但尚未核对完的回执：保留草稿与表单输入，不要求放弃修改。 */
function retryVerifySave() {
  const outcome = saveOutcomes[selectedId.value]
  if (!outcome || saving.value) return
  if (!outcome.version || outcome.version === outcome.applied) return
  // 单独点「重试核对」只核对不自动保存；若之前存在未完成的保存意图，也先取消意图只核对（S6）
  sharedPersonaSaveIntents.delete(outcome.id)
  clearVerifyRetry(outcome.id)
  outcome.exhausted = false
  outcome.verifyError = ''
  outcome.verifying = outcome.version
  setNotice('正在核对最新人格配置…')
  void applySaveOutcomeFor(outcome)
}


// 任一页面实例写入新回执（可能来自已卸载的旧实例）时，当前挂载的实例接手应用；按人格各自处理。
watch(
  () => Object.values(saveOutcomes).map((outcome) => outcome.version).join(','),
  () => {
    if (!applyAlive) return
    for (const outcome of Object.values(saveOutcomes)) {
      if (!outcome.version || outcome.version === outcome.applied) continue
      void applySaveOutcomeFor(outcome)
    }
  },
)

async function saveSelected(activate: boolean) {
  if (!selected.value || !config.value || saving.value || !promptReady.value || targetDeleting.value) return
  const targetId = selectedId.value
  const pendingOutcome = saveOutcomes[targetId]
  if (saveSubmitInFlightLocked.value || sharedPersonaSubmitInFlight.has(targetId)) {
    setNotice('上一笔保存结果尚未确认，已保留当前输入；收到回执核对完成后可继续保存。')
    return
  }
  if (personaVerifyBlocked(pendingOutcome)) {
    error.value = '正在核对刚保存的人格配置，请稍候再保存。'
    return
  }
  if (personaVerifyExhausted(pendingOutcome) && pendingOutcome) {
    // 必修 2（S1–S5）：把「先核对再提交」绑定为这一次操作的意图（模块级保存）。
    // 用户随后切人格或切去设置页时，核对完成仍会完成这一次原目标提交（POST 1 次）；
    // 若核对最终未能完成，明确提示「本次尚未提交」并保留草稿，不用上一次成功回执报成功。
    const intent: SharedPersonaSaveIntent = {
      token: ++globalSubmitToken,
      prompt: prompt.value,
      activate,
      draftName: editName.value,
      draftModel: editModel.value,
    }
    sharedPersonaSaveIntents.set(targetId, intent)
    error.value = ''
    clearVerifyRetry(targetId)
    pendingOutcome.exhausted = false
    pendingOutcome.verifyError = ''
    pendingOutcome.verifying = pendingOutcome.version
    setNotice('正在核对最新配置后保存…')
    void executeIntentAfterVerify(targetId, intent, pendingOutcome)
    return
  }
  // 网络中断/迟到保存恢复后兜底：若当前选中项服务端列表的 name/model 已与表单草稿快照不同，
  // 且当前表单名称/模型等于刚提交的在途快照（说明只补写了正文，没有重新改名称模型），提交时以最新列表名称为准。
  let submitNameOverride: string | undefined
  let submitModelOverride: string | null | undefined
  const lastInflight = saveOutcomes[targetId]?.lastInflightSnapshot
  const listMetaNow = personas.value.find((item: any) => item.id === targetId)
  if (lastInflight && listMetaNow) {
    const formMatchesSnapshot =
      editName.value.trim() === lastInflight.name && (editModel.value || '') === (lastInflight.model ?? '')
    const serverDiffersFromSnapshot =
      String(listMetaNow.name ?? '') !== lastInflight.name ||
      (typeof listMetaNow.model === 'string' ? listMetaNow.model : '') !== (lastInflight.model ?? '')
    if (formMatchesSnapshot && serverDiffersFromSnapshot) {
      submitNameOverride = String(listMetaNow.name ?? editName.value)
      submitModelOverride = typeof listMetaNow.model === 'string' && listMetaNow.model ? listMetaNow.model : null
      editName.value = submitNameOverride
      editModel.value = submitModelOverride ?? ''
    }
  }
  const trimmedName = (submitNameOverride ?? editName.value).trim()
  if (!trimmedName) {
    error.value = '请填写人格名称。'
    return
  }
  const seq = startPersonaMutation()
  saving.value = true
  error.value = ''
  setNotice('')
  const configRevisionBefore = configRevision.value
  // 记下提交时的模块级配置读取代号：切页重建后局部计数会复位，等待期间若重新读过列表，回执里的旧快照不能直接拿来用。
  const configReadAtSubmit = personaConfigReadSeq()
  // 记下这次真正提交的内容：回执到达时用它判断表单/草稿是否又被补写。
  const submitted = {
    name: trimmedName,
    model: editModel.value || null,
    prompt: prompt.value,
  }
  submitted.name = trimmedName
  submitted.model = submitModelOverride !== undefined ? submitModelOverride : (editModel.value || null)
  const submittedModel = submitted.model
  const submittedPrompt = submitted.prompt
  // 冲突核对基线：编辑前载入的正文/名称/模型。磁盘仍与基线一致，说明只是整份配置版本被别处推进。
  const baselineName = originalName.value.trim()
  const baselineModel = originalModel.value || null
  const baselinePrompt = originalPrompt.value
  let promptRev = promptRevision.value
  let cfgRev = configRevision.value
  const inflightToken = ++globalSubmitToken
  const inflightRecord = { token: inflightToken, name: trimmedName, model: submittedModel, prompt: submittedPrompt, activate, startedAt: Date.now() }
  sharedPersonaSubmitInFlight.set(targetId, inflightRecord)
  const outRef = saveOutcomeFor(targetId)
  outRef.inflightSubmit = { ...inflightRecord, seq, configRevision: cfgRev }
  ;(outRef as any).lastInflightSnapshot = { name: trimmedName, model: submittedModel }
  bumpSubmitInflightTick()
  const send = () =>
    post<any>('/api/persona/config', {
      id: targetId,
      name: trimmedName,
      model: submittedModel,
      prompt: submittedPrompt,
      revision: promptRev,
      configRevision: cfgRev,
      activate,
    })
  try {
    // 提交前核对一次配置版本：整份配置可能被别处推进（如另一窗口启用别人格），而该人格的正文/名称/模型
    // 仍是编辑前的基线。此时直接带上最新版本，避免正常补写被误判成 409；磁盘内容已被改过则保持旧版本触发冲突。
    try {
      const latestConfig = await api<any>('/api/model-config')
      if (latestConfig?.revision && latestConfig.revision !== cfgRev) {
        const meta = (Array.isArray(latestConfig.personas) ? latestConfig.personas : []).find(
          (item: any) => item?.id === targetId,
        )
        const metaSame =
          !!meta &&
          String(meta.name ?? '') === baselineName &&
          (typeof meta.model === 'string' ? meta.model : '') === (baselineModel ?? '')
        if (metaSame) {
          const latestPersona = await api<any>('/api/persona?id=' + encodeURIComponent(targetId))
          if (String(latestPersona?.prompt ?? '') === baselinePrompt && latestPersona?.revision) {
            cfgRev = String(latestConfig.revision)
            promptRev = String(latestPersona.revision)
            if (selectedId.value === targetId && loadedPersonaId.value === targetId) {
              configRevision.value = cfgRev
              promptRevision.value = promptRev
            }
          }
        }
      }
    } catch {
      // 核对失败不影响正常提交，仍按原版本发送，由主干决定是否冲突。
    }
    let result: any
    try {
      result = await send()
    } catch (first: any) {
      if (first?.status !== 409) throw first
      // 409 可能只是整份配置的版本被别处推进（例如另一窗口启用了别人格），而该人格的正文与名称/模型
      // 仍是我们编辑前的基线：这不是真正的正文冲突，用最新版本重试一次；若磁盘内容已被改过则保持 409。
      const latestConfig = await api<any>('/api/model-config')
      const latestPersona = await api<any>('/api/persona?id=' + encodeURIComponent(targetId))
      const meta = (Array.isArray(latestConfig?.personas) ? latestConfig.personas : []).find(
        (item: any) => item?.id === targetId,
      )
      const sameContent =
        String(latestPersona?.prompt ?? '') === baselinePrompt &&
        !!meta &&
        String(meta.name ?? '') === baselineName &&
        (typeof meta.model === 'string' ? meta.model : '') === (baselineModel ?? '')
      if (!sameContent || !latestConfig?.revision || !latestPersona?.revision) throw first
      cfgRev = String(latestConfig.revision)
      promptRev = String(latestPersona.revision)
      if (selectedId.value === targetId && loadedPersonaId.value === targetId) {
        configRevision.value = cfgRev
        promptRevision.value = promptRev
      }
      result = await send()
    }
    const savedName = String(result?.persona?.name ?? trimmedName)
    const notice = activate
      ? '已保存并启用「' + savedName + '」，继续使用当前会话。'
      : '人格配置已保存。'
    // 结果写入该人格自己的共享状态：发起页可能已经卸载，当前挂载的页面据此同步配置版本、当前标记与基线。
    // 保存甲只更新甲的状态，乙尚未完成的核对、锁与回执保持不动。
    const outcome = saveOutcomeFor(targetId)
    clearVerifyRetry(targetId)
    outcome.seq = seq
    outcome.id = targetId
    outcome.config = result?.config ?? null
    outcome.persona = result?.persona ?? null
    outcome.submitted = submitted
    outcome.configRevisionBefore = configRevisionBefore
    outcome.configReadAtSubmit = configReadAtSubmit
    outcome.activate = activate
    outcome.notice = notice
    outcome.verifyError = ''
    outcome.exhausted = false
    outcome.verifying = 0
    outcome.version += 1
    void applySaveOutcomeFor(outcome)
  } catch (caught: any) {
    error.value = caught?.status === 409 ? '人格或配置已变化，当前输入尚未丢弃；请确认后在「重新读取」中放弃修改并载入最新内容。' : String(caught?.message ?? '保存失败')
    // R24C：第一笔响应在途中中断（结果未知），立即读取服务端当前配置核对名称/模型并保留补写正文，恢复可保存。
    if (caught?.status !== 409) {
      try {
        const fresh = await api<any>('/api/model-config')
        const meta = (Array.isArray(fresh?.personas) ? fresh.personas : []).find((item: any) => item?.id === targetId)
        if (meta) {
          const model = typeof meta.model === 'string' ? meta.model : ''
          const name = String(meta.name ?? '')
          syncDraftMetaFromServer(targetId, { name, model })
          if (config.value) config.value = { ...fresh, personas: fresh.personas }
          // 同步草稿正文与版本基线，确保用户补写正文仍在草稿中且下一次保存使用最新配置版本
          const existingDraft = personaDrafts.get(targetId)
          personaDrafts.set(targetId, {
            name,
            model,
            prompt: existingDraft?.prompt ?? (loadedPersonaId.value === targetId ? prompt.value : submittedPrompt),
            originalName: name,
            originalModel: model,
            originalPrompt: existingDraft?.originalPrompt ?? originalPrompt.value,
            promptRevision: existingDraft?.promptRevision ?? promptRevision.value,
            configRevision: String(fresh.revision ?? configRevision.value),
            dirty: true,
          })
          refreshDraftIds()
          markPersonaEditing(targetId, true)
          if (selectedId.value === targetId && loadedPersonaId.value === targetId) {
            configRevision.value = String(fresh.revision ?? configRevision.value)
          }
          error.value = ''
          setNotice('上一笔保存未收到确认响应，已按最新配置同步名称和模型；补写的正文已保留，可继续点击「保存」。')
        }
      } catch {
        // 核对也失败时保留草稿并锁定到下一次手动核对
        if (selectedId.value === targetId) setNotice('上一笔保存结果未知且暂时无法核对，补写已保留，请稍后重试。')
      }
    }
  } finally {
    if (sharedPersonaSubmitInFlight.get(targetId)?.token === inflightToken) {
      sharedPersonaSubmitInFlight.delete(targetId)
    }
    const curOutcome = saveOutcomes[targetId]
    if (curOutcome?.inflightSubmit?.token === inflightToken) curOutcome.inflightSubmit = null
    bumpSubmitInflightTick()
    saving.value = false
  }
}

function canDeleteSelected(ignoreDeleting = false) {
  return (
    !!selected.value &&
    selected.value.id !== activePersona.value &&
    personas.value.length > 1 &&
    !dirty.value &&
    !saving.value &&
    (ignoreDeleting || !deleting.value) &&
    promptReady.value
  )
}

function requestDeleteSelected() {
  if (deleteOutcome.status === 'pending') {
    error.value = '正在删除人格，请等待结果返回。'
    return
  }
  if (!canDeleteSelected()) {
    if (selected.value?.id === activePersona.value) error.value = '请先启用其他人格，再删除当前聊天人格。'
    else if (personas.value.length <= 1) error.value = '至少保留一个人格，请先新建并启用其他人格。'
    else if (dirty.value) error.value = '请先保存或放弃该人格的修改，再删除。'
    return
  }
  error.value = ''
  deleteConfirm.value = true
}

/**
 * 应用删除结果：失败时保留原因并解锁；成功时更新列表、推进基于删除前版本的草稿基线并提示。
 * skipConfig：结果在页面卸载期间到达、挂载时已重新读取列表时为 true，只用结果推进草稿基线，不覆盖较新的列表。
 */
function applyDeleteOutcome(skipConfig = false) {
  if (deleteOutcome.version === deleteOutcome.applied) return
  deleteOutcome.applied = deleteOutcome.version
  if (deleteOutcome.status === 'failed') {
    error.value = deleteOutcome.error || '删除人格失败'
    return
  }
  if (deleteOutcome.status !== 'done') return
  // 已有更晚发起的操作结果先被应用：旧删除回执不得改回旧列表或旧当前标记。
  if (!applyPersonaMutation(deleteOutcome.seq)) return
  notePersonaTargetApplied(deleteOutcome.id, deleteOutcome.seq)
  // 删除回执晚于切页后的保存/启用等其他成功操作才到达：当前配置已前进，旧快照不得改回旧列表或旧当前标记。
  if (
    personaOutcomeOutdated(
      deleteOutcome.configRevisionBefore,
      deleteOutcome.revisionAfter,
      String(config.value?.revision ?? ''),
    )
  )
    return
  const id = deleteOutcome.id
  const before = deleteOutcome.configRevisionBefore
  const after = deleteOutcome.revisionAfter
  discardDraft(id)
  // 只推进基于本次删除前配置版本形成的草稿：其他窗口冲突或更旧版本的草稿继续保持 409 保护。
  if (after) {
    for (const draft of personaDrafts.values()) {
      if (draft.configRevision === before) draft.configRevision = after
    }
    // 当前页正在编辑的草稿（已恢复进表单）也要同步前进，切页后首次保存不能仍用旧版本。
    if (loadedPersonaId.value && loadedPersonaId.value !== id && configRevision.value === before) {
      configRevision.value = after
    }
  }
  if (!skipConfig) {
    if (deleteOutcome.config) applyConfigSnapshot(deleteOutcome.config)
    else void loadConfig()
  }
  // 当前编辑对象被删除或列表尚未选出对象时，自动选中仍存在的当前聊天人格（或列表第一项）。
  const fallbackConfig = deleteOutcome.config ?? config.value
  const fallbackList = Array.isArray(fallbackConfig?.personas) ? fallbackConfig.personas : personas.value
  if (!selectedId.value || !fallbackList.some((item: any) => item.id === selectedId.value)) {
    const fallback = String(fallbackConfig?.activePersona || fallbackList[0]?.id || '')
    if (fallback) selectPersona(fallback)
  }
  if (deleteOutcome.notice) setNotice(deleteOutcome.notice)
  emit('refresh')
}

watch(
  () => deleteOutcome.version,
  () => applyDeleteOutcome(),
)

async function performDelete() {
  const target = selected.value
  if (!target || deleting.value || deleteOutcome.status === 'pending' || !canDeleteSelected()) return
  const seq = startPersonaMutation()
  deleting.value = true
  error.value = ''
  const configRevisionBefore = String(config.value?.revision ?? '')
  deleteOutcome.status = 'pending'
  deleteOutcome.id = target.id
  deleteOutcome.name = target.name || target.id
  deleteOutcome.configRevisionBefore = configRevisionBefore
  deleteOutcome.config = null
  deleteOutcome.revisionAfter = ''
  deleteOutcome.error = ''
  deleteOutcome.notice = ''
  try {
    // 确认时再核对其他标签页是否正有未保存编辑（与导出共用同一编辑锁）。
    await checkPersonaEditing(target.id)
    if (selectedId.value !== target.id || !canDeleteSelected(true)) throw new Error('当前人格或页面已变化，请重新确认。')
    const nextConfig = await post<any>('/api/persona/delete', {
      id: target.id,
      revision: promptRevision.value,
      configRevision: configRevisionBefore,
      confirmed: true,
    })
    deleteConfirm.value = false
    deleteOutcome.seq = seq
    deleteOutcome.status = 'done'
    deleteOutcome.config = nextConfig ?? null
    deleteOutcome.revisionAfter = String(nextConfig?.revision ?? '')
    deleteOutcome.notice = '已删除人格「' + (target.name || target.id) + '」，聊天记录和记忆已保留。'
    // 由当前挂载中的页面通过 watch 统一应用，避免卸载页面的处理器把结果标记成已应用而新页面收不到。
    deleteOutcome.version += 1
  } catch (caught: any) {
    deleteConfirm.value = false
    deleteOutcome.status = 'failed'
    deleteOutcome.error = String(caught?.message ?? '删除人格失败')
    deleteOutcome.version += 1
  } finally {
    deleting.value = false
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

function draftMatchesPending(pending: PersonaCreatePending) {
  return sameCreateSubmission(
    { name: createDraft.name, model: createDraft.model || null, prompt: createDraft.prompt },
    pending,
  )
}

/**
 * 核实一次结果不明确的创建是否已写入：只认提交后新出现、名称、模型与正文都与本次提交一致的人格。
 * 另一窗口用相同模板新建的其他人格名称不同，不能拿来核销本窗口的草稿。
 */
async function verifyPendingCreate(
  pending: PersonaCreatePending,
): Promise<'created' | 'not-created' | 'changed' | 'unavailable'> {
  let latest: any
  try {
    latest = await api<any>('/api/model-config')
  } catch {
    return 'unavailable'
  }
  const latestRevision = String(latest?.revision ?? '')
  // 配置版本未变：上次请求没有写入主干，保留输入与待核对提交，允许按原版本重试。
  if (latestRevision === pending.revision) return 'not-created'
  const known = new Set(pending.knownIds ?? [])
  const candidates = (Array.isArray(latest?.personas) ? latest.personas : []).filter(
    (item: any) => item && !known.has(String(item.id)),
  )
  let matchedId = ''
  let detailFailed = false
  for (const candidate of candidates) {
    // 名称或模型与本次提交不一致：不是这次新建写入的人格（例如另一窗口用相同模板新建的），无需读取正文。
    if (String(candidate?.name ?? '').trim() !== pending.name.trim()) continue
    if ((typeof candidate.model === 'string' ? candidate.model : null) !== pending.model) continue
    try {
      const detail = await api<any>('/api/persona?id=' + encodeURIComponent(String(candidate.id)))
      if (!matchesPendingCreate(candidate, String(detail?.prompt ?? ''), pending)) continue
      matchedId = String(candidate.id)
      break
    } catch {
      // 未能读取候选正文时无法确认是否属于本次创建
      detailFailed = true
    }
  }
  if (!matchedId && detailFailed) return 'unavailable'
  // 更新列表快照；其他未保存草稿的配置基线不随此前移，保存时仍按旧版本触发 409 冲突保护。
  applyConfigSnapshot(latest)
  if (matchedId) {
    if (draftMatchesPending(pending)) {
      createDraft.open = false
      createDraft.name = ''
      createDraft.model = ''
      createDraft.prompt = ''
    }
    createDraft.pending = null
    createDraft.error = ''
    selectPersona(matchedId)
    setNotice('上次创建已完成，已载入新人格。')
    emit('refresh')
    // 核实可能发生在已卸载的旧页面里：广播结果，让当前挂载的页面同步列表、版本与选中项。
    appliedOutcomeVersion = createOutcome.version + 1
    createOutcome.version = appliedOutcomeVersion
    createOutcome.config = latest
    createOutcome.personaId = matchedId
    createOutcome.notice = notice.value
    return 'created'
  }
  createDraft.pending = null
  return 'changed'
}

let verifyingPending = false
async function runPendingVerification() {
  const pending = createDraft.pending
  if (!pending || createDraft.submitting || verifyingPending) return
  verifyingPending = true
  try {
    const verified = await verifyPendingCreate(pending)
    if (verified === 'created') setCreateError('')
    else if (verified === 'not-created') setCreateError('上次创建未写入，已保留输入，可重新创建。')
    else if (verified === 'changed') setCreateError('配置已变化，已载入最新内容；请确认后再次创建。')
    else setCreateError('暂时无法核实上次创建是否成功，已保留当前输入；请稍后再试。')
  } finally {
    verifyingPending = false
  }
}

watch(
  () => createDraft.submitting,
  (submitting) => {
    if (!submitting && createDraft.pending) void runPendingVerification()
  },
)

// 创建失败的原因写在共享状态里：请求由已卸载的旧页面发起时，返回后的表单也要显示这次失败。
watch(
  () => createDraft.error,
  (text) => {
    error.value = text
  },
)

/** 新建表单的错误同时写共享状态：切页重建后的表单仍能看到这次失败的真实原因。 */
function setCreateError(text: string) {
  createDraft.error = text
  error.value = text
}

async function createPersona() {
  if (!config.value || !createDraft.name.trim() || saving.value || createDraft.submitting) return
  saving.value = true
  createDraft.submitting = true
  setCreateError('')
  setNotice('')
  const submitted = {
    name: createDraft.name.trim(),
    model: createDraft.model || null,
    prompt: createDraft.prompt,
  }
  // 待核对记录跟着实际提交的内容走：内容没变才沿用旧版本，配置被写入后主干返回 409，绝不重复创建；
  // 用户改了正文再提交，就按这一版内容重新记录，核实与重试都针对真正提交的内容。
  createDraft.pending = pendingForSubmit(createDraft.pending, {
    revision: String(config.value.revision ?? ''),
    name: submitted.name,
    model: submitted.model,
    prompt: submitted.prompt,
    knownIds: personas.value.map((item: any) => String(item.id)),
  })
  const pending = createDraft.pending
  try {
    const result = await post<any>('/api/persona/config', {
      name: submitted.name,
      model: submitted.model,
      prompt: submitted.prompt,
      configRevision: pending.revision,
      activate: false,
    })
    // 成功时只清理与本次提交一致的共享草稿；若用户已在别处改了表单，不覆盖新输入。
    if (
      createDraft.name.trim() === submitted.name &&
      (createDraft.model || null) === submitted.model &&
      createDraft.prompt === submitted.prompt
    ) {
      createDraft.open = false
      createDraft.name = ''
      createDraft.model = ''
      createDraft.prompt = ''
    }
    createDraft.pending = null
    createDraft.submitting = false
    if (result?.config) {
      // 只更新列表快照；不把新配置版本赋给其他未保存草稿（其基线版本保持不变，保存时由主干判 409）。
      applyConfigSnapshot(result.config)
    } else {
      await loadConfig()
    }
    if (result?.persona?.id) selectPersona(result.persona.id)
    setNotice('新人格已创建。')
    emit('refresh')
    // 请求可能由已卸载的旧页面发起：广播结果，让当前重新挂载的人格页同步列表、配置版本与提示。
    appliedOutcomeVersion = createOutcome.version + 1
    createOutcome.version = appliedOutcomeVersion
    createOutcome.config = result?.config ?? null
    createOutcome.personaId = result?.persona?.id ? String(result.persona.id) : ''
    createOutcome.notice = notice.value
  } catch (caught: any) {
    createDraft.submitting = false
    const status = typeof caught?.status === 'number' ? caught.status : 0
    const action = createFailureAction(status)
    if (action === 'verify' && createDraft.pending) {
      await runPendingVerification()
      return
    }
    // 明确未写入（4xx）才清掉待核对记录；5xx 与网络中断可能是主干已写入而回执丢失，保留记录等核实。
    if (action === 'clear') createDraft.pending = null
    if (action === 'verify') setCreateError('配置已变化，请刷新后重试。')
    else if (action === 'keep')
      setCreateError(
        status > 0
          ? '创建请求返回 ' + status + '，结果暂时未知；已保留输入，重试或返回本页时会先核实是否已写入。'
          : '创建请求未收到响应，结果未知；已保留输入，重试或返回本页时会先核实是否已写入。',
      )
    else setCreateError(String(caught?.message ?? '创建失败'))
  } finally {
    saving.value = false
  }
}

// ---- 人格导入 / 导出：由主干 /api/persona/transfer 按次授权，每次确认都重新请求用户点击「仅允许本次」 ----
const transferOpen = ref(false)
const transferLoading = ref(false)
const transferBusy = ref(false)
const transferConfirming = ref(false)
const transferStep = ref<'choose' | 'edit' | 'review'>('choose')
const transferDirection = ref<'import' | 'export'>('import')
const transferPlugins = ref<TransferPlugin[]>([])
const transferRecords = ref<TransferRecord[]>([])
const transferPluginId = ref('')
const transferPersonaId = ref('')
const transferExportName = ref(true)
const transferExportPrompt = ref(false)
const transferFileName = ref('')
const transferImportName = ref('')
const transferImportPrompt = ref('')
const transferReviewName = ref('')
const transferReviewPrompt = ref('')
const transferReviewExporting = ref(false)
const transferExportSelection = ref<{ id: string; fields: string[] } | null>(null)
const transferError = ref('')

let transferTicket = ''
let transferDeadline = 0
let transferTimer: ReturnType<typeof setTimeout> | undefined
let transferFile: File | null = null
let transferGeneration = 0
let transferBaseConfigRevision = ''

const transferDirections = computed(() => availableTransferDirections(transferPlugins.value))
const transferPluginsForView = computed(() => pluginsForDirection(transferPlugins.value, transferDirection.value))
const transferSelectedPlugin = computed(
  () => transferPluginsForView.value.find((plugin) => plugin.id === transferPluginId.value) ?? null,
)
const transferHeading = computed(() => {
  if (transferStep.value === 'edit') return '预览并编辑'
  if (transferStep.value === 'review') return transferReviewExporting.value ? '确认导出' : '确认创建新人格'
  return '人格导入与导出'
})
const transferNextLabel = computed(() => {
  if (transferStep.value === 'edit') return '核对内容'
  if (transferStep.value === 'review') return transferReviewExporting.value ? '仅允许本次' : '确认创建'
  return transferDirection.value === 'export' ? '预览导出' : '解析文件'
})
const transferReviewShowsName = computed(
  () => !transferReviewExporting.value || (transferExportSelection.value?.fields.includes('name') ?? true),
)
const transferReviewNameMode = computed(() => (transferReviewShowsName.value ? '人格名称' : '来源人格（名称不导出）'))
const transferReviewShowPrompt = computed(() =>
  transferReviewExporting.value ? (transferExportSelection.value?.fields.includes('prompt') ?? false) : true,
)
const transferReviewNote = computed(() =>
  transferReviewExporting.value
    ? '插件仅获得本次选中的资料，可能保存副本。交付后无法收回。'
    : '只创建一个新人格，使用默认权限。不会覆盖或切换人格，也不会导入模型、记忆和聊天记录。',
)

function clearTransferTimer() {
  if (transferTimer !== undefined) clearTimeout(transferTimer)
  transferTimer = undefined
}

function cancelTransferTicket() {
  const id = transferTicket
  transferTicket = ''
  clearTransferTimer()
  if (id) {
    void post('/api/persona/transfer', { tab: personaTransferTab, action: 'cancel', ticket: id }).catch(() => {})
  }
}

// 不再 abort 在途请求：关闭对话框后迟到的响应仍会到达，由 acceptTransfer 按代次丢弃并立即 cancel 其票据，
// 这样主干记录为「已取消」而非等待两分钟记为「已超时」。
async function transferRequest(action: string, params: Record<string, unknown> = {}, generation = transferGeneration): Promise<any> {
  void generation
  return await post<any>('/api/persona/transfer', { tab: personaTransferTab, action, ...params })
}

function syncTransferSelection() {
  const list = transferPluginsForView.value
  if (!list.some((plugin) => plugin.id === transferPluginId.value)) transferPluginId.value = list[0]?.id ?? ''
  if (!personas.value.some((persona) => persona.id === transferPersonaId.value)) {
    transferPersonaId.value = selectedId.value || personas.value[0]?.id || ''
  }
}

function dismissTransfer() {
  if (transferConfirming.value) return
  transferGeneration += 1
  cancelTransferTicket()
  transferOpen.value = false
  transferStep.value = 'choose'
  transferError.value = ''
  transferFile = null
  transferFileName.value = ''
  transferExportSelection.value = null
  window.removeEventListener('hashchange', dismissTransfer)
  window.removeEventListener('pagehide', dismissTransfer)
  window.removeEventListener('keydown', onTransferKeydown)
}

function onTransferKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && transferOpen.value) {
    event.preventDefault()
    dismissTransfer()
  }
}

function failTransfer(message: string) {
  cancelTransferTicket()
  transferError.value = message
  transferStep.value = 'choose'
  transferExportSelection.value = null
}

function acceptTransfer(response: any, generation = transferGeneration): boolean {
  if (generation !== transferGeneration || !transferOpen.value) {
    if (response?.ticket) {
      void post('/api/persona/transfer', { tab: personaTransferTab, action: 'cancel', ticket: response.ticket }).catch(() => {})
    }
    return false
  }
  transferTicket = String(response?.ticket ?? '')
  clearTransferTimer()
  const remaining = transferDeadline - Date.now()
  if (remaining <= 0) {
    failTransfer('本次操作已过期，请重新选择。')
    return false
  }
  transferTimer = setTimeout(() => {
    if (transferOpen.value) failTransfer('本次操作已过期，请重新选择。')
  }, remaining)
  return true
}

async function openPersonaTransfer() {
  if (transferOpen.value) return
  if (!personaTransferTab) {
    error.value = '请刷新主干控制台后再试。'
    return
  }
  error.value = ''
  const generation = ++transferGeneration
  transferBaseConfigRevision = String(config.value?.revision ?? '')
  transferOpen.value = true
  transferStep.value = 'choose'
  transferError.value = ''
  transferBusy.value = false
  transferConfirming.value = false
  transferExportSelection.value = null
  transferPlugins.value = []
  transferRecords.value = []
  transferExportName.value = true
  transferExportPrompt.value = false
  transferPersonaId.value = selectedId.value || ''
  transferLoading.value = true
  cancelTransferTicket()
  window.addEventListener('hashchange', dismissTransfer)
  window.addEventListener('pagehide', dismissTransfer)
  window.addEventListener('keydown', onTransferKeydown)
  try {
    const data = await transferRequest('list', {}, generation)
    if (generation !== transferGeneration || !transferOpen.value) return
    transferPlugins.value = Array.isArray(data?.plugins) ? data.plugins : []
    transferRecords.value = Array.isArray(data?.records) ? data.records : []
    const dirs = transferDirections.value
    transferDirection.value = dirs[0] ?? 'import'
    syncTransferSelection()
  } catch (caught: any) {
    if (generation === transferGeneration && transferOpen.value) {
      transferError.value = String(caught?.message ?? '无法读取可用插件')
    }
  } finally {
    if (generation === transferGeneration) transferLoading.value = false
  }
}

function setTransferDirection(direction: 'import' | 'export') {
  if (transferBusy.value || transferConfirming.value || direction === transferDirection.value) return
  transferDirection.value = direction
  transferStep.value = 'choose'
  transferError.value = ''
  transferPluginId.value = ''
  transferFile = null
  transferFileName.value = ''
  transferExportName.value = true
  transferExportPrompt.value = false
  syncTransferSelection()
}

function backToTransferChoose() {
  if (transferBusy.value || transferConfirming.value) return
  cancelTransferTicket()
  transferStep.value = 'choose'
  transferError.value = ''
  transferExportSelection.value = null
  transferFile = null
  transferFileName.value = ''
  transferExportName.value = true
  transferExportPrompt.value = false
  syncTransferSelection()
}

function onTransferFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  transferFile = input.files?.[0] ?? null
  transferFileName.value = transferFile?.name ?? ''
  transferError.value = ''
}

function transferTime(at: string) {
  const date = new Date(at)
  return Number.isNaN(date.getTime()) ? at : date.toLocaleString('zh-CN', { hour12: false })
}

function transferRecordPersona(record: TransferRecord) {
  if (record.action !== 'export') return ''
  const found = personas.value.find((item) => item.id === record.persona)
  return ' · ' + (found?.name || record.persona || '')
}

async function checkExportReady(id: string) {
  const draft = personaDrafts.get(id)
  const currentDirty = loadedPersonaId.value === id && formIsDirty()
  const localDirty = !!draft?.dirty || currentDirty
  const draftConfigRevision = draft?.configRevision ?? (loadedPersonaId.value === id ? configRevision.value : '')
  await checkPersonaExportable(id, {
    dirty: localDirty,
    draftConfigRevision: draftConfigRevision || undefined,
    currentConfigRevision: String(config.value?.revision ?? ''),
  })
}

async function runTransfer(task: (generation: number) => Promise<void>) {
  if (transferBusy.value || transferConfirming.value) return
  const generation = transferGeneration
  transferBusy.value = true
  transferError.value = ''
  try {
    await task(generation)
  } catch (caught: any) {
    if (generation !== transferGeneration || !transferOpen.value) return
    const message = String(caught?.message ?? '操作失败')
    if (transferTicket || transferConfirming.value) failTransfer(message)
    else transferError.value = message
  } finally {
    if (generation === transferGeneration) {
      transferBusy.value = false
      transferConfirming.value = false
    }
  }
}

function chosenTransferPlugin(): TransferPlugin {
  const plugin = transferPluginsForView.value.find((item) => item.id === transferPluginId.value)
  if (!plugin) throw new Error('请重新选择插件。')
  return plugin
}

function nextTransfer() {
  return runTransfer(async (generation) => {
    if (transferStep.value === 'choose') {
      const plugin = chosenTransferPlugin()
      const configRevisionNow = String(config.value?.revision ?? '')
      transferDeadline = Date.now() + 120000
      if (transferDirection.value === 'export') {
        const id = transferPersonaId.value
        if (!id) throw new Error('请先保存一个人格。')
        const fields = ['name', 'prompt'].filter((field) =>
          field === 'name' ? transferExportName.value : transferExportPrompt.value,
        )
        if (!fields.length) throw new Error('请至少选择一项导出内容。')
        await checkExportReady(id)
        if (generation !== transferGeneration || !transferOpen.value) return
        const revision = loadedPersonaId.value === id ? promptRevision.value : ''
        const response = await transferRequest('previewExport', {
          plugin: plugin.id,
          instance: plugin.instance,
          configRevision: configRevisionNow,
          id,
          fields,
          ...(revision ? { revision } : {}),
        }, generation)
        if (!acceptTransfer(response, generation)) return
        transferExportSelection.value = { id, fields }
        transferReviewExporting.value = true
        transferReviewName.value = String(response?.name ?? '')
        transferReviewPrompt.value = fields.includes('prompt') ? String(response?.prompt ?? '') : ''
        transferStep.value = 'review'
        return
      }
      if (!transferFile) throw new Error('请选择人格文件。')
      const encoded = await encodeTransferFile(transferFile)
      if (generation !== transferGeneration || !transferOpen.value) return
      const response = await transferRequest('parse', {
        plugin: plugin.id,
        instance: plugin.instance,
        configRevision: configRevisionNow,
        filename: encoded.filename,
        data: encoded.data,
      }, generation)
      if (!acceptTransfer(response, generation)) return
      transferExportSelection.value = null
      transferReviewExporting.value = false
      transferImportName.value = String(response?.name ?? '')
      transferImportPrompt.value = String(response?.prompt ?? '')
      transferStep.value = 'edit'
      return
    }
    if (transferStep.value === 'edit') {
      const plugin = chosenTransferPlugin()
      const name = transferImportName.value.trim()
      const text = transferImportPrompt.value
      const invalid = validateImportDraft(name, text, personas.value.map((item) => String(item.name ?? '')))
      if (invalid) {
        // 本地校验失败：留在编辑页，保留用户输入与票据，直接修改后重试。
        transferError.value = invalid
        return
      }
      const response = await transferRequest('previewImport', {
        ticket: transferTicket,
        plugin: plugin.id,
        instance: plugin.instance,
        name,
        prompt: text,
      }, generation)
      if (!acceptTransfer(response, generation)) return
      transferReviewName.value = String(response?.name ?? name)
      transferReviewPrompt.value = text
      transferStep.value = 'review'
      return
    }
    const plugin = chosenTransferPlugin()
    if (Date.now() >= transferDeadline) throw new Error('本次操作已过期，请重新选择。')
    const selection = transferExportSelection.value
    if (selection) await checkExportReady(selection.id)
    if (generation !== transferGeneration || !transferTicket || !transferOpen.value) return
    clearTransferTimer()
    transferConfirming.value = true
    const direction = transferReviewExporting.value ? 'export' : 'import'
    const result = await transferRequest('confirm', {
      ticket: transferTicket,
      plugin: plugin.id,
      instance: plugin.instance,
      direction,
    }, generation)
    transferTicket = ''
    transferConfirming.value = false
    dismissTransfer()
    if (direction === 'export') {
      try {
        const { filename, bytes } = decodeTransferDownload(result)
        triggerDownload(filename, bytes)
      } catch {
        error.value = '已交付资料，但未能下载文件。请检查浏览器设置。'
      }
      return
    }
    try {
      const latest = await api<any>('/api/model-config')
      const latestRevision = String(latest?.revision ?? '')
      const before = config.value
      applyConfigSnapshot(latest)
      // 仅当导入前后没有其他窗口的修改（只新增了一个人格）时，才把旧草稿的配置版本推进；
      // 否则保留旧版本，让后续保存触发 409 并提示冲突，绝不覆盖别人刚保存的改名。
      if (result?.configRevision && latestRevision === result.configRevision && onlyPersonaAdded(before, latest)) {
        if (configRevision.value === transferBaseConfigRevision) configRevision.value = latestRevision
        for (const draft of personaDrafts.values()) {
          if (draft.configRevision === transferBaseConfigRevision) draft.configRevision = latestRevision
        }
        setNotice('已创建新人格，当前聊天人格保持不变。')
      } else {
        setNotice('已创建新人格；期间配置有其他修改，未保存的草稿仍保留，保存时会提示冲突。')
      }
      emit('refresh')
    } catch {
      error.value = '已创建新人格。列表刷新失败，请重新读取，不要重复导入。'
    }
  })
}

onUnmounted(() => {
  // 本实例不再接管保存回执的应用：未核对完的回执由重新挂载的页面接手（applied 未推进）。
  applyAlive = false
  clearVerifyRetry()
  // 站内切页不丢草稿与编辑锁：保存当前表单到共享草稿表；锁保留到保存/明确放弃为止。
  syncLoadedDraft()
  // 列表还没加载出有效选择时保留上次记录的编辑对象，避免中途再切页把记忆清空。
  if (selectedId.value) sharedPersonaSelection.id = selectedId.value
  transferGeneration += 1
  cancelTransferTicket()
  window.removeEventListener('hashchange', dismissTransfer)
  window.removeEventListener('pagehide', dismissTransfer)
  window.removeEventListener('keydown', onTransferKeydown)
})

onMounted(async () => {
  draftIds.value = new Set(personaDrafts.keys())
  // 恢复离开前的失败原因：创建请求可能在本页卸载期间才返回。
  // 先记下离开前正在编辑的人格，避免 loadConfig 自动选回当前聊天人格并覆盖共享记忆。
  const remembered = sharedPersonaSelection.id
  const outcomeAtMount = appliedOutcomeVersion
  const deleteVersionAtMount = deleteOutcome.version
  await loadConfig()
  if (appliedOutcomeVersion !== outcomeAtMount) {
    // 挂载期间已收到切页后完成的创建结果：保留其选中的新人格，不被离开前的记忆覆盖。
    if (createOutcome.personaId && selectedId.value !== createOutcome.personaId && personas.value.some((item: any) => item.id === createOutcome.personaId)) {
      selectPersona(createOutcome.personaId)
    }
  } else if (remembered && remembered !== selectedId.value && personas.value.some((item: any) => item.id === remembered)) {
    selectedId.value = remembered
  }
  // 离开前提交的创建若结果不明确，先核实是否已写入，避免同一次新建被原样重复提交；未写入则保留输入可正常重试。
  if (createDraft.pending && !createDraft.submitting) await runPendingVerification()
  await loadPrompt(selectedId.value)
  // 删除结果可能在卸载期间到达：列表已重新读取，只补应用提示与草稿基线，不用旧快照覆盖较新的列表。
  if (deleteOutcome.version === deleteVersionAtMount && deleteOutcome.version !== deleteOutcome.applied) {
    applyDeleteOutcome(true)
  }
  // 保存结果可能在卸载期间到达：挂载时刚读取的列表比旧回执更新，只按内容更新草稿基线与提示，不覆盖当前标记。
  // 每个尚未应用的人格各应用一次（保存甲不会顶掉乙待核对的回执）。
  for (const outcome of Object.values(saveOutcomes)) {
    if (outcome.version && outcome.version !== outcome.applied) await applySaveOutcomeFor(outcome, true)
  }
  // 重新读取到的配置已不同于上次保存结果（例如另一窗口之后又改过）：过时的保存提示不再显示。
  if (sharedNotice.text) {
    for (const outcome of Object.values(saveOutcomes)) {
      if (
        outcome.notice &&
        sharedNotice.text === outcome.notice &&
        String(config.value?.revision ?? '') !== String(outcome.config?.revision ?? '')
      ) {
        sharedNotice.text = ''
        break
      }
    }
  }
  // 提示最后恢复：创建结果可能在卸载期间到达，返回本页时仍要看得见。
  if (sharedNotice.text) notice.value = sharedNotice.text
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
      <Button variant="outline" size="sm" @click="openPersonaTransfer">
        <Icon name="sliders" />导入 / 导出
      </Button>
      <Button variant="outline" size="sm" :disabled="saving || createDraft.submitting" @click="createDraft.open = !createDraft.open">
        <Icon :name="createDraft.open ? 'chevron-down' : 'plus'" />{{ createDraft.open ? '取消新建' : '新建人格' }}
      </Button>
    </template>
  </PageHeader>

  <Alert v-if="error" tone="danger" role="alert" class="mb-4">{{ error }}</Alert>
  <Alert v-if="notice" tone="success" role="status" class="mb-4">{{ notice }}</Alert>

  <Card v-if="createDraft.open" class="mb-6">
    <CardHeader>
      <CardTitle>新建人格</CardTitle>
      <CardDescription>填写名称、可选专属对话模型与人格提示词正文。</CardDescription>
    </CardHeader>
    <CardContent class="grid gap-4">
      <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div class="grid gap-1.5">
          <label for="new-persona-name" class="text-[13px] font-medium">名称</label>
          <Input id="new-persona-name" v-model="createDraft.name" maxlength="100" :disabled="saving || createDraft.submitting" placeholder="例如：写作助手" />
        </div>
        <div class="grid gap-1.5">
          <label for="new-persona-model" class="text-[13px] font-medium">专属对话模型（可选）</label>
          <Select id="new-persona-model" v-model="createDraft.model" :disabled="saving || createDraft.submitting">
            <option value="">跟随默认对话模型</option>
            <option v-for="model in eligibleChatModels" :key="model.id" :value="model.id">{{ model.name || model.id }}</option>
          </Select>
        </div>
      </div>
      <div class="grid gap-1.5">
        <label for="new-persona-prompt" class="text-[13px] font-medium">人格正文</label>
        <Textarea id="new-persona-prompt" v-model="createDraft.prompt" :rows="5" :disabled="saving || createDraft.submitting" placeholder="描述语气、边界、偏好与回答方式…" />
      </div>
    </CardContent>
    <CardFooter class="justify-end">
      <Button variant="ghost" size="sm" :disabled="saving || createDraft.submitting" @click="createDraft.open = false">取消</Button>
      <Button size="sm" :disabled="saving || createDraft.submitting || !createDraft.name.trim()" @click="createPersona">
        <Icon name="check" />{{ createDraft.submitting ? '创建中…' : '创建' }}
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
                @click="selectPersona(persona.id)"
              >
                <span class="min-w-0 truncate">{{ persona.name || persona.id }}</span>
                <span class="flex shrink-0 items-center gap-1">
                  <Badge v-if="hasDraft(persona.id)" variant="warning">有草稿</Badge>
                  <Badge v-if="persona.id === activePersona" variant="success">当前</Badge>
                </span>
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
          <ConfirmBar
            v-if="reloadConfirm"
            tone="warning"
            message="放弃当前未保存的修改并重新读取已保存的人格配置？"
            confirm-label="放弃修改"
            cancel-label="取消"
            @confirm="performReload"
            @cancel="reloadConfirm = false"
          />
          <ConfirmBar
            v-if="deleteConfirm"
            tone="danger"
            :busy="targetDeleting"
            :message="
              '删除人格「' + (selected?.name || selected?.id || '') + '」？删除后无法在控制台撤销，已有聊天记录、记忆和人格原文文件都会保留。'
            "
            confirm-label="确认删除"
            cancel-label="取消"
            @confirm="performDelete"
            @cancel="deleteConfirm = false"
          />
          <div
            v-if="saveVerifyExhausted"
            class="flex flex-wrap items-center gap-2 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-xs leading-relaxed text-warning"
          >
            <span role="status" class="min-w-0 flex-1">人格已保存，但暂时无法核对最新配置；未保存的补写仍保留。整页刷新会丢失补写，可先点击「重试核对」。</span>
            <Button id="persona-verify-retry" variant="outline" size="sm" :disabled="saving" @click="retryVerifySave">重试核对</Button>
          </div>
          <p v-if="targetDeleting && !deleteConfirm" class="text-xs text-muted-foreground">正在删除人格「{{ selected?.name || selected?.id || '' }}」…</p>
          <p v-if="loadingPrompt" class="text-xs text-muted-foreground">正在读取人格正文…</p>
          <p v-else-if="selected && !promptReady" class="text-xs text-muted-foreground">尚未读取到所选人格的正文，保存暂不可用；请点击「重新读取」。</p>
          <template v-else-if="selected">
            <Alert v-if="formOutdated" tone="warning" class="mb-1">
              列表中的人格名称或模型已更新，与当前表单不一致；保存时会提示冲突，请点击「重新读取」载入最新配置。
            </Alert>
            <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div class="grid gap-1.5">
                <label for="edit-persona-name" class="text-[13px] font-medium">人格名称</label>
                <Input id="edit-persona-name" v-model="editName" maxlength="100" :disabled="saving || targetDeleting" placeholder="例如：写作助手" />
              </div>
              <div class="grid gap-1.5">
                <label for="edit-persona-model" class="text-[13px] font-medium">专属对话模型</label>
                <Select id="edit-persona-model" v-model="editModel" :disabled="saving || targetDeleting">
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
                :disabled="saving || targetDeleting"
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
            <Button
              variant="ghost"
              size="sm"
              class="text-destructive hover:text-destructive"
              :disabled="saving || targetDeleting || dirty || !promptReady || selected.id === activePersona || personas.length <= 1"
              @click="requestDeleteSelected"
            >
              <Icon name="trash" />{{ targetDeleting ? '删除中…' : '删除人格' }}
            </Button>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" :disabled="saving || targetDeleting || !dirty || !promptReady || saveVerifyPending || saveSubmitInFlightLocked" @click="saveSelected(false)">
              <Icon name="check" />{{ saving ? '保存中…' : '保存' }}
            </Button>
            <Button
              size="sm"
              :disabled="saving || targetDeleting || !promptReady || saveVerifyPending || saveSubmitInFlightLocked || (!dirty && selected.id === activePersona)"
              @click="saveSelected(true)"
            >
              <Icon name="spark" />{{ selected.id === activePersona ? '保存并保持启用' : '保存并启用' }}
            </Button>
          </div>
        </CardFooter>
      </Card>
    </section>
  </div>

  <!-- 人格导入 / 导出对话框：每次确认都由主干按次授权，不复用上次授权 -->
  <div
    v-if="transferOpen"
    class="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-foreground/30 p-4 backdrop-blur-[2px]"
    role="presentation"
    @click.self="dismissTransfer"
  >
    <div
      class="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-lg"
      role="dialog"
      aria-modal="true"
      aria-labelledby="transfer-title"
    >
      <div class="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
        <h2 id="transfer-title" class="text-base font-semibold">{{ transferHeading }}</h2>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="关闭对话框"
          :disabled="transferConfirming"
          @click="dismissTransfer"
        >
          <Icon name="plus" class="rotate-45" />
        </Button>
      </div>
      <div class="flex-1 overflow-y-auto px-5 py-4 text-sm leading-relaxed">
        <Alert v-if="transferError" tone="danger" role="alert" class="mb-3">{{ transferError }}</Alert>
        <p v-if="transferLoading" class="text-xs text-muted-foreground">正在读取可用插件…</p>
        <template v-else-if="transferStep === 'choose'">
          <template v-if="transferDirections.length === 0">
            <p class="text-xs text-muted-foreground">暂无可用插件。请先安装并启用支持人格导入或导出的插件。</p>
          </template>
          <div v-else class="flex flex-col gap-3">
            <div v-if="transferDirections.length > 1" class="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                :variant="transferDirection === 'import' ? 'default' : 'outline'"
                :aria-pressed="transferDirection === 'import'"
                :disabled="transferBusy || transferConfirming"
                @click="setTransferDirection('import')"
              >导入</Button>
              <Button
                type="button"
                size="sm"
                :variant="transferDirection === 'export' ? 'default' : 'outline'"
                :aria-pressed="transferDirection === 'export'"
                :disabled="transferBusy || transferConfirming"
                @click="setTransferDirection('export')"
              >导出</Button>
            </div>
            <div class="grid gap-1.5">
              <label for="transfer-plugin" class="text-[13px] font-medium">
                {{ transferDirection === 'export' ? '接收插件' : '解析插件' }}
              </label>
              <Select id="transfer-plugin" v-model="transferPluginId" :disabled="transferBusy || transferConfirming">
                <option v-for="plugin in transferPluginsForView" :key="plugin.id" :value="plugin.id">
                  {{ plugin.name || plugin.id }} · {{ plugin.id }}
                </option>
              </Select>
              <p class="text-[11px] leading-normal text-muted-foreground">{{ transferSelectedPlugin?.id }}</p>
            </div>
            <template v-if="transferDirection === 'export'">
              <div class="grid gap-1.5">
                <label for="transfer-persona" class="text-[13px] font-medium">已保存的人格</label>
                <Select id="transfer-persona" v-model="transferPersonaId" :disabled="transferBusy || transferConfirming">
                  <option v-for="persona in personas" :key="persona.id" :value="persona.id">
                    {{ persona.name || persona.id }} · {{ persona.id }}
                  </option>
                </Select>
              </div>
              <fieldset class="flex flex-col gap-1.5">
                <legend class="text-[13px] font-medium">本次导出的内容</legend>
                <label class="flex items-center gap-2 text-xs">
                  <input
                    v-model="transferExportName"
                    type="checkbox"
                    class="size-4 accent-[var(--color-primary)]"
                    :disabled="transferBusy || transferConfirming"
                  />
                  人格名称
                </label>
                <label class="flex items-center gap-2 text-xs">
                  <input
                    v-model="transferExportPrompt"
                    type="checkbox"
                    class="size-4 accent-[var(--color-primary)]"
                    :disabled="transferBusy || transferConfirming"
                  />
                  完整人格提示词
                </label>
                <p class="text-[11px] leading-normal text-muted-foreground">
                  默认只导出人格名称；勾选完整人格提示词后，接收插件会收到该人格的完整原文。
                </p>
              </fieldset>
            </template>
            <template v-else>
              <div class="grid gap-1.5">
                <label for="transfer-file" class="text-[13px] font-medium">人格文件</label>
                <input
                  id="transfer-file"
                  type="file"
                  class="block w-full text-xs text-muted-foreground file:mr-3 file:cursor-pointer file:rounded-lg file:border file:border-input file:bg-card file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-foreground"
                  :disabled="transferBusy || transferConfirming"
                  @change="onTransferFileChange"
                />
                <p class="text-[11px] leading-normal text-muted-foreground">
                  文件不超过 4 MiB。点击「解析文件」后，所选插件会收到整个文件。请仅使用你信任的插件。
                </p>
                <p v-if="transferFileName" class="text-[11px] leading-normal text-muted-foreground">已选择：{{ transferFileName }}</p>
              </div>
            </template>
          </div>
          <details class="mt-4 text-xs text-muted-foreground">
            <summary class="cursor-pointer select-none font-medium text-foreground">最近的授权记录</summary>
            <ul v-if="transferRecords.length" class="mt-2 flex flex-col gap-1.5">
              <li v-for="(record, index) in transferRecords" :key="record.at + '-' + index">
                <span class="font-medium text-foreground">
                  {{ record.action === 'import' ? '导入' : '导出' }}{{ transferRecordPersona(record) }} · {{ record.result }}
                </span>
                <span class="block text-[11px] text-muted-foreground">{{ record.plugin }} · {{ transferTime(record.at) }}</span>
              </li>
            </ul>
            <p v-else class="mt-2 text-[11px]">暂无记录</p>
          </details>
        </template>
        <template v-else-if="transferStep === 'edit'">
          <div class="flex flex-col gap-3">
            <p class="text-xs text-muted-foreground">
              来源插件
              <strong class="text-foreground">{{ transferSelectedPlugin?.name }} · {{ transferSelectedPlugin?.id }}</strong>
            </p>
            <div class="grid gap-1.5">
              <label for="transfer-import-name" class="text-[13px] font-medium">人格名称</label>
              <Input
                id="transfer-import-name"
                v-model="transferImportName"
                maxlength="100"
                :disabled="transferBusy || transferConfirming"
              />
            </div>
            <div class="grid gap-1.5">
              <label for="transfer-import-prompt" class="text-[13px] font-medium">完整人格提示词</label>
              <Textarea
                id="transfer-import-prompt"
                v-model="transferImportPrompt"
                :rows="8"
                class="font-mono text-xs leading-relaxed"
                :disabled="transferBusy || transferConfirming"
              />
            </div>
            <p class="text-[11px] leading-normal text-muted-foreground">
              请检查文件里的指令。修改不会发回插件，请在开始解析后的两分钟内完成确认。
            </p>
          </div>
        </template>
        <template v-else>
          <div class="flex flex-col gap-3">
            <p class="text-xs text-muted-foreground">
              {{ transferReviewExporting ? '接收插件' : '来源插件' }}
              <strong class="text-foreground">{{ transferSelectedPlugin?.name }} · {{ transferSelectedPlugin?.id }}</strong>
            </p>
            <div class="flex flex-col gap-1 rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-xs">
              <span class="text-muted-foreground">{{ transferReviewNameMode }}</span>
              <strong class="break-all">{{ transferReviewName }}</strong>
            </div>
            <div
              v-if="transferReviewShowPrompt"
              class="flex flex-col gap-1 rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-xs"
            >
              <span class="text-muted-foreground">完整人格提示词</span>
              <pre class="max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed">{{ transferReviewPrompt }}</pre>
            </div>
            <p class="text-[11px] leading-normal text-muted-foreground">{{ transferReviewNote }}</p>
          </div>
        </template>
      </div>
      <div class="flex flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-3">
        <Button
          v-if="transferStep !== 'choose'"
          type="button"
          variant="ghost"
          size="sm"
          :disabled="transferBusy || transferConfirming"
          @click="backToTransferChoose"
        >重新选择</Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          :disabled="transferConfirming"
          @click="dismissTransfer"
        >取消</Button>
        <Button
          v-if="!transferLoading && transferDirections.length > 0"
          type="button"
          size="sm"
          :disabled="transferBusy || transferConfirming"
          @click="nextTransfer"
        >{{ transferNextLabel }}</Button>
      </div>
    </div>
  </div>
</template>
