/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

// 人格编辑草稿：模块级共享，站内切换页面（组件卸载/重建）后草稿与编辑锁仍保留，
// 直到用户保存、明确放弃或改回原样。

export interface PersonaDraftState {
  name: string
  model: string
  prompt: string
  originalName: string
  originalModel: string
  originalPrompt: string
  promptRevision: string
  configRevision: string
  dirty: boolean
}

export const sharedPersonaDrafts = new Map<string, PersonaDraftState>()
export const sharedPersonaSelection: { id: string } = { id: '' }

/** 一次提交后未收到明确响应的创建尝试：回执丢失或切页后用来核实是否已写入。 */
export interface PersonaCreatePending {
  /** 本次提交使用的配置版本；内容相同的重试沿用它，配置已变时由主干返回 409。 */
  revision: string
  name: string
  model: string | null
  prompt: string
  /** 提交前列表中已有人格 ID，用于识别这次新建产生的人格。 */
  knownIds: string[]
}

/** 尚未提交的新建人格表单：站内切页后保留，创建成功或用户显式清空后再清除。 */
export interface PersonaCreateDraftState {
  open: boolean
  name: string
  model: string
  prompt: string
  /** 创建请求进行中：切页重建后据此禁用重复提交。 */
  submitting: boolean
  /** 结果不明确（如网络中断）的提交：核实前不重复写入。 */
  pending: PersonaCreatePending | null
  /** 最近一次创建失败的原因：共享保存，切页重建后的表单仍能看到真实错误。 */
  error: string
}
export const sharedPersonaCreateDraft: PersonaCreateDraftState = {
  open: false,
  name: '',
  model: '',
  prompt: '',
  submitting: false,
  pending: null,
  error: '',
}

/** 最近一次提示（如「上次创建已完成，已载入新人格」）：切页重建后仍然可见，直到用户再次操作。 */
export const sharedPersonaNotice: { text: string } = { text: '' }

/** 创建成功结果（供在途请求完成后已经重新挂载的人格页同步列表、配置版本与提示）。 */
export const sharedPersonaCreateOutcome: {
  version: number
  config: any
  personaId: string
  notice: string
} = {
  version: 0,
  config: null,
  personaId: '',
  notice: '',
}

/** 一次人格保存（含启用）的实际提交内容：回执到达时用于判断表单/草稿是否又被补写。 */
export interface PersonaSaveSubmission {
  name: string
  model: string | null
  prompt: string
}

/**
 * 每个目标人格各自的保存成功结果：挂载中的页面（包括保存发起页卸载后重建的页面）据此同步配置快照、
 * 当前聊天人格标记、草稿基线与提示。version/applied 让同一结果只应用一次；卸载期间到达的结果在下次挂载时补应用。
 * 状态按人格 id 分开存放：保存甲不得覆盖乙尚未完成的核对、锁与回执（P9/P10）。
 * configRevisionBefore 记录提交时使用的配置版本：挂载时若已读到更新的列表，只按内容更新草稿基线，
 * 不再用旧回执里的配置快照覆盖较新的读取结果。
 */
export interface PersonaSaveOutcomeState {
  version: number
  applied: number
  /** 正在向服务端核对最新配置的保存回执版本（0 表示没有待核对的结果）。 */
  verifying: number
  /** 自动核对重试已耗尽：保存按钮不再锁定，但保存前必须先重试核对，保留草稿。 */
  exhausted: boolean
  /** 最近一次核对失败的原因；恢复核对成功后清空。 */
  verifyError: string
  seq: number
  id: string
  config: any
  persona: any
  submitted: PersonaSaveSubmission | null
  configRevisionBefore: string
  /** 提交时的模块级配置读取代号：页面重建后局部计数会复位，不能拿旧编号与新页面的首次读取相等当作「未重读」。 */
  configReadAtSubmit: number
  /** 本次是否「保存并启用」：确认提示要根据最终真实的当前聊天人格给出。 */
  activate: boolean
  /** 最近一次提交的名称/模型快照（用于网络中断恢复后判断用户是否只补写了正文）。 */
  lastInflightSnapshot?: { name: string; model: string | null }
  notice: string
  /**
   * 从 POST 发出（提交发出）到响应落地或网络中断的全周期在途提交（按人格隔离）：
   * 第一笔成功响应还没交给界面前，即使切页组件卸载、选中别人格或改回原样，该记录也保留，
   * 防止另一窗口已确认的同名/默认模型被旧表单值二次保存覆盖。
   */
  inflightSubmit: PersonaInflightSubmit | null
  /**
   * 本次保存动作（点「保存」或「保存并启用」）尚未发出的提交意图：需要先等前一笔在途保存落定或完成核对。
   * 核对成功后完成这一次提交（回帖与提示只针对这一次操作）；单独点「重试核对」不会写入此意图。
   */
  pendingSaveIntent: PersonaPendingSaveIntent | null
}

