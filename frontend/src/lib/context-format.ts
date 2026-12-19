/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

export const DEFAULT_DIARY_LIMIT = 500_000
export const MAX_DIARY_LIMIT = 10_000_000

export interface ContextCacheUsage {
  hit_tokens: number | null
  miss_tokens: number | null
  hit_percent: number | null
}

// 单次模型请求性能诊断（主干 core/inference-performance.ts 与 core/ui/context.js）。
export interface ContextPerformance {
  input_tokens?: number
  cached_tokens?: number
  reused_tokens?: number
  processed_tokens?: number
  prefill_ms?: number
  first_text_ms?: number
  total_ms?: number
}

export interface ContextReferenceCost {
  currency: string
  amount: number | null
  min: number
  max: number
  price_date: string
  period: string
  basis: string
}

export interface ContextReportedCost {
  amount: number
  currency: string
}

export interface ContextRequestUsage {
  model_id?: string
  model?: string
  provider_id?: string
  input_tokens: number
  output_tokens: number
  used_tokens: number
  measured_at: string
  context_window: number | null
  percent: number | null
  settings_changed?: boolean
  cache?: ContextCacheUsage | null
  cost?: ContextReferenceCost | null
  reported_cost?: ContextReportedCost | null
}

export interface ContextEstimate {
  input_tokens: number
  reserved_output_tokens: number
  total_tokens: number
  percent: number | null
  source: string
  calibrated?: boolean
}

export interface ContextPolicy {
  diary_enabled?: boolean
  diary_retry_on_length?: boolean
  memory_mode?: 'full' | 'diary' | 'legacy'
  compression_trigger_percent?: number
  compression_target_percent?: number
  history_enabled: boolean
  recent_lines?: number
  short_term_days?: number
  short_term_min_messages?: number
  long_term_enabled?: boolean
  budget_tokens?: number
  include_facts: boolean
  include_summary?: boolean
  history_scope: 'persona' | 'session'
}

export interface ContextDiaryPaused {
  reason?: string
  at?: string
}

export interface ContextDiaryStatus {
  count?: number
  entries?: unknown[]
  covered_messages?: number
  remaining_messages?: number
  chars?: number
  invalid?: boolean
  enabled?: boolean
  paused?: ContextDiaryPaused
  notice?: string
  progress?: 'paused' | 'running' | 'waiting'
  daily_memory_tokens?: number
  budget_used?: number
  budget_choice_required?: boolean
  budget_unlimited?: boolean
  budget_remaining?: number
}

export interface UsageBucket {
  input_tokens?: number
  output_tokens?: number
  requests?: number
  unknown_requests?: number
}

export interface ContextStatus {
  id: string
  name: string | null
  error?: string
  policy?: ContextPolicy
  context_estimate?: ContextEstimate | null
  diary?: ContextDiaryStatus | null
  memory_window?: {
    short_term_messages: number
    long_term_messages: number
    short_summary_chars: number
    long_summary_chars: number
  }
  persona?: string
  model?: {
    id?: string
    name?: string
    context_window: number | null
    limit_source?: string
  }
  available_messages?: number
  stored_messages?: number
  consumption?: {
    chat?: UsageBucket
    memory?: UsageBucket
  }
  usage?: ContextRequestUsage | null
  performance?: ContextPerformance | null
}

export interface PerformanceRow {
  label: string
  value: string
}

export interface RequestPerformanceSummary {
  counts: PerformanceRow[]
  times: PerformanceRow[]
  compact: string
  detail: string
  notes: string[]
}

export interface RequestMetricsSummary {
  cachePercentText: string | null
  cacheLabel: string
  costLabel: string
  compact: string
  cacheDetail: string
  costDetail: string
  scopeNote: string
  reportedAmount: string | null
  referenceAmount: string | null
  performance: RequestPerformanceSummary | null
}

