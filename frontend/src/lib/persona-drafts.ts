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

/** 尚未提交的新建人格表单：站内切页后保留，创建成功或用户显式清空后再清除。 */
export interface PersonaCreateDraftState {
  open: boolean
  name: string
  model: string
  prompt: string
  /** 创建请求进行中：切页重建后据此禁用重复提交。 */
  submitting: boolean
}
export const sharedPersonaCreateDraft: PersonaCreateDraftState = {
  open: false,
  name: '',
  model: '',
  prompt: '',
  submitting: false,
}

/** 草稿的配置版本始终保留首次形成草稿时的基线，不随后续列表刷新或新建人格自动前移。 */
export function draftConfigRevisionFor(existing: PersonaDraftState | undefined, current: string): string {
  return existing?.configRevision ?? current
}

/** 草稿的正文版本同理保留首次形成草稿时的基线。 */
export function draftPromptRevisionFor(existing: PersonaDraftState | undefined, current: string): string {
  return existing?.promptRevision ?? current
}
