/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

import type { ModelType } from '@/lib/model-config'

// 内置模型服务模板：与旧控制台 core/ui/models.js 的 templates 对齐，
// 让新控制台也能一键填入常见服务的协议与地址。插件预设仍走 /api/model-config/presets。
export interface ProviderTemplate {
  id: string
  label: string
  types: ModelType[]
  protocol: string
  baseUrl: string
  example: string
  note: string
}

export const PROVIDER_TEMPLATES: ProviderTemplate[] = [
  {
    id: 'dashscope',
    label: '阿里云百炼 · DashScope',
    types: ['embedding'],
    protocol: 'dashscope',
    baseUrl: 'https://dashscope.aliyuncs.com/api/v1',
    example: 'text-embedding-v4',
    note: '使用 DashScope 原生嵌入接口。API 地址和 Key 必须属于同一地域；地址可以按你的服务文档修改。',
  },
  {
    id: 'bailian-chat',
    label: '阿里云百炼',
    types: ['chat'],
    protocol: 'openai-compatible',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    example: '填写百炼控制台中的模型名称',
    note: '使用百炼的 OpenAI 兼容对话接口。地址和 Key 必须属于同一地域。',
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    types: ['chat'],
    protocol: 'openai-compatible',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    example: 'glm-5.4',
    note: '使用智谱开放平台的通用接口和 API Key。请填写账号可用的 GLM 模型 ID。',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    types: ['chat', 'embedding'],
    protocol: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    example: '',
    note: '填写 OpenAI API 提供的模型名称。嵌入模型和对话模型分开配置。',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    types: ['chat'],
    protocol: 'openai-compatible',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    example: 'gemini-4-hydrogen',
    note: '使用 Google AI Studio 的 Gemini API Key。可从列表添加模型，也可填写可用的 Gemini 模型 ID。',
  },
  {
    id: 'claude',
    label: 'Anthropic Claude',
    types: ['chat'],
    protocol: 'openai-compatible',
    baseUrl: 'https://api.anthropic.com/v1',
    example: 'claude-sonnet-4-6',
    note: '使用 Claude Console 的工作区 API Key。对话会自动改用 Claude 原生 Messages 接口并开启提示缓存；配置 thinking、temperature 等原生未适配参数时回退兼容接口（无缓存）。',
  },
  {
    id: 'local',
    label: '本地服务 · OpenAI 兼容',
    types: ['chat', 'embedding'],
    protocol: 'openai-compatible',
    baseUrl: '',
    example: '填写本地已安装的模型名称',
    note: '填写本地服务的 OpenAI 兼容地址（包含 /v1 等前缀）。无需认证的服务可将 Key 留空。',
  },
  {
    id: 'custom',
    label: '自定义 · OpenAI 兼容',
    types: ['chat', 'embedding', 'rerank', 'image', 'stt', 'tts', 'custom'],
    protocol: 'openai-compatible',
    baseUrl: '',
    example: '填写服务文档中的模型名称',
    note: '填写服务商提供的 OpenAI 兼容 API 根地址。请确认该地址支持当前模型类型。',
  },
  {
    id: 'plugin',
    label: '自定义协议 · 由插件调用',
    types: ['chat', 'embedding', 'rerank', 'image', 'stt', 'tts', 'custom'],
    protocol: 'custom',
    baseUrl: '',
    example: '填写服务商提供的模型名称',
    note: '保存连接后由相应插件调用。协议标识按插件说明填写；主干不会猜测此服务的请求格式。',
  },
]

export function templateById(id: string): ProviderTemplate | null {
  return PROVIDER_TEMPLATES.find((template) => template.id === id) ?? null
}
