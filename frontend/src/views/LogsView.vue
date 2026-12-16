<script setup vapor lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import PageHeader from '@/components/layout/PageHeader.vue'
import Badge from '@/components/ui/Badge.vue'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import CardContent from '@/components/ui/CardContent.vue'
import Icon from '@/components/ui/Icon.vue'
import Input from '@/components/ui/Input.vue'
import Switch from '@/components/ui/Switch.vue'
import { api } from '@/lib/api'

const lines = ref<string[]>([])
const filter = ref("")
const autoRefresh = ref(true)
const error = ref("")
const loading = ref(false)
let timer: ReturnType<typeof setInterval> | undefined

const filtered = computed(() => {
  const keyword = filter.value.trim().toLowerCase()
  if (!keyword) return lines.value
  return lines.value.filter((line) => line.toLowerCase().includes(keyword))
})

function scrollToBottom() {
  const box = document.getElementById("whalelife-log-box")
  if (box) box.scrollTop = box.scrollHeight
}

async function load(keepPosition: boolean) {
  if (loading.value) return
  loading.value = true
  try {
    const data = await api<string[]>("/api/logs")
    lines.value = Array.isArray(data) ? data : []
    error.value = ""
    if (!keepPosition) {
      await nextTick()
      scrollToBottom()
    }
  } catch (caught: any) {
    error.value = String(caught?.message ?? "无法读取日志")
  } finally {
    loading.value = false
  }
}

function applyFilter() {
  nextTick(() => scrollToBottom())
}

onMounted(() => {
  load(false)
  timer = setInterval(() => {
    if (autoRefresh.value) load(false)
  }, 3000)
})

onUnmounted(() => {
  if (timer) clearInterval(timer)
})
</script>

<template>
  <PageHeader
    eyebrow="管理"
    title="运行日志"
    description="主干记录的行为与结果；自动刷新每 3 秒拉取一次 /api/logs。"
  >
    <template #actions>
      <Badge variant="secondary" class="tabular-nums">{{ filtered.length }} / {{ lines.length }} 行</Badge>
      <Button variant="outline" size="sm" :disabled="loading" @click="load(false)">
        <Icon name="refresh" />刷新
      </Button>
    </template>
  </PageHeader>

  <Card>
    <CardContent class="flex flex-col gap-3">
      <div class="flex flex-wrap items-center gap-3">
        <div class="min-w-[200px] flex-1">
          <Input
            v-model="filter"
            type="search"
            placeholder="筛选日志关键字…"
            class="h-8 text-xs"
            @update:model-value="applyFilter"
          />
        </div>
        <label class="flex shrink-0 cursor-pointer items-center gap-2 text-xs text-muted-foreground">
          <Switch v-model="autoRefresh" />
          <span>自动刷新</span>
        </label>
      </div>

      <p v-if="error" role="alert" class="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive break-all">
        {{ error }}
      </p>

      <div
        id="whalelife-log-box"
        class="max-h-[60vh] min-h-[240px] overflow-auto rounded-lg border border-border bg-muted/50 p-3 font-mono text-[11px] leading-relaxed text-foreground"
      >
        <p v-if="!filtered.length" class="text-muted-foreground">
          {{ lines.length ? "没有匹配该关键字的日志。" : "暂无日志。" }}
        </p>
        <p v-for="(line, index) in filtered" :key="index" class="whitespace-pre-wrap break-all tabular-nums">
          {{ line }}
        </p>
      </div>
    </CardContent>
  </Card>
</template>
