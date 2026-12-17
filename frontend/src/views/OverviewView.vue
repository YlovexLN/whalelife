<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed } from 'vue'
import PageHeader from '@/components/layout/PageHeader.vue'
import StatCard from '@/components/layout/StatCard.vue'
import Button from '@/components/ui/Button.vue'
import Badge from '@/components/ui/Badge.vue'
import Card from '@/components/ui/Card.vue'
import CardHeader from '@/components/ui/CardHeader.vue'
import CardTitle from '@/components/ui/CardTitle.vue'
import CardDescription from '@/components/ui/CardDescription.vue'
import CardContent from '@/components/ui/CardContent.vue'
import CardFooter from '@/components/ui/CardFooter.vue'
import Icon from '@/components/ui/Icon.vue'
import { navigate } from '@/lib/router'

const props = withDefaults(defineProps<{ status?: any }>(), { status: null })
const emit = defineEmits<{ (event: "refresh"): void }>()

// 规范 3.3：数值一律 tabular-nums，未知值统一显示破折号，不猜测数据。
function formatBytes(bytes: unknown) {
  const value = Number(bytes)
  if (!Number.isFinite(value) || value <= 0) return "0 B"
  const units = ["B", "KB", "MB", "GB", "TB"]
  let index = 0
  let size = value
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024
    index += 1
  }
  return (index === 0 ? String(Math.round(size)) : size.toFixed(1)) + " " + units[index]
}

const models = computed<any[]>(() => (Array.isArray(props.status?.models) ? props.status.models : []))
// /api/status 的 plugins 含内置核心服务（builtin:true），统计与列表只算用户插件。
const plugins = computed<any[]>(() => (Array.isArray(props.status?.plugins) ? props.status.plugins.filter((plugin: any) => !plugin?.builtin) : []))
const pages = computed<any[]>(() => (Array.isArray(props.status?.pluginPages) ? props.status.pluginPages : []))

const personaName = computed(() => props.status?.personaName || props.status?.persona || "—")
// 主干 permission 只有 off/ask/full 三档（core/permission.ts），显示中文。
const permission = computed(() => {
  const value = String(props.status?.permission ?? "")
  if (value === "full") return "完全允许"
  if (value === "ask") return "每次确认"
  if (value === "off") return "已关闭"
  return value || "—"
})

// 记忆更新时间是 ISO 字符串，按浏览器本地时区格式化，避免直接显示 UTC 原文。
function formatTime(value: unknown) {
  if (!value) return "—"
  const text = String(value)
  const date = new Date(text)
  if (Number.isNaN(date.getTime())) return text
  const pad = (input: number) => String(input).padStart(2, "0")
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) + " " +
    pad(date.getHours()) + ":" + pad(date.getMinutes())
}
// 主干 /api/status 的 clock 是对象 { timezone, local, ... }，老版本可能是字符串，两者都兼容。
const clock = computed(() => {
  const value = props.status?.clock
  if (!value) return "—"
  if (typeof value === "string") return value
  return value.local || "—"
})

const rows = computed(() => [
  { label: "核心状态", value: props.status?.core === "running" ? "运行中" : "未连接" },
  { label: "本地时钟", value: clock.value },
  { label: "当前人格", value: personaName.value },
  { label: "使用权限", value: permission.value },
  { label: "记忆更新时间", value: formatTime(props.status?.memory?.updatedAt) },
])

// 插件状态一律显示中文，未知状态不猜测含义。
const stateLabels: Record<string, string> = {
  running: "运行中",
  active: "运行中",
  enabled: "运行中",
  stopped: "已停止",
  paused: "已暂停",
  failed: "故障",
  error: "故障",
  blocked: "已阻止",
  unknown: "未知",
}

function pluginState(plugin: any) {
  return String(plugin?.state ?? plugin?.status ?? "unknown")
}

function pluginLabel(plugin: any) {
  const state = pluginState(plugin)
  return stateLabels[state] ?? state
}

function pluginTone(plugin: any) {
  const state = pluginState(plugin)
  if (state === "running" || state === "active" || state === "enabled") return "success"
  if (state === "failed" || state === "blocked" || state === "error") return "destructive"
  return "outline"
}
</script>