export interface ContextMeterSummary {
  hasLimit: boolean
  limit: number | null
  percent: number | null
  percentText: string | null
  progressValue: number
  tone: 'normal' | 'warning' | 'danger'
  calibrated: boolean
  sourceLabel: '实测校准' | '当前估算' | '最近实测'
  modelName: string
  limitText: string
  headline: string
  projectionText: string
  basisText: string
  measuredText: string
  settingsChanged: boolean
  metrics: RequestMetricsSummary
  tooltip: string
}

export type DiaryBudgetMode = 'default' | 'limited' | 'unlimited'

export interface DiaryStateSummary {
  count: number
  coveredMessages: number
  remainingMessages: number
  chars: number
  enabled: boolean
  summaryLine: string
  budgetLine: string
  progressLine: string
  paused: boolean
  pausedReason: string
  invalid: boolean
  notice: string
  budgetMode: DiaryBudgetMode
  dailyLimit: number
  budgetChoiceRequired: boolean
}

const supportedCurrencies: string[] | undefined = (
  Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
).supportedValuesOf?.('currency')

function isValidMoney(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function isSupportedCurrency(currency: unknown): currency is string {
  if (typeof currency !== 'string') return false
  return supportedCurrencies ? supportedCurrencies.includes(currency) : /^[A-Z]{3}$/.test(currency)
}

export function formatTokenCount(value: unknown): string {
  const num = Number(value)
  if (!Number.isFinite(num)) return '0'
  return num.toLocaleString('zh-CN')
}

export function formatOptionalTokens(value: unknown): string {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? formatTokenCount(value) + ' tokens'
    : '未报告'
}

export function formatOptionalMilliseconds(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) return '未报告'
  if (value > 0 && value < 0.001) return '<0.001 ms'
  return value.toLocaleString('zh-CN') + ' ms'
}

/** 解析单次请求的性能诊断；未报告的数值不会从缓存命中率推算（与旧控制台 context.js 一致）。 */
export function buildPerformanceSummary(performance: ContextPerformance | null | undefined): RequestPerformanceSummary | null {
  if (!performance || typeof performance !== 'object' || Array.isArray(performance)) return null
  const counts: PerformanceRow[] = [
    { label: '接口输入', value: formatOptionalTokens(performance.input_tokens) },
    { label: '接口缓存命中', value: formatOptionalTokens(performance.cached_tokens) },
    { label: '后端实际复用', value: formatOptionalTokens(performance.reused_tokens) },
    { label: '后端重新处理', value: formatOptionalTokens(performance.processed_tokens) },
  ]
  const times: PerformanceRow[] = [
    { label: '输入预处理', value: formatOptionalMilliseconds(performance.prefill_ms) },
    { label: '首段正文', value: formatOptionalMilliseconds(performance.first_text_ms) },
    { label: '请求总耗时', value: formatOptionalMilliseconds(performance.total_ms) },
  ]
  const notes = [
    '首段正文从发出请求计时，直到收到第一段非空回答。正文不含思考片段和工具调用。仅统计单次模型请求，不含同轮其他请求和页面渲染。',
    '输入预处理、实际复用和重新处理由后端报告。未报告的数值不会从缓存命中率推算。',
  ]
  const compact = [...counts.slice(2), ...times].map((row) => row.label + ' ' + row.value).join(' · ')
  const detail = '最近一次请求的性能诊断：' + [...times, ...counts].map((row) => row.label + ' ' + row.value).join('；') + '。' + notes.join('')
  return { counts, times, compact, detail, notes }
}

// 参考费用按货币符号显示：美元用 $，其余沿用 ¥（与旧控制台 context.js 一致）。
export function formatReferenceAmount(value: number, currency: string): string {
  const symbol = currency === 'USD' ? '$' : '¥'
  if (value > 0 && value < 0.000001) return '<' + symbol + '0.000001'
  return symbol + value.toLocaleString('zh-CN', { maximumFractionDigits: 6 })
}

export function formatCnyAmount(value: number): string {
  return formatReferenceAmount(value, 'CNY')
}

export function formatContextPercent(value: number | null | undefined, limit: number | null | undefined): string | null {
  if (typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0) return null
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  return value.toFixed(2) + '%'
}