export interface PersonaInflightSubmit {
  token: number
  seq: number
  name: string
  model: string | null
  prompt: string
  configRevision: string
  activate: boolean
  startedAt: number
}

export interface PersonaPendingSaveIntent {
  token: number
  name: string
  model: string | null
  prompt: string
  activate: boolean
  /** 前一笔在途提交时用户已补写的正文（用于合并正文而不是旧名称/模型）。 */
  basePromptAtClick: string
}

export function createPersonaSaveOutcome(): PersonaSaveOutcomeState {
  return {
    version: 0,
    applied: 0,
    verifying: 0,
    exhausted: false,
    verifyError: '',
    seq: 0,
    id: '',
    config: null,
    persona: null,
    submitted: null,
    configRevisionBefore: '',
    configReadAtSubmit: 0,
    activate: false,
    notice: '',
    inflightSubmit: null,
    pendingSaveIntent: null,
  }
}

/** 该人格是否有已经发出但尚未收到响应（或尚未处理完中断核对）的保存请求。 */
export function personaSubmitInFlight(outcome: PersonaSaveOutcomeState | undefined): boolean {
  return !!outcome?.inflightSubmit
}

/**
 * 生成草稿时的冲突保护：若该人格存在「提交发出后尚未完结的在途保存」，
 * 不能把本次提交前的旧名称/模型写进表单草稿（名称/模型改用最新服务端列表值，只保留补写的正文）。
 */
export function draftFieldsDuringInflight(
  draft: { name: string; model: string; prompt: string },
  latestMeta: { name: string; model: string },
  inflight: PersonaInflightSubmit | null | undefined,
): { name: string; model: string; prompt: string } {
  if (!inflight) return draft
  // 草稿与在途提交内容完全一致（是已提交未回执的快照，不是新编辑）：名称/模型全部以最新列表为准
  const sameAsInflight =
    draft.name.trim() === inflight.name.trim() &&
    (draft.model || null) === inflight.model
  if (sameAsInflight) return { name: latestMeta.name, model: latestMeta.model, prompt: draft.prompt }
  return { name: latestMeta.name, model: latestMeta.model, prompt: draft.prompt }
}

/** 按人格保存的最近一次回执：站内切页重建后仍保留，等待核对的结果不会因保存别人格而丢失。 */
export const sharedPersonaSaveOutcomes: Record<string, PersonaSaveOutcomeState> = {}

/** 正在应用的保存回执（按人格）：避免同一份回执被两个页面实例同时核对。 */
export const sharedPersonaApplyInFlight: Map<string, { version: number; promise: Promise<void> }> = new Map()

/**
 * 已发出但尚未收到响应落地的保存请求（按人格 id，跨组件卸载/切页保留）：
 * 覆盖「提交发出 → 切页 → 响应未知 → 回执到达或中断核对」的全周期，供表单草稿恢复与按钮锁判断。
 */
export interface SharedPersonaSubmitInFlight {
  token: number
  name: string
  model: string | null
  prompt: string
  activate: boolean
  startedAt: number
}
export const sharedPersonaSubmitInFlight: Map<string, SharedPersonaSubmitInFlight> = new Map()

/** 本次保存动作在核对完成后仍需继续执行的原目标提交意图（按人格隔离）。 */
export interface SharedPersonaSaveIntent {
  token: number
  prompt: string
  activate: boolean
  /** 用户在点击保存时看到的名称/模型（仅用于判断是否新编辑过名称模型）。 */
  draftName: string
  draftModel: string
}
export const sharedPersonaSaveIntents: Map<string, SharedPersonaSaveIntent> = new Map()

/**
 * 有在途保存请求时恢复草稿的安全字段：保留本地草稿当前名称/模型与补写正文（不能提前用服务端旧列表覆盖，否则「写入前暂扣」会丢用户已提交的新名称）。
 * 防覆盖由「在途期间锁住保存按钮（正文输入不锁）」与「回执到达后核对最新列表合并名称模型」共同保证（P4 与 R24A/B 均成立）。
 */
export function draftFieldsUnderInFlight(
  draft: { name: string; model: string; prompt: string },
  _listMeta: { name: string; model: string },
  inflight: SharedPersonaSubmitInFlight | undefined,
): { name: string; model: string; prompt: string } {
  void _listMeta
  return { name: draft.name, model: draft.model, prompt: draft.prompt }
}

/** 该人格是否因核对未完成而暂时禁止保存（重试耗尽后允许保存，由保存动作先重试核对）。 */
export function personaVerifyBlocked(outcome: PersonaSaveOutcomeState | undefined): boolean {
  if (!outcome) return false
  if (!outcome.version || outcome.version === outcome.applied) return false
  return outcome.verifying > 0 && !outcome.exhausted
}

