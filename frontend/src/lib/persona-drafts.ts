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
  /** 首次提交时使用的配置版本；重试沿用它，配置已变时由主干返回 409。 */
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
}
export const sharedPersonaCreateDraft: PersonaCreateDraftState = {
  open: false,
  name: '',
  model: '',
  prompt: '',
  submitting: false,
  pending: null,
}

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

/** 草稿的配置版本始终保留首次形成草稿时的基线，不随后续列表刷新或新建人格自动前移。 */
export function draftConfigRevisionFor(existing: PersonaDraftState | undefined, current: string): string {
  return existing?.configRevision ?? current
}

/** 草稿的正文版本同理保留首次形成草稿时的基线。 */
export function draftPromptRevisionFor(existing: PersonaDraftState | undefined, current: string): string {
  return existing?.promptRevision ?? current
}