<template>
  <PageHeader eyebrow="工作空间" title="概览" description="本机模型、人格、插件与记忆的当前状态。">
    <template #actions>
      <Button variant="outline" size="sm" @click="emit('refresh')">
        <Icon name="refresh" />刷新状态
      </Button>
      <Button size="sm" @click="navigate('chat')"><Icon name="chat" />开始聊天</Button>
    </template>
  </PageHeader>

  <!-- 统计卡：移动端 2 列，桌面 4 列（容器查询，不依赖视口） -->
  <section class="@container mb-5">
    <div class="grid grid-cols-2 gap-3 @2xl:grid-cols-4 @4xl:gap-4">
      <StatCard label="模型连接" :value="models.length" hint="已配置的模型条目" icon="cube" />
      <StatCard label="人格" :value="personaName" :hint="'权限：' + permission" icon="persona" />
      <StatCard label="插件" :value="plugins.length" hint="已安装的插件" icon="puzzle" />
      <StatCard
        label="记忆会话"
        :value="status?.memory?.files ?? 0"
        :hint="formatBytes(status?.memory?.bytes)"
        icon="database"
      />
    </div>
  </section>

  <section class="@container">
    <div class="grid grid-cols-1 gap-4 @3xl:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>服务状态</CardTitle>
          <CardDescription>主干自检结果，刷新后即时更新。</CardDescription>
        </CardHeader>
        <CardContent>
          <dl class="divide-y divide-border">
            <div
              v-for="row in rows"
              :key="row.label"
              class="flex items-baseline justify-between gap-4 py-2.5 first:pt-0 last:pb-0"
            >
              <dt class="shrink-0 text-xs text-muted-foreground">{{ row.label }}</dt>
              <dd class="min-w-0 break-all text-right text-[13px] font-medium tabular-nums">{{ row.value }}</dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>模型服务</CardTitle>
          <CardDescription>文本模型由主干统一配置，插件按配置 ID 读取。</CardDescription>
        </CardHeader>
        <CardContent>
          <p v-if="!models.length" class="text-xs text-muted-foreground">尚未配置模型服务。</p>
          <ul v-else class="divide-y divide-border">
            <li
              v-for="model in models"
              :key="model.id + model.model"
              class="flex min-w-0 items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
            >
              <span class="min-w-0 break-all text-[13px] font-medium">{{ model.id }}</span>
              <span class="min-w-0 shrink-0 truncate font-mono text-[11px] text-muted-foreground">
                {{ model.model }}
              </span>
            </li>
          </ul>
        </CardContent>
        <CardFooter>
          <Button variant="ghost" size="sm" @click="navigate('models')">
            查看全部模型<Icon name="chevron-down" class="-rotate-90" />
          </Button>
        </CardFooter>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>插件</CardTitle>
          <CardDescription>已安装插件在独立子进程中运行，故障只切割自身。</CardDescription>
        </CardHeader>
        <CardContent>
          <p v-if="!plugins.length" class="text-xs text-muted-foreground">尚未安装插件。</p>
          <ul v-else class="divide-y divide-border">
            <li
              v-for="plugin in plugins.slice(0, 6)"
              :key="plugin.id"
              class="flex min-w-0 items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
            >
              <span class="min-w-0 truncate text-[13px] font-medium">{{ plugin.name || plugin.id }}</span>
              <Badge :variant="pluginTone(plugin)">{{ pluginLabel(plugin) }}</Badge>
            </li>
          </ul>
        </CardContent>
        <CardFooter>
          <Button variant="ghost" size="sm" @click="navigate('plugins')">
            插件管理<Icon name="chevron-down" class="-rotate-90" />
          </Button>
        </CardFooter>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>插件页面</CardTitle>
          <CardDescription>插件通过 iframe 挂载在控制台内，样式与主干隔离。</CardDescription>
        </CardHeader>
        <CardContent>
          <p v-if="!pages.length" class="text-xs text-muted-foreground">没有注册任何插件页面。</p>
          <ul v-else class="grid gap-2">
            <li v-for="page in pages.slice(0, 6)" :key="page.path || page.id" class="min-w-0">
              <span class="block truncate text-[13px] font-medium">{{ page.title || page.name || page.path }}</span>
              <span class="block break-all font-mono text-[11px] text-muted-foreground">{{ page.path }}</span>
            </li>
          </ul>
        </CardContent>
      </Card>
    </div>
  </section>
</template>