/** 该人格是否有自动核对已耗尽、尚未应用的回执：保存前必须先重试核对，保留草稿。 */
export function personaVerifyExhausted(outcome: PersonaSaveOutcomeState | undefined): boolean {
  if (!outcome) return false
  return !!outcome.version && outcome.version !== outcome.applied && outcome.exhausted === true
}

/**
 * 结果是否已落后于当前配置：当前配置版本既不等于提交前的基线、也不等于本次结果产生的版本，
 * 说明期间已有新的配置写入（例如切页重读、同一页面或另一窗口的后续保存/删除）。
 * 此时旧回执只能用于核对，不得再覆盖较新的列表、当前标记、草稿基线与提示。
 */
export function personaOutcomeOutdated(before: string, after: string, current: string): boolean {
  if (!before || !after || !current) return false
  return current !== before && current !== after
}

/**
 * 同一页面内人格变更操作（保存/启用/删除）的发起顺序与已应用序号。
 * 配置版本是内容哈希，来回切换人格或改回原内容时版本可能回到旧值，不能只靠版本判断新旧；
 * 更晚发起的操作结果先被应用后，旧回执必须丢弃，不得再改回旧列表、当前标记与提示。
 */
export interface PersonaMutationOrder {
  started: number
  applied: number
}
export const sharedPersonaMutationOrder: PersonaMutationOrder = { started: 0, applied: 0 }

/**
 * 每个目标人格最近一次已应用的变更序号：旧回执被跳过时，只有该目标没有被更晚的操作结果覆盖，
 * 才能安全地把它的草稿基线推进到本次保存结果（否则会把更新的基线改回旧值）。
 */
export const sharedPersonaTargetSeq = new Map<string, number>()
export function notePersonaTargetApplied(
  id: string,
  seq: number,
  map: Map<string, number> = sharedPersonaTargetSeq,
): void {
  if (!id || !seq) return
  if (seq > (map.get(id) ?? 0)) map.set(id, seq)
}
export function personaTargetSuperseded(
  id: string,
  seq: number,
  map: Map<string, number> = sharedPersonaTargetSeq,
): boolean {
  if (!id || !seq) return false
  return (map.get(id) ?? 0) > seq
}

/**
 * 模块级配置读取代号：每次真正应用一份配置列表（首次读取、刷新、创建/保存结果）就递增。
 * 组件卸载重建后局部计数从 0 重来，只有这个全局序号能确认「保存之后页面是否重新读过列表」。
 */
export const sharedPersonaConfigReads: { seq: number } = { seq: 0 }
export function notePersonaConfigRead(read: { seq: number } = sharedPersonaConfigReads): number {
  read.seq += 1
  return read.seq
}
export function personaConfigReadSeq(read: { seq: number } = sharedPersonaConfigReads): number {
  return read.seq
}

/** 保存回执到达时，页面是否已经读到/正在读取比回执更晚的列表，不能再用回执快照覆盖。 */
export function personaSaveKeptLatestList(input: {
  skipConfig?: boolean
  reading?: boolean
  readAtSubmit: number
  readNow: number
}): boolean {
  return !!input.skipConfig || !!input.reading || input.readAtSubmit !== input.readNow
}

/**
 * 保存回执到达时是否还需要向服务端核对一次配置：
 * 提交后列表已被重新读取/正在读取，而这份读取的版本与回执不同（可能读到写入之前的旧列表），
 * 或回执本身没带配置快照。核对完成前，该人格不能拿表单/草稿里的旧字段提交。
 */
export function personaSaveNeedsVerify(input: {
  keptList: boolean
  hasOutcomeConfig: boolean
  currentRevision: string
  outcomeRevision: string
}): boolean {
  if (!input.keptList) return false
  if (!input.hasOutcomeConfig) return true
  return input.currentRevision !== input.outcomeRevision
}

/**
 * 最新列表里该人格的名称与模型。人格存在但未指定专属模型（列表不带 model 或为空）时，
 * 模型一律按空串（跟随默认）处理，不能沿用旧回执里的模型值。
 */
export function personaListMeta(meta: any, fallback: { name: string; model: string }): { name: string; model: string } {
  if (!meta || typeof meta !== 'object') return { name: fallback.name, model: fallback.model }
  return {
    name: String(meta.name ?? fallback.name),
    model: typeof meta.model === 'string' ? meta.model : '',
  }
}

/** 保存回执应用到表单时的字段值（model 用空串表示跟随默认模型）。 */
export interface PersonaFormFields {
  name: string
  model: string
  prompt: string
}

