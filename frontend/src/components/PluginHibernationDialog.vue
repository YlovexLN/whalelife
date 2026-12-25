<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
import Badge from '@/components/ui/Badge.vue'
import Icon from '@/components/ui/Icon.vue'
import { api, post } from '@/lib/api'
import { buildHibernationSavePayload, validIdleMinutes, type HibernationSnapshot } from '@/lib/plugin-hibernation'
import { refreshHibernationState, sharedHibernation } from '@/lib/hibernation-state'

const props = defineProps<{ status?: any }>()
const emit = defineEmits<{ (event: 'saved'): void }>()

const open = ref(false)
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const draft = reactive({ enabled: false, idleMinutes: '5', alwaysOn: new Set<string>() })

const names = computed(() => {
  const map = new Map<string, string>()
  for (const p of props.status?.plugins || []) map.set(String(p.id), String(p.name || p.id))
  return map
})

const data = computed<HibernationSnapshot | null>(() => sharedHibernation.data)
const eligiblePlugins = computed(() => (data.value?.plugins || []).filter((p) => p.eligible))
const unavailablePlugins = computed(() => (data.value?.plugins || []).filter((p) => !p.eligible))
const showUnavailable = ref(false)

function toggleAlwaysOn(id: string, checked: boolean) {
  if (checked) draft.alwaysOn.add(id)
  else draft.alwaysOn.delete(id)
}

async function loadForDialog() {
  loading.value = true
  error.value = ''
  const snap = await refreshHibernationState()
  loading.value = false
  if (!snap) {
    error.value = '无法读取插件休眠设置，请检查宿主版本或稍后重试。'
    return
  }
  draft.enabled = snap.enabled
  draft.idleMinutes = String(snap.idleMinutes)
  draft.alwaysOn = new Set(snap.alwaysOn)
}

async function openDialog() {
  open.value = true
  showUnavailable.value = false
  await loadForDialog()
}

async function save() {
  if (!data.value || saving.value) return
  const idle = validIdleMinutes(draft.idleMinutes)
  if (idle === null) {
    error.value = '闲置时间请填写 1–1440 之间的整数分钟。'
    return
  }
  saving.value = true
  error.value = ''
  try {
    const payload = buildHibernationSavePayload(data.value, draft.enabled, idle, [...draft.alwaysOn])
    await post('/api/plugin-hibernation', payload)
    await refreshHibernationState()
    open.value = false
    emit('saved')
  } catch (err: any) {
    error.value = String(err?.message ?? '保存失败')
  } finally {
    saving.value = false
  }
}

onMounted(() => { if (sharedHibernation.supported) void refreshHibernationState() })
</script>

<template>
  <Button
    v-if="sharedHibernation.supported"
    id="plugin-hibernation-open"
    variant="outline"
    size="sm"
    aria-haspopup="dialog"
    :disabled="!sharedHibernation.loaded"
    @click="openDialog"
  >
    <Icon name="sliders" />插件休眠{{ data ? " · " + (data.enabled ? "开" : "关") : "" }}
  </Button>

  <Teleport to="body">
    <div v-if="open" id="plugin-hibernation-dialog" class="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-3" role="dialog" aria-modal="true" aria-label="插件休眠" @click.self="!saving && (open = false)">
      <div class="max-h-[90vh] w-[min(600px,96vw)] overflow-auto rounded-xl border border-border bg-card p-4 text-sm shadow-2xl">
        <div class="mb-3 flex items-center justify-between">
          <h2 class="text-base font-semibold">插件休眠</h2>
          <Button variant="ghost" size="sm" :disabled="saving" @click="open = false">关闭</Button>
        </div>
        <p v-if="error" role="alert" class="mb-3 text-xs text-destructive">{{ error }}</p>
        <p v-if="loading" class="py-6 text-center text-xs text-muted-foreground">正在读取休眠设置…</p>
        <div v-else-if="data" class="flex flex-col gap-4">
          <label class="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
            <span>
              <span class="block font-medium">空闲时自动休眠</span>
              <span class="mt-1 block text-xs text-muted-foreground">仅释放支持休眠的插件进程。下次使用时自动唤醒，首次响应可能稍慢。已停用的插件不会被唤醒。</span>
            </span>
            <input id="hibernation-enabled" type="checkbox" role="switch" class="size-4 accent-primary" v-model="draft.enabled" />
          </label>
          <label class="flex items-center justify-between gap-3">
            <span>
              <span class="block font-medium">闲置时间（分钟）</span>
              <span class="mt-1 block text-xs text-muted-foreground">可填 1–1440 的整数，默认 5 分钟。</span>
            </span>
            <Input id="hibernation-idle-minutes" v-model="draft.idleMinutes" type="number" min="1" max="1440" step="1" class="w-28" />
          </label>
          <div>
            <h3 class="font-medium">保持常驻</h3>
            <p class="mt-1 text-xs text-muted-foreground">勾选后，即使开启自动休眠，这些插件也会保持运行。</p>
            <div class="mt-2 flex flex-col gap-1.5">
              <label v-for="p in eligiblePlugins" :key="p.id" class="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs">
                <input type="checkbox" class="accent-primary" :checked="draft.alwaysOn.has(p.id)" @change="toggleAlwaysOn(p.id, ($event.target as HTMLInputElement).checked)" />
                <span class="font-medium">{{ names.get(p.id) || p.id }}</span>
                <code class="text-muted-foreground">{{ p.id }}</code>
              </label>
              <p v-if="!eligiblePlugins.length" class="text-xs text-muted-foreground">当前没有可休眠的插件。</p>
            </div>
          </div>
          <div v-if="unavailablePlugins.length">
            <Button variant="outline" size="sm" @click="showUnavailable = !showUnavailable">
              {{ showUnavailable ? '收起' : '展开' }}暂不参与休眠（{{ unavailablePlugins.length }}）
            </Button>
            <ul v-if="showUnavailable" class="mt-2 flex flex-col gap-1.5">
              <li v-for="p in unavailablePlugins" :key="p.id" class="rounded-lg border border-border px-3 py-2 text-xs">
                <span class="font-medium">{{ names.get(p.id) || p.id }}</span>
                <span class="ml-2 text-muted-foreground">{{ p.reason || "当前不支持休眠" }}</span>
              </li>
            </ul>
          </div>
          <p class="text-xs text-muted-foreground">内存为插件进程的常驻内存（RSS），不含外部程序。点击页面顶部刷新可更新读数。</p>
          <div class="flex justify-end gap-2">
            <Button variant="ghost" size="sm" :disabled="saving" @click="open = false">取消</Button>
            <Button size="sm" :disabled="saving" @click="save">{{ saving ? "保存中…" : "保存" }}</Button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>