/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

// 记忆检索分页的纯逻辑：页码、偏移与每页条数校验（与旧控制台一致：每页 1–100，默认 25）。

export const DEFAULT_PAGE_SIZE = 25
export const MIN_PAGE_SIZE = 1
export const MAX_PAGE_SIZE = 100

export function isValidPageSize(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= MIN_PAGE_SIZE && value <= MAX_PAGE_SIZE
}

/** 读取到的每页条数不合法时回退到默认值，避免 0 或超大值把请求打断。 */
export function normalizePageSize(value: unknown, fallback = DEFAULT_PAGE_SIZE): number {
  return isValidPageSize(value) ? value : fallback
}

export function pageForOffset(offset: number, limit: number): number {
  if (!Number.isFinite(offset) || offset < 0 || !isValidPageSize(limit)) return 1
  return Math.floor(offset / limit) + 1
}

export function offsetForPage(page: number, limit: number): number {
  if (!Number.isFinite(page) || page < 1 || !isValidPageSize(limit)) return 0
  return Math.floor(page - 1) * limit
}

/** 页码列表：页数不多时全列出，多时只保留首页、临近页与末页，中间用省略号表示。 */
export function pageNumbers(current: number, pages: number): number[] {
  if (!Number.isFinite(pages) || pages <= 0) return []
  const last = Math.floor(pages)
  const active = Number.isFinite(current) ? Math.min(Math.max(1, Math.floor(current)), last) : 1
  if (last <= 7) return Array.from({ length: last }, (_, index) => index + 1)
  return [...new Set([1, active - 1, active, active + 1, last].filter((value) => value >= 1 && value <= last))].sort((a, b) => a - b)
}
