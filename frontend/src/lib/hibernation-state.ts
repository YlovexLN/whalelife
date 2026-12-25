/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { reactive } from 'vue'
import { api } from '@/lib/api'
import type { HibernationPluginState, HibernationSnapshot } from '@/lib/plugin-hibernation'

// 插件页与休眠弹窗共享的进程内存/休眠状态快照：
export const sharedHibernation = reactive<{ data: HibernationSnapshot | null; loaded: boolean; supported: boolean }>({
  data: null,
  loaded: false,
  supported: true,
})

let readSeq = 0
export async function refreshHibernationState(): Promise<HibernationSnapshot | null> {
  const seq = ++readSeq
  try {
    const data = await api<HibernationSnapshot>('/api/plugin-hibernation')
    if (seq === readSeq) {
      sharedHibernation.data = data
      sharedHibernation.loaded = true
      sharedHibernation.supported = true
    }
    return data
  } catch (err: any) {
    if (seq === readSeq && err?.status === 404) {
      sharedHibernation.supported = false
      sharedHibernation.loaded = true
    }
    return null
  }
}

export function hibernationPluginOf(id: string): HibernationPluginState | undefined {
  return sharedHibernation.data?.plugins.find((p) => p.id === id)
}