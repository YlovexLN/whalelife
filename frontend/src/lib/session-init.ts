/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

import { post } from './api'
import { LEGACY_SESSION_KEY, readLegacySessionId } from './legacy-session'

let initializing: Promise<string> | null = null

/**
 * 应用首次进入时统一处理 legacyId：在任何页面读取 /api/session/current 之前调用一次。
 * 主干已有明确当前会话时不会用旧值覆盖；只有服务器尚未记录选择时才采纳 whaleSession。
 */
export function ensureSessionInitialized(): Promise<string> {
  if (!initializing) {
    initializing = (async () => {
      const legacyId = readLegacySessionId(window.localStorage)
      const current = await post<{ id?: string }>('/api/session/current', legacyId ? { legacyId } : {})
      const id = typeof current?.id === 'string' ? current.id : ''
      if (id) {
        try {
          window.localStorage.setItem(LEGACY_SESSION_KEY, id)
        } catch {
          // 写不进 localStorage 不影响本次使用。
        }
      }
      return id
    })().catch((error) => {
      initializing = null
      throw error
    })
  }
  return initializing
}
