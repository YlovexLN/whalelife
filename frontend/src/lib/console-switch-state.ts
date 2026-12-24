/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

// 换版确认提示的共享响应式状态（顶栏、侧栏与确认框共用同一份）。

import { reactive } from 'vue'
import type { ConsoleSwitchState } from './console-switch'

export const sharedConsoleSwitch: ConsoleSwitchState = reactive({ open: false, href: '/', text: '' })
