/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

// 人格导入导出的浏览器辅助与纯逻辑（对齐主干 core/ui/persona-transfer.js 的单次授权流程）。
// 授权始终由主干 /api/persona/transfer 按次发放与消费；这里不缓存 ticket，也不保存任何常驻权限。

export const MAX_TRANSFER_FILE_BYTES = 4 * 1024 * 1024
export const PERSONA_PROMPT_MAX_BYTES = 32768
export const PERSONA_TRANSFER_UNSAVED = '该人格有未保存的修改，请先在编辑它的窗口保存或放弃修改。'

function readPageTab(): string {
  if (typeof document === 'undefined') return ''
  const meta = document.querySelector('meta[name="wl-persona-tab"]')
  if (!meta) return ''
  const value = (meta as HTMLMetaElement).content || ''
  // 取走后立即移出文档，避免被任何插件页面读取。
  meta.remove()
  return /^[0-9a-f]{32}$/.test(value) ? value : ''
}

/** 当前控制台页面的单次人格操作票据；首次加载后固定，页面刷新才会更换。 */
export const personaTransferTab = readPageTab()

export interface TransferPlugin {
  id: string
  name: string
  instance: string
  canImport: boolean
  canExport: boolean
}

export interface TransferRecord {
  at: string
  plugin: string
  action: 'import' | 'export'
  persona: string
  result: string
}

export interface EncodedTransferFile {
  filename: string
  data: string
}

export async function encodeTransferFile(file: { name?: string; size?: number; arrayBuffer(): Promise<ArrayBuffer> } | null | undefined): Promise<EncodedTransferFile> {
  if (!file || typeof file.size !== 'number' || file.size <= 0 || file.size > MAX_TRANSFER_FILE_BYTES) {
    throw new Error('请选择不超过 4 MiB 的非空文件。')
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  let raw = ''
  for (let i = 0; i < bytes.length; i += 32768) {
    raw += String.fromCharCode(...bytes.subarray(i, i + 32768))
  }
  return { filename: file.name || 'persona.json', data: btoa(raw) }
}

/** 将导出结果解码为可下载的字节；文件名由服务端校验过，这里只做基础防护。 */
export function decodeTransferDownload(result: { filename?: unknown; data?: unknown } | null | undefined): { filename: string; bytes: Uint8Array } {
  if (!result || typeof result.filename !== 'string' || !result.filename || typeof result.data !== 'string') {
    throw new Error('导出结果无效，请重试。')
  }
  const filename = result.filename.split(/[\\/]/).pop() || 'persona-export.bin'
  const binary = atob(result.data)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return { filename, bytes }
}

/** 校验待确认创建的人格草稿，返回错误文案；无错误返回空串。 */
export function validateImportDraft(name: string, prompt: string, existingNames: string[]): string {
  const trimmed = name.trim()
  if (!trimmed || !prompt.trim()) return '请填写名称和提示词。'
  if ([...trimmed].length > 100) return '人格名称最多 100 个字符。'
  if (new TextEncoder().encode(prompt).length > PERSONA_PROMPT_MAX_BYTES) {
    return '请填写名称和提示词。提示词不能超过 32 KiB。'
  }
  if (existingNames.some((existing) => existing.trim() === trimmed)) return '已有人格使用这个名称，请换一个。'
  return ''
}

// 导入成功后的配置快照是否只是多了一个新人格（其余旧人格的名称/模型未被其他窗口改动）。
export function onlyPersonaAdded(before: any, after: any): boolean {
  const oldList = Array.isArray(before?.personas) ? before.personas : []
  const newList = Array.isArray(after?.personas) ? after.personas : []
  if (newList.length !== oldList.length + 1) return false
  const map = new Map(newList.map((item: any) => [item.id, item]))
  if (oldList.some((item: any) => !map.has(item.id))) return false
  return oldList.every((item: any) => {
    const fresh: any = map.get(item.id)
    return fresh && fresh.name === item.name && (fresh.model ?? null) === (item.model ?? null)
  })
}

export function availableTransferDirections(plugins: TransferPlugin[]): Array<'import' | 'export'> {
  const list: Array<'import' | 'export'> = []
  if (plugins.some((plugin) => plugin.canImport)) list.push('import')
  if (plugins.some((plugin) => plugin.canExport)) list.push('export')
  return list
}

export function pluginsForDirection(plugins: TransferPlugin[], direction: 'import' | 'export'): TransferPlugin[] {
  return plugins.filter((plugin) => (direction === 'export' ? plugin.canExport : plugin.canImport))
}

// ---- 多窗口编辑互斥（对齐旧版 navigator.locks + BroadcastChannel 检测） ----
function randomCheck(): string {
  const bytes = new Uint8Array(16)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') crypto.getRandomValues(bytes)
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

const dirtyPersonas = new Set<string>()
const heldLocks = new Map<string, () => void>()
let editChannel: BroadcastChannel | null = null
const LOCK_PREFIX = 'whalelife.persona-edit.'

function ensureEditChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel !== 'function') return null
  if (!editChannel) {
    editChannel = new BroadcastChannel('whalelife.persona-edits')
    editChannel.addEventListener('message', (event: MessageEvent) => {
      const data = event?.data
      if (data && typeof data.id === 'string' && typeof data.check === 'string' && dirtyPersonas.has(data.id)) {
        editChannel?.postMessage({ blocked: data.check })
      }
    })
  }
  return editChannel
}

