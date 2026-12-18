/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

export const LEGACY_SESSION_KEY = 'whaleSession'
const LEGACY_SESSION_PATTERN = /^[a-zA-Z0-9_-]{1,100}$/

/** 读取旧控制台留在 localStorage 的会话 ID；格式不合法时忽略。 */
export function readLegacySessionId(storage: Pick<Storage, 'getItem'> | null | undefined): string {
  if (!storage) return ''
  try {
    const saved = storage.getItem(LEGACY_SESSION_KEY)
    return saved && LEGACY_SESSION_PATTERN.test(saved) ? saved : ''
  } catch {
    return ''
  }
}
