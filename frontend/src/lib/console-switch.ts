/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

// 新旧控制台换版（顶栏 / 侧栏入口）保护：有未发送的图文时先提示会丢失，用户可取消留在当前版本。
// 普通整页刷新不在本次范围内（主干同样会清空），这里只管换版跳转。

export interface ConsoleSwitchState {
  open: boolean
  href: string
  text: string
}

export const CONSOLE_SWITCH_LOSS_TEXT = '当前有未发送的配文或图片，切换控制台后会丢失。'

export function emptyConsoleSwitchState(): ConsoleSwitchState {
  return { open: false, href: '/', text: '' }
}

/** 返回 true 表示已拦截，等待用户确认；false 表示可直接按链接跳转。 */
export function requestConsoleSwitch(
  state: ConsoleSwitchState,
  href: string,
  hasUnsent: () => boolean,
): boolean {
  if (!hasUnsent()) return false
  state.open = true
  state.href = href
  state.text = CONSOLE_SWITCH_LOSS_TEXT
  return true
}

/** 用户确认换版：关闭提示并返回要跳转的地址。 */
export function confirmConsoleSwitch(state: ConsoleSwitchState): string {
  const href = state.href || '/'
  state.open = false
  return href
}

export function cancelConsoleSwitch(state: ConsoleSwitchState): void {
  state.open = false
}
