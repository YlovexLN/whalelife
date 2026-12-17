/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

// 插件商店的安装计划来源校验与卸载说明。纯逻辑，便于在无浏览器环境下回归。

export interface CatalogLike {
  id?: string
  repository?: string | null
}

export interface PlanLike {
  id?: string
  repository?: string | null
  action?: string | null
  version?: string | null
  planKey?: string | null
}

function ref(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** 目录条目与审核计划必须来自同一仓库。两者都缺失仓库信息时视为无法证明，不算匹配。 */
export function sameRepository(entryRepository: unknown, planRepository: unknown): boolean {
  const entry = ref(entryRepository)
  const plan = ref(planRepository)
  return Boolean(entry) && Boolean(plan) && entry === plan
}

/**
 * 社区计划只有同时满足以下条件才允许挂到目录条目上（可一键安装）：
 * 1. 与目录条目同 ID；
 * 2. 与目录条目来自同一仓库（同 ID 异仓库的计划不能复用）；
 * 3. 安装动作必须带版本与 planKey，否则不是可执行的计划。
 * 这对应旧控制台 plugin-store.js 的 localPlan 判定。
 */
export function communityPlanFor<T extends PlanLike>(
  entry: CatalogLike & { id: string },
  plans: readonly T[],
): T | null {
  const plan = plans.find((item) => item.id === entry.id) ?? null
  if (!plan) return null
  if (!sameRepository(entry.repository, plan.repository)) return null
  if (plan.action === 'install' && (!ref(plan.version) || !ref(plan.planKey))) return null
  return plan
}

/**
 * 目录里已存在同 ID 条目、但计划来自另一个仓库的条目 ID 集合。
 * 这类条目不应再单列一张计划卡，也不应提供一键安装，避免出现歧义入口。
 */
export function repositoryConflictIds(
  entries: readonly (CatalogLike & { id: string })[],
  plans: readonly PlanLike[],
): Set<string> {
  const ids = new Set<string>()
  for (const entry of entries) {
    if (plans.some((plan) => plan.id === entry.id && !sameRepository(entry.repository, plan.repository))) {
      ids.add(entry.id)
    }
  }
  return ids
}

export interface UpdateNoticeLike {
  id: string
  runtimeId?: string
  repository?: string | null
  installedVersion?: string | null
  source: 'official' | 'community'
}

/**
 * 更新通知必须同时满足来源、ID、仓库与已装版本，避免把乙仓库的更新挂到甲仓库的卡片上。
 * 对应旧控制台 plugin-updates.js 按仓库与版本过滤更新的行为。
 */
export function matchingUpdate<T extends UpdateNoticeLike>(
  notices: readonly T[],
  source: 'official' | 'community',
  id: string,
  runtimeId: string,
  repository: string,
  installedVersion: string,
): T | null {
  return (
    notices.find(
      (item) =>
        item.id === id &&
        item.source === source &&
        (source === 'community' || !item.runtimeId || item.runtimeId === runtimeId) &&
        sameRepository(repository, item.repository) &&
        (!item.installedVersion || !installedVersion || item.installedVersion === installedVersion),
    ) ?? null
  )
}

export interface NamedPluginLike { id: string; name?: string }

export interface RemovalBackupLike {
  directory?: string | null
  fileCount?: number | null
  extraPlugins?: NamedPluginLike[] | null
}

/** 卸载确认里的备份说明：备份文件数与目录，以及会一并备份并卸载的额外子插件。 */
export function removalBackupNotes(backup?: RemovalBackupLike | null): string[] {
  if (!backup || typeof backup !== 'object') return []
  const notes: string[] = []
  if (typeof backup.fileCount === 'number' && Number.isFinite(backup.fileCount)) {
    const directory = ref(backup.directory)
    notes.push('先备份 ' + String(backup.fileCount) + ' 个程序文件' + (directory ? '（备份目录 ' + directory + '）' : ''))
  }
  const extra = Array.isArray(backup.extraPlugins) ? backup.extraPlugins.filter((item) => item && typeof item.id === 'string') : []
  if (extra.length) {
    notes.push('额外添加的子插件也会备份并卸载：' + extra.map((item) => ref(item.name) || item.id).join('、'))
  }
  return notes
}
