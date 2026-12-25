/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { reactive } from 'vue'
import { api } from '@/lib/api'
import type { PackageProgressActive } from '@/lib/package-progress'

// 模块级共享的包下载进度快照：顶部进度条与卡片状态共用一份读取，避免多实例各自轮询。
export const sharedPackageProgress = reactive<{ active: PackageProgressActive | null; localBusy: string }>({
  active: null,
  localBusy: '',
})

let timer: ReturnType<typeof setTimeout> | null = null
let refs = 0
let controller: AbortController | null = null

async function sample() {
  if (timer) clearTimeout(timer)
  timer = null
  if (controller) controller.abort()
  const local = new AbortController()
  controller = local
  try {
    const data = await api<{ active: PackageProgressActive | null }>('/api/plugin-packages/progress', { signal: local.signal })
    if (controller !== local) return
    if (data && 'active' in data) sharedPackageProgress.active = data.active || null
  } catch {
    // 进度采样失败不影响原始安装/更新 POST 的状态；由操作本身的响应报错。
  } finally {
    if (controller === local) {
      controller = null
      if (refs > 0) timer = setTimeout(sample, sharedPackageProgress.active ? 750 : 4000)
    }
  }
}

export function startPackageProgressWatch() {
  refs += 1
  if (refs === 1) void sample()
}

export function stopPackageProgressWatch() {
  refs = Math.max(0, refs - 1)
  if (refs === 0) {
    if (timer) clearTimeout(timer)
    timer = null
    controller?.abort()
    controller = null
  }
}