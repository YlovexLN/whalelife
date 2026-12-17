/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

// 与主干 core/model-config.ts 的公开契约保持一致：这里只做类型与草稿转换，不做校验。
export const MODEL_TYPES = ["chat", "embedding", "rerank", "image", "stt", "tts", "custom"] as const
export const MODEL_ROLES = ["chat", "embedding", "rerank", "image", "stt", "tts"] as const

export type ModelType = (typeof MODEL_TYPES)[number]

export const typeLabels: Record<string, string> = {
  chat: "对话",
  embedding: "向量",
  rerank: "重排",
  image: "图像",
  stt: "语音识别",
  tts: "语音合成",
  custom: "自定义",
}

export function typeLabel(type: string) {
  return typeLabels[type] ?? type
}

export const roleLabels: Record<string, string> = {
  chat: "对话模型",
  embedding: "向量模型",
  rerank: "重排模型",
  image: "图像模型",
  stt: "语音识别",
  tts: "语音合成",
}

// 主干 validProtocol 只要求小写字母开头；这里给出常见取值供选择，仍允许自定义。
export const PROTOCOLS = ["openai-compatible", "dashscope"] as const

export const REASONING_EFFORT_LEVELS = [
  { value: "minimal", label: "极低" },
  { value: "low", label: "低" },
  { value: "medium", label: "中" },
  { value: "high", label: "高" },
  { value: "xhigh", label: "更高" },
  { value: "max", label: "最高" },
] as const

export const DEEPSEEK_REASONING_EFFORT_LEVELS = [
  { value: "low", label: "低" },
  { value: "high", label: "高" },
  { value: "max", label: "最高" },
] as const

export interface ReasoningCompatibility {
  response_field?: string
  request_field?: string
  fill_missing?: boolean
}

export interface PluginModelPreset {
  id: string
  owner: string
  label: string
  types: string[]
  protocol: string
  baseUrl: string
  mark?: string
  note?: string
}

export function normalizeReasoningCompatibility(value: unknown): ReasoningCompatibility | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const source = value as Record<string, unknown>
  const next: ReasoningCompatibility = {}
  if (typeof source.response_field === "string" && source.response_field.trim())
    next.response_field = source.response_field.trim()
  if (typeof source.request_field === "string" && source.request_field.trim())
    next.request_field = source.request_field.trim()
  if (source.fill_missing === true) next.fill_missing = true
  return Object.keys(next).length ? next : null
}

export function reasoningCompatibilitySummary(value: unknown): string {
  const mapping = normalizeReasoningCompatibility(value)
  if (!mapping) return "未配置（使用默认思考字段识别）"
  const parts: string[] = []
  if (mapping.response_field || mapping.request_field) {
    parts.push(
      "读取 " + (mapping.response_field || "默认字段") + " → 回传 " + (mapping.request_field || "reasoning_content"),
    )
  }
  if (mapping.fill_missing) parts.push("缺失补空已开启")
  return parts.join("；")
}

export interface ProviderDraft {
  id: string
  name: string
  protocol: string
  base_url: string
  enabled: boolean
  timeout_seconds: number
  proxy_url: string
  has_key?: boolean
  api_key?: string
  clear_key?: boolean
}

export interface ModelDraft {
  id: string
  name: string
  provider: string
  model: string
  type: ModelType | string
  enabled: boolean
  parameters: Record<string, unknown>
  dimensions: number | null
  context_window: number | null
  reasoning_language?: string | null
  reasoning_compatibility?: ReasoningCompatibility | null
  configuration_error?: string | null
}

export interface ConfigSnapshot {
  revision: string
  timezone?: string
  providers: ProviderDraft[]
  models: ModelDraft[]
  bindings: Record<string, string | null>
  activePersona: string
  personas: Array<{ id: string; name: string; model: string | null }>
}

/** 生成一个不与现有 ID 冲突的草稿 ID（主干要求小写字母/数字开头，长度 1–80）。 */
export function uniqueId(prefix: string, taken: Iterable<string>) {
  const used = new Set(taken)
  let index = 1
  while (used.has(prefix + index)) index += 1
  return prefix + index
}

export function emptyProvider(providers: ProviderDraft[]): ProviderDraft {
  return {
    id: uniqueId("provider", providers.map((p) => p.id)),
    name: "",
    protocol: "openai-compatible",
    base_url: "",
    enabled: true,
    timeout_seconds: 120,
    proxy_url: "",
    has_key: false,
    api_key: "",
  }
}

export function emptyModel(models: ModelDraft[], provider: string): ModelDraft {
  return {
    id: uniqueId("model", models.map((m) => m.id)),
    name: "",
    provider,
    model: "",
    type: "chat",
    enabled: true,
    parameters: {},
    dimensions: null,
    context_window: null,
  }
}

/** 绑定与人格引用必须在模型被删除前清空，否则主干会以「绑定引用了不存在的模型」拒绝保存。 */
export function clearReferences(
  modelId: string,
  bindings: Record<string, string | null>,
  personaModels: Record<string, string | null>,
) {
  for (const role of MODEL_ROLES) if (bindings[role] === modelId) bindings[role] = null
  for (const [persona, value] of Object.entries(personaModels))
    if (value === modelId) personaModels[persona] = null
}

export function personaDraft(config: ConfigSnapshot | null) {
  const next: Record<string, string | null> = {}
  for (const persona of config?.personas ?? []) next[persona.id] = persona.model ?? null
  return next
}

/** 保存负载与主干 write() 的入参完全一致；不发送 api_key 即表示保留原密钥。 */
export function savePayload(
  config: ConfigSnapshot,
  providers: ProviderDraft[],
  models: ModelDraft[],
  bindings: Record<string, string | null>,
  personaModels: Record<string, string | null>,
) {
  return {
    revision: config.revision,
    timezone: config.timezone,
    providers: providers.map((provider) => ({
      id: provider.id,
      name: provider.name,
      protocol: provider.protocol,
      base_url: provider.base_url,
      enabled: provider.enabled,
      timeout_seconds: provider.timeout_seconds,
      proxy_url: provider.proxy_url,
      // 只有用户真的输入了新密钥才发送；发送空串会被当作「未提供」。
      ...(provider.api_key ? { api_key: provider.api_key } : {}),
      ...(provider.clear_key ? { clear_key: true } : {}),
    })),
    models: models.map((model) => {
      const language =
        typeof model.reasoning_language === "string" && model.reasoning_language.trim()
          ? model.reasoning_language.trim()
          : null
      const compatibility = normalizeReasoningCompatibility(model.reasoning_compatibility)
      return {
        id: model.id,
        name: model.name,
        provider: model.provider,
        model: model.model,
        type: model.type,
        enabled: model.enabled,
        parameters: model.parameters ?? {},
        dimensions: model.dimensions ?? null,
        context_window: model.context_window ?? null,
        // 显式传 null 以便清除主干里原有配置，避免 readModel 在 undefined 时沿用旧值。
        reasoning_language: language,
        reasoning_compatibility: compatibility,
      }
    }),
    bindings,
    personaModels,
  }
}
