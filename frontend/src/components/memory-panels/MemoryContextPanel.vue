<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed, ref, watch } from 'vue'
import Alert from '@/components/ui/Alert.vue'
import Badge from '@/components/ui/Badge.vue'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import CardContent from '@/components/ui/CardContent.vue'
import CardDescription from '@/components/ui/CardDescription.vue'
import CardHeader from '@/components/ui/CardHeader.vue'
import CardTitle from '@/components/ui/CardTitle.vue'
import Input from '@/components/ui/Input.vue'
import Select from '@/components/ui/Select.vue'
import Switch from '@/components/ui/Switch.vue'
import Icon from '@/components/ui/Icon.vue'
import { post } from '@/lib/api'
import {
  DEFAULT_DIARY_LIMIT,
  MAX_DIARY_LIMIT,
  describeContextMeter,
  describeDiaryState,
  formatTokenCount,
  isDiaryEnabled,
  isHistoryEnabled,
  type ContextStatus,
  type DiaryBudgetMode,
} from '@/lib/context-format'
import { navigate } from '@/lib/router'

const props = withDefaults(
  defineProps<{
    sessionId: string
    context: ContextStatus | null
    loadError?: string
    loading?: boolean
    chatBusy?: boolean
  }>(),
  { loadError: '', loading: false, chatBusy: false },
)
const emit = defineEmits<{ (event: 'updated', value: ContextStatus): void; (event: 'reload'): void }>()

const historyScope = ref<'persona' | 'session'>('persona')
const historyEnabled = ref(true)
const includeFacts = ref(true)
const diaryEnabled = ref(false)
const diaryBudgetMode = ref<DiaryBudgetMode>('default')
const diaryDailyLimit = ref(String(DEFAULT_DIARY_LIMIT))
const triggerPercent = ref('80')
const targetPercent = ref('50')
const diaryRetryOnLength = ref(false)

const saving = ref(false)
const retrying = ref(false)
const error = ref('')
const notice = ref('')
// 表单当前对应的档案 ID：只有与 props.sessionId 一致时才允许保存。
const formSessionId = ref('')

const meter = computed(() => describeContextMeter(props.context))
const diaryState = computed(() => describeDiaryState(props.context))
const hasPolicy = computed(() => Boolean(props.context?.policy))
const contextMatches = computed(() =>
  Boolean(props.context) &&
  props.context?.id === props.sessionId &&
  formSessionId.value === props.sessionId,
)
const budgetChoiceRequired = computed(() => props.context?.diary?.budget_choice_required === true)
const showBudgetControls = computed(() =>
  budgetChoiceRequired.value ||
  Number.isFinite(props.context?.diary?.daily_memory_tokens) ||
  // 已设为「不限额」时主干不再返回每日额度，这里仍要显示选择器，才能改回限额。
  props.context?.diary?.budget_unlimited === true,
)

function resetForm() {
  historyScope.value = 'persona'
  historyEnabled.value = true
  includeFacts.value = true
  diaryEnabled.value = false
  diaryBudgetMode.value = 'default'
  diaryDailyLimit.value = String(DEFAULT_DIARY_LIMIT)
  triggerPercent.value = '80'
  targetPercent.value = '50'
  diaryRetryOnLength.value = false
  formSessionId.value = ''
}

function syncFromContext(ctx: ContextStatus | null) {
  // 只接受属于当前所选档案的上下文，避免把上一个档案的设置写进表单。
  if (!ctx || ctx.id !== props.sessionId) {
    resetForm()
    return
  }
  const policy = ctx?.policy
  if (!policy) {
    resetForm()
    formSessionId.value = ctx.id
    return
  }
  historyScope.value = policy.history_scope === 'persona' ? 'persona' : 'session'
  historyEnabled.value = isHistoryEnabled(policy)
  includeFacts.value = policy.include_facts === true
  diaryEnabled.value = isDiaryEnabled(policy)
  triggerPercent.value = String(policy.compression_trigger_percent ?? 80)
  targetPercent.value = String(policy.compression_target_percent ?? 50)
  diaryRetryOnLength.value = policy.diary_retry_on_length === true
  const diary = ctx?.diary
  const first = diary?.budget_choice_required === true
  const daily = first ? DEFAULT_DIARY_LIMIT : (diary?.daily_memory_tokens ?? DEFAULT_DIARY_LIMIT)
  diaryDailyLimit.value = String(daily)
  diaryBudgetMode.value = diary?.budget_unlimited
    ? 'unlimited'
    : daily === DEFAULT_DIARY_LIMIT
      ? 'default'
      : 'limited'
  formSessionId.value = ctx.id
}

