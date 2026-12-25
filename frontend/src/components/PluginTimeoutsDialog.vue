<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import Button from '@/components/ui/Button.vue'
import Icon from '@/components/ui/Icon.vue'
import { api, post } from '@/lib/api'
import {
  isTimeoutBadInput,
  mergeTimeoutField,
  parsePluginTimeout,
  pluginTimeoutInfo,
  pluginTimeoutSaveOutcome,
  pluginTimeoutWillReload,
  timeoutFieldValue,
  type PluginTimeoutView,
  type TimeoutDraftField,
  timeoutBadInputError,
} from '@/lib/plugin-timeouts'

const props = withDefaults(defineProps<{ open?: boolean; status?: any }>(), { open: false, status: null })
const emit = defineEmits<{ (event: 'close'): void; (event: 'refresh'): void }>()

const data = ref<PluginTimeoutView | null>(null)
const failure = ref('')
const notice = ref('')
const noticeError = ref(false)
const busy = ref(false)
const search = ref('')
const globalField = reactive<TimeoutDraftField>({ draft: '', base: '' })
const fields = reactive<Record<string, TimeoutDraftField>>({})

// 与旧版一致：只列已安装的扩展插件（非 builtin），按 id 排序。
const pluginList = computed<any[]>(() =>
  (Array.isArray(props.status?.plugins) ? props.status.plugins : [])
    .filter((plugin: any) => !plugin?.builtin)
    .slice()
    .sort((a: any, b: any) => String(a.id).localeCompare(String(b.id))),
)

const filtered = computed<any[]>(() => {
  const q = search.value.trim().toLowerCase()
  if (!q) return pluginList.value
  return pluginList.value.filter(
    (plugin: any) =>
      String(plugin?.name || plugin?.id || '').toLowerCase().includes(q) ||
      String(plugin?.id || '').toLowerCase().includes(q),
  )
})

function say(text: string, isError = false) {
  notice.value = text
  noticeError.value = isError
}

function resetFields(next: PluginTimeoutView) {
  globalField.draft = timeoutFieldValue(next.callTimeoutMs)
  globalField.base = globalField.draft
  for (const key of Object.keys(fields)) delete fields[key]
  for (const plugin of pluginList.value) {
    const info = pluginTimeoutInfo(next, plugin.id)
    fields[plugin.id] = { draft: timeoutFieldValue(info.own), base: timeoutFieldValue(info.own) }
  }
}

// 每次打开/关闭都递增：关闭过的弹窗对应的迟到响应不得重置后来打开的表单草稿。
let loadSeq = 0
async function load() {
  const seq = ++loadSeq
  failure.value = ''
  notice.value = ''
  noticeError.value = false
  try {
    const next = await api<PluginTimeoutView>('/api/plugin-runtime')
    if (seq !== loadSeq || !props.open) return
    data.value = next
    resetFields(next)
  } catch (error: any) {
    if (seq !== loadSeq || !props.open) return
    failure.value = String(error?.message ?? '无法读取插件运行设置')
  }
}

watch(
  () => props.open,
  (open) => {
    if (!open) {
      // 关闭时作废在途读取：重开后第一次读取返回时不能覆盖新表单。
      loadSeq += 1
      return
    }
    search.value = ''
    data.value = null
    void load()
  },
  { immediate: true },
)

onUnmounted(() => {
  loadSeq += 1
})

// 列表刷新后新出现的插件补上输入框（跟随全局）。
watch(pluginList, (list) => {
  if (!data.value) return
  for (const plugin of list) {
    if (fields[plugin.id]) continue
    const info = pluginTimeoutInfo(data.value, plugin.id)
    fields[plugin.id] = { draft: timeoutFieldValue(info.own), base: timeoutFieldValue(info.own) }
  }
})

function close() {
  if (busy.value) return
  emit('close')
}

/** 保存后重新读取：未编辑字段跟随服务端，改过的字段若服务端也变了就标冲突并保留旧版本号。 */
function settle(fresh: PluginTimeoutView): boolean {
  let conflict = false
  const globalNext = mergeTimeoutField(globalField, timeoutFieldValue(fresh.callTimeoutMs))
  globalField.draft = globalNext.field.draft
  globalField.base = globalNext.field.base
  if (globalNext.conflict) conflict = true
  for (const plugin of pluginList.value) {
    const field = fields[plugin.id]
    if (!field) continue
    const info = pluginTimeoutInfo(fresh, plugin.id)
    const merged = mergeTimeoutField(field, timeoutFieldValue(info.own))
    field.draft = merged.field.draft
    field.base = merged.field.base
    if (merged.conflict) conflict = true
  }
  return conflict
}

async function reread(): Promise<PluginTimeoutView | null> {
  try {
    return await api<PluginTimeoutView>('/api/plugin-runtime')
  } catch {
    return null
  }
}

