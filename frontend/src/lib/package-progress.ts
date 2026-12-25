/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

// 对齐主干 v0.1.34 core/ui/package-progress.js：从 /api/plugin-packages/progress 读取当前包安装/更新/卸载阶段、
// 已收字节、预计总字节与滑动窗口速度，下载期间不阻塞商店与插件管理页浏览。

export interface PackageProgressActive {
  id: string
  name: string
  action: 'install' | 'update' | 'uninstall' | string
  phase: 'preparing' | 'downloading' | 'verifying' | 'applying' | 'rollback' | string
  receivedBytes?: number
  totalBytes?: number
  bytesPerSecond?: number
}

export interface PackageProgressView {
  label: string
  percent: number | null
  sizeText: string
  speedText: string
}

export function packageSizeLabel(bytes: number): string {
  const value = Number.isFinite(bytes) && bytes > 0 ? bytes : 0
  if (value < 1024) return Math.floor(value) + ' B'
  if (value < 1024 ** 2) return (value / 1024).toFixed(1) + ' KB'
  if (value < 1024 ** 3) return (value / 1024 ** 2).toFixed(1) + ' MB'
  return (value / 1024 ** 3).toFixed(2) + ' GB'
}

const PHASE_LABELS: Record<string, string> = {
  preparing: '正在准备',
  downloading: '正在下载',
  verifying: '正在校验',
  rollback: '正在回滚',
}
const ACTION_LABELS: Record<string, string> = { install: '安装', update: '更新', uninstall: '卸载' }

export function packageProgressView(progress: PackageProgressActive | null | undefined): PackageProgressView | null {
  if (!progress) return null
  const transfer = progress.phase === 'downloading'
  const total = Number.isFinite(progress.totalBytes) && (progress.totalBytes ?? 0) > 0 ? Number(progress.totalBytes) : 0
  const received = Math.max(0, Number(progress.receivedBytes) || 0)
  const speed = Math.max(0, Number(progress.bytesPerSecond) || 0)
  const percent = transfer && total ? Math.min(100, Math.floor((received / total) * 100)) : null
  const stage = PHASE_LABELS[progress.phase] || '正在' + (ACTION_LABELS[progress.action] || '处理')
  return {
    label: stage + ' ' + (progress.name || progress.id),
    percent,
    sizeText: transfer ? packageSizeLabel(received) + (total ? ' / ' + packageSizeLabel(total) : '') : '',
    speedText: transfer && speed > 0 ? packageSizeLabel(speed) + '/s' : transfer ? packageSizeLabel(0) + '/s' : '',
  }
}