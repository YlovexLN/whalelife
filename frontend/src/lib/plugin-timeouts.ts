/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

// 插件调用超时（高级）：与旧版 core/ui/plugin-timeouts.js 使用同一 /api/plugin-runtime 契约。
// 保存值（配置文件里的 callTimeoutMs / callTimeouts）与运行值（activeGlobalMs / activeCallTimeouts）
// 分开显示：全局值保存后要重启宿主才生效，单插件覆盖保存后按需重载生效。

export interface TimeoutBounds {
  min: number
  max: number
}

export interface PluginTimeoutView {
  revision: string
  callTimeoutMs: number
  defaultCallTimeoutMs: number
  bounds: TimeoutBounds
  callTimeouts: Record<string, number>
  activeGlobalMs: number
  activeCallTimeouts?: Record<string, number>
}

export interface PluginTimeoutInfo {
  own?: number
  live?: number
  tip: string
  pending: boolean
  followGlobalMs: number
}

function hasOwn(value: any, key: string): boolean {
  return !!value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, key)
}

/** 单个插件的保存值、运行值与输入框提示。 */
export function pluginTimeoutInfo(data: any, id: string): PluginTimeoutInfo {
  const own = hasOwn(data?.callTimeouts, id) ? Number(data.callTimeouts[id]) : undefined
  const live = hasOwn(data?.activeCallTimeouts, id) ? Number(data.activeCallTimeouts[id]) : undefined
  const activeGlobalMs = Number(data?.activeGlobalMs ?? data?.callTimeoutMs ?? 0)
  const tip =
    '留空跟随当前全局值（' + activeGlobalMs + ' 毫秒）' +
    (live === undefined ? '' : '，运行中的进程按 ' + live + ' 毫秒')
  const base = own === undefined ? activeGlobalMs : own
  return { own, live, tip, pending: live !== undefined && live !== base, followGlobalMs: activeGlobalMs }
}

/** 运行中的插件保存后会重载（由服务端在同一次请求里完成）；未运行的插件下次启动时生效。 */
export function pluginTimeoutWillReload(data: any, plugin: any): boolean {
  const id = String(plugin?.id ?? '')
  if (!id) return false
  if (data?.activeCallTimeouts && typeof data.activeCallTimeouts === 'object') {
    return hasOwn(data.activeCallTimeouts, id)
  }
  return plugin?.status === 'active'
}

export interface TimeoutParseResult {
  ok: boolean
  value: number | null
  error: string
}

/** 解析输入框：单插件允许留空（跟随全局，提交 null）；全局必填。 */
export function parsePluginTimeout(raw: string, bounds: TimeoutBounds, allowEmpty: boolean): TimeoutParseResult {
  const text = String(raw ?? '').trim()
  if (text === '') {
    if (allowEmpty) return { ok: true, value: null, error: '' }
    return { ok: false, value: null, error: '请填写调用时长（毫秒）。' }
  }
  const value = Number(text)
  const min = Number(bounds?.min ?? 0)
  const max = Number(bounds?.max ?? Number.MAX_SAFE_INTEGER)
  if (!Number.isFinite(value) || !Number.isSafeInteger(value) || value < min || value > max) {
    return { ok: false, value: null, error: '请填写 ' + min + '–' + max + ' 之间的整数毫秒。' }
  }
  return { ok: true, value, error: '' }
}

/** 数字输入框处于 badInput（如只输了 1e 或 -）时，浏览器 value 返回空串但绝不应当作「清空跟随全局」提交。 */
export function timeoutBadInputError(): string {
  return '数字尚未输入完整，请补全整数毫秒（或真正清空恢复跟随全局）后再保存。'
}

/** 判断输入框是否是「未输完的数字」（DOM validity.badInput），隔离 DOM 便于纯函数测试。 */
export function isTimeoutBadInput(input: { validity?: { badInput?: boolean } } | null | undefined): boolean {
  return input?.validity?.badInput === true
}

export function timeoutFieldValue(value: number | null | undefined): string {
  return value === undefined || value === null ? '' : String(value)
}

export interface TimeoutDraftField {
  draft: string
  base: string
}

/**
 * 保存/重读后同步单个输入框：没改过的字段跟随服务端；改过的字段若服务端也变了就标冲突
 * （保留草稿、不更新版本号，要求重开窗口核对，避免覆盖别人的修改）。
 */
export function mergeTimeoutField(
  field: TimeoutDraftField,
  fresh: string,
): { field: TimeoutDraftField; conflict: boolean } {
  if (field.draft === field.base) return { field: { draft: fresh, base: fresh }, conflict: false }
  if (fresh !== field.base) return { field, conflict: true }
  return { field, conflict: false }
}

/** 保存回执里该插件的实际结果：区分已保存并重载 / 重载失败 / 未确认重载 / 仅保存。 */
export function pluginTimeoutSaveOutcome(saved: any, id: string, reload: boolean): { text: string; failed: boolean; error: string } {
  const result = Array.isArray(saved?.reloaded) ? saved.reloaded.find((item: any) => item?.id === id) : undefined
  if (result?.ok) return { text: '已保存并重载', failed: false, error: '' }
  if (result) return { text: '已保存，重载失败', failed: true, error: String(result?.error ?? '') }
  if (reload) return { text: '已保存，未确认重载', failed: false, error: '' }
  return { text: '已保存', failed: false, error: '' }
}