// 非响应式记录每次原生 input 事件瞬间的 badInput：避免 v-model 回写 input.value 时浏览器清掉 badInput 标志。
const lastBadInputBySelector = new Map<string, boolean>()
function recordBadInput(key: string, event: Event) {
  const target = event.target as HTMLInputElement | null
  lastBadInputBySelector.set(key, target?.validity?.badInput === true)
}
function wasBadInputOnLastEdit(key: string): boolean {
  return lastBadInputBySelector.get(key) === true
}

function pluginTimeoutSelector(id: string): string {
  return 'input[data-plugin-timeout="' + CSS.escape(id) + '"]'
}

function timeoutInputEl(selector: string): HTMLInputElement | null {
  const root = document.getElementById('plugin-timeouts-dialog')
  const el = (root ?? document).querySelector(selector)
  return el && el.tagName === 'INPUT' ? (el as HTMLInputElement) : null
}

async function saveGlobal() {
  if (!data.value || busy.value) return
  const globalEl = timeoutInputEl('#plugin-timeout-global')
  // 必修 6：Chrome 输入 1e 或 - 时 value 变成空串但 badInput=true，不能当成清空保存
  if (wasBadInputOnLastEdit('#plugin-timeout-global') || isTimeoutBadInput(globalEl)) {
    say(timeoutBadInputError(), true)
    return
  }
  const parsed = parsePluginTimeout(globalEl ? globalEl.value : globalField.draft, data.value.bounds, false)
  if (!parsed.ok) {
    say(parsed.error, true)
    return
  }
  busy.value = true
  say('正在保存…')
  try {
    const saved = await post<any>('/api/plugin-runtime', { revision: data.value.revision, callTimeoutMs: parsed.value })
    globalField.base = String(parsed.value)
    globalField.draft = String(parsed.value)
    data.value = { ...data.value, ...saved }
    emit('refresh')
    const fresh = await reread()
    if (!fresh) {
      say('全局调用时长已保存，但未能读取最新配置，请重开后核对。', true)
      return
    }
    const conflict = settle(fresh)
    if (!conflict) data.value = fresh
    say(
      '全局调用时长已保存，重启宿主后生效。当前配置 ' + fresh.callTimeoutMs + ' 毫秒，运行中 ' + fresh.activeGlobalMs + ' 毫秒。' +
        (conflict ? '其他草稿对应的设置也已变化，请保留草稿并重开窗口核对。' : ''),
      conflict,
    )
  } catch (error: any) {
    say(String(error?.message ?? '保存失败'), true)
  } finally {
    busy.value = false
  }
}

