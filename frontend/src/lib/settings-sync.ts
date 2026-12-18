/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

export const DOWNLOAD_MODE_VALUES = ['multi', 'auto', 'mirror', 'github', 'custom'] as const

export interface NetworkSettingsDraft {
  enabled: boolean
  url: string
  no_proxy: string
  download_mode: string
  mirror_url: string
}

function normalizeDownloadMode(value: unknown): string {
  return typeof value === 'string' && (DOWNLOAD_MODE_VALUES as readonly string[]).includes(value) ? value : 'multi'
}

/** 把 /api/network 的 settings 规范为表单草稿（缺失/非法值按界面默认值处理）。 */
export function networkDraftFrom(settings: any): NetworkSettingsDraft {
  return {
    enabled: settings?.enabled === true,
    url: typeof settings?.url === 'string' ? settings.url : '',
    no_proxy: typeof settings?.no_proxy === 'string' ? settings.no_proxy : '',
    download_mode: normalizeDownloadMode(settings?.download_mode),
    mirror_url: typeof settings?.mirror_url === 'string' ? settings.mirror_url : '',
  }
}

/** 两个网络表单状态是否等价（保存前会 trim 地址字段）。 */
export function sameNetworkDraft(left: NetworkSettingsDraft, right: NetworkSettingsDraft): boolean {
  return left.enabled === right.enabled
    && left.url.trim() === right.url.trim()
    && left.no_proxy.trim() === right.no_proxy.trim()
    && left.download_mode === right.download_mode
    && left.mirror_url.trim() === right.mirror_url.trim()
}

/** 控制台访问设置中会参与编辑的字段（地址不可用时按空值处理，与表单一致）。 */
export function accessSettingsState(data: any): { lanEnabled: boolean; address: string } {
  const interfaces = Array.isArray(data?.interfaces) ? data.interfaces : []
  const known = interfaces.some((item: any) => item && item.address === data?.address)
  return {
    lanEnabled: data?.lanEnabled === true,
    address: data?.address && known ? data.address : '',
  }
}

/** 两个访问设置快照的编辑字段是否相同。 */
export function sameAccessSettings(left: any, right: any): boolean {
  const a = accessSettingsState(left)
  const b = accessSettingsState(right)
  return a.lanEnabled === b.lanEnabled && a.address === b.address
}