watch(() => props.context, (value) => {
  syncFromContext(value)
}, { immediate: true })

watch(() => props.sessionId, () => {
  // 切换档案时立刻丢弃旧表单，读取新档案完成前不允许保存。
  resetForm()
  error.value = ''
  notice.value = ''
  if (props.context && props.context.id === props.sessionId) syncFromContext(props.context)
}, { immediate: true })

function restoreDefaults() {
  triggerPercent.value = '80'
  targetPercent.value = '50'
}

async function savePolicy() {
  const targetId = props.sessionId
  if (!targetId || saving.value || !contextMatches.value) return
  error.value = ''
  notice.value = ''
  const trigger = Number(triggerPercent.value)
  const target = Number(targetPercent.value)
  if (
    !Number.isInteger(trigger) ||
    !Number.isInteger(target) ||
    target < 5 ||
    trigger < 10 ||
    trigger > 95 ||
    target >= trigger
  ) {
    error.value = '整理比例须为整数：触发比例 10%–95%，目标比例至少 5% 且低于触发比例。'
    return
  }

  let diaryBudget: Record<string, unknown> | undefined
  const savedDiary = props.context?.diary
  const first = savedDiary?.budget_choice_required === true
  if (diaryEnabled.value && showBudgetControls.value) {
    if (diaryBudgetMode.value === 'unlimited') {
      if (!savedDiary?.budget_unlimited) diaryBudget = { unlimited_memory_tokens: true }
    } else {
      const raw = diaryBudgetMode.value === 'default' ? String(DEFAULT_DIARY_LIMIT) : diaryDailyLimit.value.trim()
      const limit = Number(raw)
      const minLimit = first ? 1 : 0
      if (!raw || !Number.isSafeInteger(limit) || limit < minLimit || limit > MAX_DIARY_LIMIT) {
        error.value = '每日整理额度须为 ' + minLimit + ' 至 ' + MAX_DIARY_LIMIT.toLocaleString('zh-CN') + ' 之间的整数。'
        return
      }
      if (first || savedDiary?.budget_unlimited || limit !== savedDiary?.daily_memory_tokens) {
        diaryBudget = { daily_memory_tokens: limit, unlimited_memory_tokens: false }
      }
    }
    if (diaryBudget && first) diaryBudget = { ...diaryBudget, initial_selection: true }
  }

  saving.value = true
  try {
    const payload: Record<string, unknown> = {
      id: targetId,
      context: {
        history_enabled: historyEnabled.value,
        include_facts: includeFacts.value,
        history_scope: historyScope.value,
        diary_enabled: diaryEnabled.value,
        ...(diaryRetryOnLength.value ? { diary_retry_on_length: true } : {}),
        compression_trigger_percent: trigger,
        compression_target_percent: target,
      },
    }
    if (diaryBudget) payload.diary_budget = diaryBudget
    const updated = await post<ContextStatus>('/api/session/context', payload)
    if (props.sessionId !== targetId) return
    if (!updated || (typeof updated.id === 'string' && updated.id !== targetId)) {
      error.value = '保存回包与当前档案不一致，请重新读取后再试。'
      return
    }
    notice.value = '所选档案的上下文设置已保存，该会话下一轮起生效。'
    emit('updated', updated)
  } catch (caught: any) {
    if (props.sessionId !== targetId) return
    error.value = String(caught?.message ?? '保存上下文设置失败')
  } finally {
    saving.value = false
  }
}

async function retryDiary() {
  const targetId = props.sessionId
  if (!targetId || retrying.value || !contextMatches.value) return
  retrying.value = true
  error.value = ''
  notice.value = ''
  try {
    await post('/api/memory/diary/retry', { id: targetId })
    if (props.sessionId !== targetId) return
    notice.value = '已提交恢复日记整理请求。'
    emit('reload')
  } catch (caught: any) {
    if (props.sessionId !== targetId) return
    error.value = String(caught?.message ?? '恢复日记整理失败')
  } finally {
    retrying.value = false
  }
}
</script>