async function savePlugin(plugin: any) {
  if (!data.value || busy.value) return
  const id = String(plugin?.id ?? '')
  const field = fields[id]
  if (!field) return
  const sel = pluginTimeoutSelector(id)
  const inputEl = timeoutInputEl(sel)
  // 必修 6：未输完的数字（badInput=true）不写入、不重载，提示补全
  if (wasBadInputOnLastEdit(sel) || isTimeoutBadInput(inputEl)) {
    say(timeoutBadInputError(), true)
    return
  }
  const rawDraft = inputEl ? inputEl.value : field.draft
  const parsed = parsePluginTimeout(rawDraft, data.value.bounds, true)
  if (!parsed.ok) {
    say(parsed.error, true)
    return
  }
  const reload = pluginTimeoutWillReload(data.value, plugin)
  busy.value = true
  say('正在保存…')
  let persisted = false
  try {
    // 单插件保存由服务端在同一次请求里完成重载（reload=true），迟到的成功回执不会再重载一次。
    const saved = await post<any>('/api/plugin-runtime', {
      revision: data.value.revision,
      overrides: { [id]: parsed.value },
      reload,
    })
    persisted = true
    field.base = field.draft
    data.value = { ...data.value, ...saved }
    emit('refresh')
    const fresh = await reread()
    const outcome = pluginTimeoutSaveOutcome(saved, id, reload)
    if (!fresh) {
      say(id + ' ' + outcome.text + '。未能读取最新配置和运行值，请重开窗口核对。', true)
      return
    }
    const conflict = settle(fresh)
    if (!conflict) data.value = fresh
    const info = pluginTimeoutInfo(fresh, id)
    const actual =
      info.live === undefined
        ? '未检测到运行值，下次启动时生效'
        : '当前生效 ' + info.live + ' 毫秒' + (info.pending ? '，需重载' : '')
    say(
      id + ' ' + outcome.text + '。当前配置 ' + (info.own ?? fresh.activeGlobalMs) + ' 毫秒，' + actual +
        (conflict ? '。其他草稿对应的设置也已变化，请保留草稿并重开窗口核对。' : '') +
        (outcome.error ? '。本次重载错误：' + outcome.error : ''),
      conflict || info.pending || outcome.failed,
    )
  } catch (error: any) {
    if (persisted) say('设置已保存，未能确认最新配置和运行值，请重开窗口核对。' + String(error?.message ?? ''), true)
    else say(String(error?.message ?? '保存失败'), true)
  } finally {
    busy.value = false
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && props.open && !busy.value) close()
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      id="plugin-timeouts-dialog"
      class="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-3 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="插件调用超时（高级设置）"
      @click.self="close"
    >
      <div class="max-h-[90vh] w-[min(780px,96vw)] overflow-auto rounded-xl border border-border bg-card p-4 text-sm shadow-2xl">
        <div class="mb-2 flex items-center justify-between gap-3">
          <h2 class="text-base font-semibold">插件调用超时（高级设置）</h2>
          <button
            type="button"
            id="plugin-timeout-close"
            aria-label="关闭对话框"
            class="grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            @click="close"
          >
            <Icon name="plus" class="size-4 rotate-45" />
          </button>
        </div>

        <p v-if="failure" role="alert" class="mb-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {{ failure }}
        </p>

        <template v-if="data">
          <p class="mb-3 text-xs leading-relaxed text-muted-foreground">
            调用时长是宿主等待一次插件调用的上限，超时会切割该插件。允许 {{ data.bounds.min }}–{{ data.bounds.max }} 毫秒，默认
            {{ data.defaultCallTimeoutMs }}（{{ Math.round(data.defaultCallTimeoutMs / 60000) }} 分钟）。
          </p>

          <label class="mb-1 flex flex-col gap-1">
            <span class="text-xs font-medium">全局调用时长（毫秒）</span>
            <input
              id="plugin-timeout-global"
              v-model="globalField.draft"
              @input="recordBadInput('#plugin-timeout-global', $event)"
              type="number"
              :min="data.bounds.min"
              :max="data.bounds.max"
              step="1"
              :disabled="busy"
              class="h-9 w-full max-w-[240px] rounded-lg border border-border bg-background px-2.5 text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
            />
          </label>
          <div class="mb-3 mt-2 flex flex-wrap items-center gap-2">
            <Button id="plugin-timeout-global-save" size="sm" :disabled="busy" @click="saveGlobal">保存</Button>
            <small class="text-xs text-muted-foreground">当前全局值为 {{ data.activeGlobalMs }} 毫秒，保存后需重启宿主才生效。</small>
          </div>

          <div class="mb-2 flex flex-wrap items-center gap-2">
            <h3 class="text-[13px] font-medium">单个插件</h3>
            <input
              id="plugin-timeout-search"
              v-model="search"
              type="search"
              placeholder="搜索插件名或 id"
              aria-label="搜索插件（按名称或 id 过滤）"
              autocomplete="off"
              class="h-8 min-w-[200px] flex-1 rounded-lg border border-border bg-background px-2.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          <p class="mb-2 text-xs leading-relaxed text-muted-foreground">
            留空跟随当前全局值。运行中的插件保存后会重载，子插件和依赖它的插件可能短暂中断。未运行的插件下次启动时生效。
          </p>

          <ul class="grid gap-2">
            <li
              v-for="plugin in filtered"
              :key="plugin.id"
              class="plugin-timeout-item flex flex-wrap items-center gap-2 rounded-lg border border-border px-3 py-2"
            >
              <div class="plugin-timeout-name min-w-0 w-full text-[13px] sm:w-auto sm:flex-1">
                <strong class="mr-2 break-words">{{ plugin.name || plugin.id }}</strong>
                <code class="text-[11px] break-all text-muted-foreground">{{ plugin.id }}</code>
                <small class="plugin-timeout-live ml-2 block text-[11px] text-warning">
                  {{ pluginTimeoutInfo(data, plugin.id).pending ? '运行中 ' + pluginTimeoutInfo(data, plugin.id).live + ' 毫秒，待重载' : '' }}
                </small>
              </div>
              <input
                v-model="fields[plugin.id].draft"
                @input="recordBadInput(pluginTimeoutSelector(plugin.id), $event)"
                type="number"
                :min="data.bounds.min"
                :max="data.bounds.max"
                step="1"
                :placeholder="'跟随全局'"
                :title="pluginTimeoutInfo(data, plugin.id).tip"
                :aria-label="(plugin.name || plugin.id) + ' 的调用时长（毫秒）'"
                :data-plugin-timeout="plugin.id"
                :disabled="busy"
                class="h-8 w-28 rounded-lg border border-border bg-background px-2 text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              />
              <Button
                variant="outline"
                size="sm"
                :data-plugin-timeout-save="plugin.id"
                :disabled="busy"
                @click="savePlugin(plugin)"
              >{{ pluginTimeoutWillReload(data, plugin) ? '保存并重载' : '仅保存' }}</Button>
            </li>
          </ul>
          <p v-if="pluginList.length > 0 && filtered.length === 0" class="mt-2 text-xs text-muted-foreground">没有匹配的插件。</p>
          <p v-if="pluginList.length === 0" class="mt-2 text-xs text-muted-foreground">没有已安装的扩展插件。</p>
        </template>

        <p id="plugin-timeout-status" role="status" :class="noticeError ? 'mt-3 text-xs text-destructive' : 'mt-3 text-xs text-muted-foreground'">
          {{ notice }}
        </p>
      </div>
    </div>
  </Teleport>
</template>