export function clampPercent(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0
  return Math.max(0, Math.min(100, value))
}

export function isDiaryEnabled(policy?: ContextPolicy | null): boolean {
  if (!policy) return false
  return policy.diary_enabled ?? policy.memory_mode === 'diary'
}

export function isHistoryEnabled(policy?: ContextPolicy | null): boolean {
  if (!policy) return true
  return policy.history_enabled ?? policy.recent_lines !== 0
}

export function formatRequestMetrics(
  usage?: ContextRequestUsage | null,
  performance?: ContextPerformance | null,
): RequestMetricsSummary {
  let cache = usage?.cache
  const perf = performance && typeof performance === 'object' && !Array.isArray(performance) ? performance : null
  // 最终 usage 快照可能省略早期 SSE 事件里的计数：仅当接口输入与缓存命中成对有效时补齐显示，绝不用后端复用数顶替。
  const perfInput = perf?.input_tokens
  const perfCached = perf?.cached_tokens
  if (
    cache?.hit_tokens == null &&
    cache?.miss_tokens == null &&
    cache?.hit_percent == null &&
    typeof perfInput === 'number' &&
    Number.isSafeInteger(perfInput) &&
    perfInput >= 0 &&
    typeof perfCached === 'number' &&
    Number.isSafeInteger(perfCached) &&
    perfCached >= 0 &&
    perfCached <= perfInput &&
    (usage?.input_tokens == null || usage.input_tokens === perfInput)
  ) {
    cache = {
      hit_tokens: perfCached,
      miss_tokens: perfInput - perfCached,
      hit_percent: perfInput ? (perfCached / perfInput) * 100 : null,
    }
  }
  const cost = usage?.cost
  const cachePercentText =
    typeof cache?.hit_percent === 'number' &&
    Number.isFinite(cache.hit_percent) &&
    cache.hit_percent >= 0 &&
    cache.hit_percent <= 100
      ? cache.hit_percent.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + '%'
      : null
  const cacheDetail = `最近一次请求缓存：命中 ${formatOptionalTokens(cache?.hit_tokens)}；未命中 ${formatOptionalTokens(cache?.miss_tokens)}；命中率 ${cachePercentText ?? '未报告'}。`

  const reported = usage?.reported_cost
  const reportedAmount =
    isValidMoney(reported?.amount) && isSupportedCurrency(reported?.currency)
      ? `${reported.amount} ${reported.currency}`
      : null

  const referenceCurrency = cost?.currency === 'USD' ? 'USD' : 'CNY'
  let referenceAmount: string | null = null
  if ((cost?.currency === 'CNY' || cost?.currency === 'USD') && cost.basis === 'reference') {
    if (isValidMoney(cost.amount)) {
      referenceAmount = formatReferenceAmount(cost.amount, referenceCurrency)
    } else if (isValidMoney(cost.min) && isValidMoney(cost.max) && cost.max >= cost.min) {
      referenceAmount = `${formatReferenceAmount(cost.min, referenceCurrency)}–${formatReferenceAmount(cost.max, referenceCurrency)}`
    }
  }
  // 只对分时段计价的连接显示时段；没有 period 时不伪造「高峰或节假日」。
  const periodNote = cost?.period === 'off_peak' ? ' · 低峰时段' : cost?.period ? ' · 高峰或节假日' : ''

  const costDetail = reportedAmount
    ? `接口回传费用：${reportedAmount}。实际扣款以服务商账单为准。`
    : referenceAmount && cost
      ? `参考费用：${referenceAmount}；参考价日期 ${cost.price_date}${periodNote}。仅作参考，不等于账单。`
      : '参考费用：价格未知，暂不估算费用。'

  const scopeNote = '以上缓存与费用仅对应最近一次模型请求，不含同轮其他工具调用或日记整理请求。'
  const cacheLabel = cachePercentText ? '缓存 ' + cachePercentText : '缓存未报告'
  const costLabel = reportedAmount ? '本次回传 ' + reportedAmount : referenceAmount ? '估算' + referenceAmount : '价格未知'
  return {
    cachePercentText,
    cacheLabel,
    costLabel,
    compact: `${cacheLabel} · ${costLabel}`,
    cacheDetail,
    costDetail,
    scopeNote,
    reportedAmount,
    referenceAmount,
    performance: buildPerformanceSummary(perf),
  }
}