/** 标记本窗口是否正在编辑某个人格（有未保存修改）；dirty 时持有共享锁，供其他窗口导出前检测。 */
export function markPersonaEditing(id: string, editing: boolean): void {
  if (!id) return
  const channel = ensureEditChannel()
  if (editing) {
    if (heldLocks.has(id)) return
    dirtyPersonas.add(id)
    if (typeof navigator !== 'undefined' && navigator.locks) {
      let release: () => void = () => {}
      const hold = new Promise<void>((resolve) => {
        release = resolve
      })
      heldLocks.set(id, () => {
        release()
        heldLocks.delete(id)
      })
      try {
        navigator.locks
          .request(LOCK_PREFIX + id, { mode: 'shared' }, () => hold)
          .catch(() => {
            // 浏览器不支持共享锁时，等待广播回退即可。
            heldLocks.delete(id)
          })
      } catch {
        heldLocks.delete(id)
      }
    }
  } else {
    heldLocks.get(id)?.()
    dirtyPersonas.delete(id)
  }
  void channel
}

/** 检查其他窗口是否正在编辑该人格（有未保存修改）：导出与删除前都先确认。 */
export async function checkPersonaEditing(id: string): Promise<void> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
  if (locks) {
    const available = await locks.request(LOCK_PREFIX + id, { ifAvailable: true }, (lock) => !!lock)
    if (!available) throw new Error(PERSONA_TRANSFER_UNSAVED)
  } else {
    const channel = ensureEditChannel()
    if (!channel) throw new Error('当前浏览器无法核对其他窗口的编辑状态，请更换浏览器后再试。')
    const check = randomCheck()
    let blocked = false
    const receive = (event: MessageEvent) => {
      if (event?.data?.blocked === check) blocked = true
    }
    channel.addEventListener('message', receive)
    try {
      channel.postMessage({ check, id })
      await new Promise((resolve) => setTimeout(resolve, 180))
    } finally {
      channel.removeEventListener('message', receive)
    }
    if (blocked) throw new Error(PERSONA_TRANSFER_UNSAVED)
  }
  if (dirtyPersonas.has(id)) throw new Error(PERSONA_TRANSFER_UNSAVED)
}

/** 导出前检查：未保存修改、配置版本一致、其他窗口没有正在编辑同一个人格。 */
export async function checkPersonaExportable(
  id: string,
  options: { dirty: boolean; draftConfigRevision?: string; currentConfigRevision: string },
): Promise<void> {
  if (options.dirty) throw new Error(PERSONA_TRANSFER_UNSAVED)
  if (
    options.currentConfigRevision !== '' &&
    options.draftConfigRevision &&
    options.draftConfigRevision !== options.currentConfigRevision
  ) {
    throw new Error('配置已更改，请重新读取人格后再导出。')
  }
  await checkPersonaEditing(id)
}

/** 触发浏览器下载（仅浏览器环境使用）。 */
export function triggerDownload(filename: string, bytes: Uint8Array): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') throw new Error('当前环境无法下载文件。')
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const url = URL.createObjectURL(new Blob([copy.buffer], { type: 'application/octet-stream' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  try {
    link.click()
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