/**
 * 按字段应用保存回执：
 * - 表单字段仍等于本次提交值（用户没有在保存后重新改过它）时跟随服务端；
 *   preferLatest 表示页面已读到更新的列表，名称/模型必须采用最新列表里的值，
 *   旧回执不能把另一窗口恢复的名称/模型写回表单（否则用户只补写正文就会覆盖它们）；
 * - 表单字段与提交值不同，说明用户在保存后又有新输入/补写，保留用户输入。
 * 正文一律采用本次已写入的保存结果作为未补写字段的基线。
 */
export function mergePersonaSavedFields(
  current: PersonaFormFields,
  submitted: PersonaSaveSubmission,
  saved: PersonaFormFields,
  latest: PersonaFormFields,
  preferLatest: boolean,
): PersonaFormFields {
  const server = preferLatest ? latest : saved
  const submittedModel = submitted.model ?? null
  return {
    name: current.name.trim() === submitted.name ? server.name : current.name,
    model: (current.model || null) === submittedModel ? server.model : current.model,
    prompt: current.prompt === submitted.prompt ? saved.prompt : current.prompt,
  }
}

/** 开始一次人格变更操作（保存/启用/删除），领取递增序号。 */
export function startPersonaMutation(order: PersonaMutationOrder = sharedPersonaMutationOrder): number {
  order.started += 1
  return order.started
}

/** 应用结果前核对：已有更晚发起的操作结果先被应用时返回 false（过期），否则登记为已应用。 */
export function applyPersonaMutation(seq: number, order: PersonaMutationOrder = sharedPersonaMutationOrder): boolean {
  if (seq <= 0) return true
  if (seq < order.applied) return false
  if (seq > order.applied) order.applied = seq
  return true
}

/**
 * 删除人格的进行中与最终结果：请求可能在切页后完成，挂载中的页面据此继续锁住目标人格、
 * 应用删除后的列表、推进草稿配置版本并显示成功或失败原因。
 */
export const sharedPersonaDelete: {
  version: number
  applied: number
  seq: number
  status: 'idle' | 'pending' | 'done' | 'failed'
  id: string
  name: string
  configRevisionBefore: string
  revisionAfter: string
  config: any
  error: string
  notice: string
} = {
  version: 0,
  applied: 0,
  seq: 0,
  status: 'idle',
  id: '',
  name: '',
  configRevisionBefore: '',
  revisionAfter: '',
  config: null,
  error: '',
  notice: '',
}

/** 草稿的配置版本始终保留首次形成草稿时的基线，不随后续列表刷新或新建人格自动前移。 */
export function draftConfigRevisionFor(existing: PersonaDraftState | undefined, current: string): string {
  return existing?.configRevision ?? current
}

/** 草稿的正文版本同理保留首次形成草稿时的基线。 */
export function draftPromptRevisionFor(existing: PersonaDraftState | undefined, current: string): string {
  return existing?.promptRevision ?? current
}

export interface CreateSubmission {
  name: string
  model: string | null
  prompt: string
}

/** 两次提交是否提交了完全相同的内容（名称按去空白比较）。 */
export function sameCreateSubmission(a: CreateSubmission, b: CreateSubmission): boolean {
  return a.name.trim() === b.name.trim() && (a.model ?? null) === (b.model ?? null) && a.prompt === b.prompt
}

/**
 * 决定本次提交沿用哪份待核对记录。
 * 内容与上次相同：沿用旧记录的配置版本与提交前列表，写入已发生时主干返回 409，绝不重复创建。
 * 内容已修改：换成本次提交的记录（版本取当前列表快照），核实与重试都按真正提交的这一版内容进行。
 */
export function pendingForSubmit(
  existing: PersonaCreatePending | null,
  next: PersonaCreatePending,
): PersonaCreatePending {
  if (existing && sameCreateSubmission(existing, next)) return existing
  return next
}

/** 提交失败后如何处理待核对记录：409 交给核实，5xx 与网络中断视为结果未知，其余 4xx 明确未写入。 */
export function createFailureAction(status: number): 'verify' | 'keep' | 'clear' {
  if (status === 409) return 'verify'
  if (status === 0 || status >= 500) return 'keep'
  return 'clear'
}

/** 候选人格是否就是这次提交写入的那一份：名称、模型与正文都要一致，仅模板相同不足以核销。 */
export function matchesPendingCreate(
  candidate: { name?: unknown; model?: unknown },
  prompt: string,
  pending: CreateSubmission,
): boolean {
  const name = typeof candidate?.name === 'string' ? candidate.name.trim() : ''
  if (!name || name !== pending.name.trim()) return false
  const model = typeof candidate?.model === 'string' ? candidate.model : null
  return model === (pending.model ?? null) && prompt === pending.prompt
}