export function describeContextMeter(status: ContextStatus | null | undefined): ContextMeterSummary {
  const usage = status?.usage ?? null
  const estimate = status?.context_estimate ?? null
  const limit = typeof status?.model?.context_window === 'number' && status.model.context_window > 0
    ? status.model.context_window
    : null
  const hasLimit = limit !== null
  const rawPercent = estimate ? estimate.percent : (usage?.percent ?? null)
  const percent = typeof rawPercent === 'number' && Number.isFinite(rawPercent) ? rawPercent : null
  const percentText = formatContextPercent(percent, limit)
  const progressValue = percentText ? clampPercent(percent) : 0
  const tone: 'normal' | 'warning' | 'danger' =
    progressValue >= 90 ? 'danger' : progressValue >= 75 ? 'warning' : 'normal'
  const calibrated = estimate?.calibrated === true
  const sourceLabel: '实测校准' | '当前估算' | '最近实测' = calibrated ? '实测校准' : estimate ? '当前估算' : '最近实测'
  const modelName = status?.model?.name || '当前模型'
  const limitText = hasLimit ? formatTokenCount(limit) + ' tokens' : '上限未提供'
  const headline = percentText ?? (hasLimit ? '暂无占用统计' : '上下文容量未知')

  const projectionPrefix = estimate
    ? `${calibrated ? '预计输入' : '当前估算：输入'} ${formatTokenCount(estimate.input_tokens)} + 预留输出 ${formatTokenCount(estimate.reserved_output_tokens)}`
    : ''
  const projectionText = estimate
    ? `${projectionPrefix} = ${formatTokenCount(estimate.total_tokens)} tokens。`
    : ''
  const basisText = calibrated
    ? '以上次实测输入校准普通文本对话，新增消息和其他变化按估算计入。工具续轮、图片和临时资料不用于校准。'
    : estimate
      ? '包含已保存上下文；新输入与工具结果会继续增加占用。'
      : ''

  let measuredAtText = ''
  if (usage?.measured_at) {
    const date = new Date(usage.measured_at)
    measuredAtText = Number.isNaN(date.getTime()) ? usage.measured_at : date.toLocaleString('zh-CN', { hour12: false })
  }
  const measuredText = usage
    ? `最近请求实测：输入 ${formatTokenCount(usage.input_tokens)} + 输出 ${formatTokenCount(usage.output_tokens)} = ${formatTokenCount(usage.used_tokens)} tokens；${measuredAtText}${usage.settings_changed ? '；设置已变更' : ''}`
    : status?.performance
      ? '最近一次请求未提供完整的 token 用量。'
      : calibrated
        ? '最近请求的实测明细暂不可用。'
        : '尚无此模型和人格的实测记录；下一次对话后显示服务返回的 token 用量。'

  const performance = status?.error ? null : (status?.performance ?? null)
  const metrics = formatRequestMetrics(usage, performance)
  const detailLine = estimate
    ? `${projectionPrefix} tokens。${calibrated ? basisText : ''}${measuredText}`
    : `${measuredText}${usage && percentText && hasLimit ? `；${formatTokenCount(usage.used_tokens)} / ${formatTokenCount(limit)} tokens · ${percentText}` : ''}`
  const tooltip = `${detailLine} ${metrics.cacheDetail}${metrics.costDetail}${metrics.scopeNote}${metrics.performance ? ' ' + metrics.performance.detail : ''}`.trim()

  return {
    hasLimit,
    limit,
    percent,
    percentText,
    progressValue,
    tone,
    calibrated,
    sourceLabel,
    modelName,
    limitText,
    headline,
    projectionText,
    basisText,
    measuredText,
    settingsChanged: usage?.settings_changed === true,
    metrics,
    tooltip,
  }
}

