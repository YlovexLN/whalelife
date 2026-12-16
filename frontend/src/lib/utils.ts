/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

/** 统一合并 Tailwind 类名，保证覆盖顺序可预期。 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