<template>
  <Card class="min-w-0">
    <CardHeader>
      <div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div class="min-w-0">
          <CardTitle>所选档案的上下文与日记</CardTitle>
          <CardDescription>控制历史范围、共享事实注入与自动日记整理阈值；仅影响当前所选会话档案。</CardDescription>
        </div>
        <div class="flex shrink-0 items-center gap-2">
          <Badge variant="outline" class="tabular-nums">
            {{ meter.percentText ?? (meter.hasLimit ? '暂无占用统计' : '容量未知') }}
          </Badge>
          <Button variant="ghost" size="sm" @click="navigate('bindings')">切换使用会话</Button>
        </div>
      </div>
    </CardHeader>
    <CardContent class="flex flex-col gap-4">
      <Alert v-if="error" tone="danger" role="alert">{{ error }}</Alert>
      <Alert v-if="notice" tone="success" role="status">{{ notice }}</Alert>
      <p v-if="loading && !context" class="text-xs text-muted-foreground">正在读取上下文状态…</p>
      <Alert v-else-if="loadError" tone="danger" role="alert">{{ loadError }}</Alert>

      <template v-else-if="context && contextMatches">
        <!-- 上下文占用条 -->
        <div class="flex flex-col gap-2 rounded-lg border border-border bg-muted/35 p-3">
          <div class="flex min-w-0 flex-wrap items-center justify-between gap-2 text-xs">
            <span class="font-medium text-foreground">
              {{ meter.headline }} · {{ meter.sourceLabel }}
            </span>
            <span class="tabular-nums text-muted-foreground">
              {{ meter.modelName }} · {{ meter.limitText }}
            </span>
          </div>
          <div v-if="meter.percent !== null" class="h-2 w-full overflow-hidden rounded-full bg-muted">
            <div
              class="h-full rounded-full transition-all"
              :class="meter.tone === 'danger' ? 'bg-destructive' : meter.tone === 'warning' ? 'bg-warning' : 'bg-primary'"
              :style="{ width: meter.progressValue + '%' }"
            />
          </div>
          <p v-if="meter.projectionText" class="text-xs leading-relaxed text-muted-foreground">
            {{ meter.projectionText }}。{{ meter.basisText }}
          </p>
          <p class="text-xs leading-relaxed text-muted-foreground">
            {{ meter.measuredText }}
            <button
              v-if="!meter.hasLimit"
              type="button"
              class="ml-1 font-medium text-primary underline underline-offset-2"
              @click="navigate('models')"
            >前往模型服务填写上下文上限</button>
          </p>
          <p class="text-[11px] leading-relaxed text-muted-foreground">
            {{ meter.metrics.cacheDetail }} {{ meter.metrics.costDetail }}
          </p>
          <p class="text-[11px] leading-relaxed text-muted-foreground">{{ meter.metrics.scopeNote }}</p>
          <details v-if="meter.metrics.performance" class="text-[11px] leading-relaxed text-muted-foreground">
            <summary class="cursor-pointer select-none font-medium text-foreground">最近一次请求的性能诊断</summary>
            <div class="mt-2 flex flex-col gap-2">
              <dl class="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-3">
                <div v-for="row in meter.metrics.performance.times" :key="row.label" class="flex items-baseline justify-between gap-2">
                  <dt>{{ row.label }}</dt>
                  <dd class="tabular-nums text-foreground">{{ row.value }}</dd>
                </div>
              </dl>
              <dl class="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
                <div v-for="row in meter.metrics.performance.counts" :key="row.label" class="flex items-baseline justify-between gap-2">
                  <dt>{{ row.label }}</dt>
                  <dd class="tabular-nums text-foreground">{{ row.value }}</dd>
                </div>
              </dl>
              <p v-for="(note, index) in meter.metrics.performance.notes" :key="index">{{ note }}</p>
            </div>
          </details>
        </div>

        <!-- 上下文与日记策略表单 -->
        <form v-if="hasPolicy" class="flex flex-col gap-4" @submit.prevent="savePolicy">
          <div class="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div class="flex flex-col gap-1.5">
              <label for="ctx-history-scope" class="text-[13px] font-medium">历史范围</label>
              <Select id="ctx-history-scope" v-model="historyScope" :disabled="saving">
                <option value="persona">仅当前人格版本</option>
                <option value="session">此会话全部历史（含旧人格）</option>
              </Select>
            </div>
            <div class="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
              <span class="text-[13px] font-medium">带入历史消息</span>
              <Switch v-model="historyEnabled" :disabled="saving" aria-label="带入历史消息" />
            </div>
            <div class="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
              <span class="text-[13px] font-medium">带入共享事实</span>
              <Switch v-model="includeFacts" :disabled="saving" aria-label="带入共享事实" />
            </div>
          </div>

          <div class="flex flex-col gap-3 rounded-lg border border-border p-3">
            <div class="flex min-w-0 items-center justify-between gap-3">
              <div class="min-w-0">
                <p class="text-[13px] font-medium">自动整理为日记</p>
                <p class="text-[11px] leading-relaxed text-muted-foreground">
                  默认关闭；只控制后续生成。上下文保留有效日记与尚未覆盖的原文，原始档案始终保留。
                </p>
              </div>
              <Switch v-model="diaryEnabled" :disabled="saving" aria-label="自动整理为日记" />
            </div>

            <div v-if="diaryEnabled" class="flex flex-col gap-3 border-t border-border pt-3">
              <div v-if="showBudgetControls" class="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div class="flex flex-col gap-1.5">
                  <label for="ctx-diary-budget" class="text-xs font-medium">本会话的每日整理额度</label>
                  <Select id="ctx-diary-budget" v-model="diaryBudgetMode" :disabled="saving">
                    <option value="default">默认 · 每天最多 50 万 token</option>
                    <option value="limited">自定义限额</option>
                    <option value="unlimited">不限额</option>
                  </Select>
                </div>
                <div v-if="diaryBudgetMode === 'limited'" class="flex flex-col gap-1.5">
                  <label for="ctx-diary-limit" class="text-xs font-medium">每日上限（token）</label>
                  <Input
                    id="ctx-diary-limit"
                    v-model="diaryDailyLimit"
                    type="number"
                    :disabled="saving"
                    placeholder="500000"
                  />
                </div>
              </div>
              <div class="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div class="flex flex-col gap-1.5">
                  <label for="ctx-trigger-pct" class="text-xs font-medium">开始整理的占用比例（10%–95%）</label>
                  <Input id="ctx-trigger-pct" v-model="triggerPercent" type="number" :disabled="saving" />
                </div>
                <div class="flex flex-col gap-1.5">
                  <label for="ctx-target-pct" class="text-xs font-medium">整理后的目标占用比例（5%–94%）</label>
                  <Input id="ctx-target-pct" v-model="targetPercent" type="number" :disabled="saving" />
                </div>
              </div>
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2">
                  <Switch v-model="diaryRetryOnLength" :disabled="saving" aria-label="日记截断后缩小范围重试一次" />
                  <span class="text-xs text-foreground">日记截断后缩小范围重试一次</span>
                </div>
                <Button type="button" variant="ghost" size="sm" :disabled="saving" @click="restoreDefaults">
                  恢复推荐值 80% / 50%
                </Button>
              </div>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2">
            <p class="text-xs text-muted-foreground tabular-nums">
              当前范围内有 {{ formatTokenCount(context.available_messages ?? 0) }} 条有效历史消息（档案共 {{ formatTokenCount(context.stored_messages ?? 0) }} 条）。
            </p>
            <Button size="sm" type="submit" :disabled="saving || chatBusy || !contextMatches || loading">
              <Icon name="check" />{{ saving ? '保存中…' : '保存上下文设置' }}
            </Button>
          </div>
        </form>

        <!-- 日记运行状态与重试 -->
        <div v-if="diaryState" class="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-xs">
          <p class="text-muted-foreground">{{ diaryState.summaryLine }}</p>
          <p v-if="diaryState.budgetLine" class="text-muted-foreground">{{ diaryState.budgetLine }}</p>
          <p v-if="!diaryState.paused && diaryState.progressLine" role="status" class="text-foreground">
            {{ diaryState.progressLine }}
          </p>
          <p v-if="diaryState.invalid" class="text-warning">
            部分日记的来源已变化，暂不带入上下文，需根据有效原文重建。
          </p>
          <p v-if="diaryState.notice" class="text-muted-foreground">{{ diaryState.notice }}</p>
          <div v-if="diaryState.paused" class="mt-1 flex flex-wrap items-center justify-between gap-2">
            <p class="text-destructive">
              日记整理已暂停，原文与已保存日记保留。{{ diaryState.pausedReason }}
            </p>
            <Button size="sm" variant="outline" :disabled="retrying" @click="retryDiary">
              <Icon name="refresh" />{{ retrying ? '恢复中…' : '恢复日记整理' }}
            </Button>
          </div>
        </div>
      </template>
    </CardContent>
  </Card>
</template>
