/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

type UnauthorizedListener = () => void
const unauthorizedListeners = new Set<UnauthorizedListener>()

/** 注册全局 401 监听：任意子视图收到未登录响应时由顶层统一切回登录页。 */
export function onUnauthorized(listener: UnauthorizedListener) {
  unauthorizedListeners.add(listener)
  return () => { unauthorizedListeners.delete(listener) }
}

export function notifyUnauthorized() {
  for (const listener of unauthorizedListeners) listener()
}

/** 统一请求封装：始终同源带 Cookie，错误统一抛 ApiError。 */
export async function api<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  })
  const text = await response.text()
  let data: any = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = null
    }
  }
  if (!response.ok) {
    if (response.status === 401 && path !== '/api/login') notifyUnauthorized()
    const message = (data && data.error) || response.statusText || "请求失败"
    throw new ApiError(response.status, String(message))
  }
  return data as T
}

export function post<T = unknown>(path: string, payload?: unknown, init: RequestInit = {}): Promise<T> {
  return api<T>(path, { ...init, method: 'POST', body: payload === undefined ? '' : JSON.stringify(payload) })
}