export function describeDiaryState(status: ContextStatus | null | undefined): DiaryStateSummary | null {
  const diary = status?.diary
  if (!diary) return null
  const unlimited = diary.budget_unlimited === true
  const count = diary.count ?? diary.entries?.length ?? 0
  const coveredMessages = diary.covered_messages ?? 0
  const remainingMessages = diary.remaining_messages ?? status?.available_messages ?? 0
  const chars = diary.chars ?? 0
  const enabled = diary.enabled !== false

  const summaryLine =
    `日记 ${formatTokenCount(count)} 篇 · 覆盖 ${formatTokenCount(coveredMessages)} 条原文 · 剩余 ${formatTokenCount(remainingMessages)} 条原文 · ${formatTokenCount(chars)} 字符` +
    (enabled ? '。' : '；自动整理已关闭，已有有效日记仍按历史设置使用。')

  const budgetParts: string[] = []
  if (typeof diary.budget_used === 'number' && Number.isFinite(diary.budget_used)) {
    budgetParts.push(`今日整理已用 ${formatTokenCount(diary.budget_used)} tokens（含预留）`)
  }
  if (unlimited) {
    budgetParts.push('每日整理不限额')
  } else if (typeof diary.daily_memory_tokens === 'number' && Number.isFinite(diary.daily_memory_tokens)) {
    budgetParts.push(`每日限额 ${formatTokenCount(diary.daily_memory_tokens)} tokens`)
  }
  if (!unlimited && typeof diary.budget_remaining === 'number' && Number.isFinite(diary.budget_remaining)) {
    budgetParts.push(`今日整理剩余额度 ${formatTokenCount(diary.budget_remaining)} tokens`)
  }
  const budgetLine = budgetParts.length ? budgetParts.join(' · ') + '。' : ''

  const paused = Boolean(diary.paused || diary.progress === 'paused')
  let progressLine = diary.progress === 'running' ? '正在后台整理日记。' : ''
  if (diary.progress === 'waiting') {
    if (!unlimited && diary.daily_memory_tokens === 0) {
      progressLine = '每日限额为 0，已停止整理。调高额度后可继续。'
    } else if (!unlimited && diary.budget_used === 0) {
      progressLine = '每日限额不足以整理最早一段完整对话，请调高上方的每日整理额度并保存。'
    } else {
      progressLine = '正在等待整理额度，额度恢复后自动继续。每日额度在北京时间早上 8 点重置。'
    }
  }

  const budgetChoiceRequired = diary.budget_choice_required === true
  const dailyLimit = budgetChoiceRequired
    ? DEFAULT_DIARY_LIMIT
    : (diary.daily_memory_tokens ?? DEFAULT_DIARY_LIMIT)
  const budgetMode: DiaryBudgetMode = unlimited
    ? 'unlimited'
    : dailyLimit === DEFAULT_DIARY_LIMIT
      ? 'default'
      : 'limited'

  return {
    count,
    coveredMessages,
    remainingMessages,
    chars,
    enabled,
    summaryLine,
    budgetLine,
    progressLine,
    paused,
    pausedReason: diary.paused?.reason ?? '',
    invalid: diary.invalid === true,
    notice: diary.notice ?? '',
    budgetMode,
    dailyLimit,
    budgetChoiceRequired,
  }
}

export function formatUsageBucket(bucket?: UsageBucket | null): string {
  const value = bucket ?? {}
  const unknown = Number(value.unknown_requests || 0)
  const prefix = unknown > 0 ? '已报告：' : ''
  const input = formatTokenCount(value.input_tokens || 0)
  const output = formatTokenCount(value.output_tokens || 0)
  const requests = formatTokenCount(value.requests || 0)
  const suffix = unknown > 0 ? ` · 含 ${formatTokenCount(unknown)} 次未报告用量请求` : ''
  return `${prefix}${input} 输入 + ${output} 输出 · ${requests} 次请求${suffix}`
}
