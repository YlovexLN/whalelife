<script setup vapor lang="ts">
import { computed, ref } from 'vue'
import PageHeader from '@/components/layout/PageHeader.vue'
import Badge from '@/components/ui/Badge.vue'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import CardContent from '@/components/ui/CardContent.vue'
import CardDescription from '@/components/ui/CardDescription.vue'
import CardFooter from '@/components/ui/CardFooter.vue'
import CardHeader from '@/components/ui/CardHeader.vue'
import CardTitle from '@/components/ui/CardTitle.vue'
import Icon from '@/components/ui/Icon.vue'
import { post } from '@/lib/api'

const props = withDefaults(defineProps<{ status?: any }>(), { status: null })
const emit = defineEmits<{ (event: "refresh"): void }>()

const pending = ref<string>("")
const failure = ref<string>("")

// builtin 为核心服务（models/personas/web…），不提供启停，也不与用户插件混排。
const allPlugins = computed<any[]>(() => (Array.isArray(props.status?.plugins) ? props.status.plugins : []))
const plugins = computed<any[]>(() => allPlugins.value.filter((plugin) => !plugin?.builtin))
const builtins = computed<any[]>(() => allPlugins.value.filter((plugin) => plugin?.builtin))
const pages = computed<any[]>(() => (Array.isArray(props.status?.pluginPages) ? props.status.pluginPages : []))

// 与主干 runtime.ts 的状态枚举保持一致：loading / active / stopped / failed / blocked。
const stateLabels: Record<string, string> = {
  loading: "加载中",
  active: "运行中",
  stopped: "已停止",
  failed: "故障",
  blocked: "被阻止",
}

function label(plugin: any) {
  return stateLabels[String(plugin?.status ?? "unknown")] ?? "未知"
}

function tone(plugin: any) {
  const state = String(plugin?.status ?? "")
  if (state === "active") return "success"
  if (state === "failed" || state === "blocked") return "destructive"
  return "outline"
}

function canManage(plugin: any) {
  return !plugin?.builtin
}

async function act(plugin: any, action: "start" | "stop" | "reload") {
  if (pending.value) return
  pending.value = plugin.id + ":" + action
  failure.value = ""
  try {
    await post("/api/plugin", { id: plugin.id, action })
    emit("refresh")
  } catch (caught: any) {
    failure.value = String(caught?.message ?? "操作失败")
  } finally {
    pending.value = ""
  }
}
</script>

<template>
  <PageHeader
    eyebrow="管理"
    title="插件管理"
    description="每个插件在独立子进程中运行；停用或故障只切割自身，不影响核心聊天与记忆。"
  >
    <template #actions>
      <Badge variant="secondary">{{ plugins.length }} 个插件</Badge>
      <Button variant="outline" size="sm" @click="emit('refresh')"><Icon name="refresh" />刷新</Button>
    </template>
  </PageHeader>

  <p v-if="failure" role="alert" class="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive break-all">
    {{ failure }}
  </p>

  <section class="@container">
    <div v-if="plugins.length" class="grid grid-cols-1 gap-4 @xl:grid-cols-2 @5xl:grid-cols-3">
      <Card v-for="plugin in plugins" :key="plugin.id">
        <CardHeader>
          <div class="flex min-w-0 items-center justify-between gap-2">
            <CardTitle class="min-w-0 truncate">{{ plugin.name || plugin.id }}</CardTitle>
            <Badge :variant="tone(plugin)">{{ label(plugin) }}</Badge>
          </div>
          <CardDescription class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span class="break-all font-mono">{{ plugin.id }}</span>
            <span v-if="plugin.version" class="font-mono">v{{ plugin.version }}</span>
            <Badge v-if="plugin.builtin" variant="outline">内置</Badge>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p class="text-xs leading-relaxed text-muted-foreground break-words">
            {{ plugin.description || "该插件没有提供说明。" }}
          </p>
          <p
            v-if="plugin.error"
            class="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-2 text-[11px] leading-relaxed text-destructive break-all"
          >
            {{ plugin.error }}
          </p>
        </CardContent>
        <CardFooter v-if="canManage(plugin)">
          <Button
            v-if="plugin.status === 'active'"
            variant="outline"
            size="sm"
            :disabled="pending !== ''"
            @click="act(plugin, 'stop')"
          >{{ pending === plugin.id + ":stop" ? "正在停用…" : "停用" }}</Button>
          <Button
            v-else
            size="sm"
            :disabled="pending !== ''"
            @click="act(plugin, 'start')"
          >{{ pending === plugin.id + ":start" ? "正在启用…" : "启用" }}</Button>
          <Button
            variant="ghost"
            size="sm"
            :disabled="pending !== ''"
            @click="act(plugin, 'reload')"
          ><Icon name="refresh" />{{ pending === plugin.id + ":reload" ? "重载中…" : "重载" }}</Button>
        </CardFooter>
      </Card>
    </div>

    <Card v-else>
      <CardContent class="flex flex-col items-center gap-2 py-12 text-center">
        <span class="grid size-11 place-items-center rounded-lg bg-muted text-muted-foreground">
          <Icon name="puzzle" class="size-5" />
        </span>
        <p class="text-sm font-semibold">尚未安装插件</p>
        <p class="max-w-[40ch] text-xs leading-relaxed text-muted-foreground">
          插件市场与安装流程仍在迁移，已安装的插件会在刷新后出现在这里。
        </p>
      </CardContent>
    </Card>
  </section>

  <section class="@container mt-6">
    <Card>
      <CardHeader>
        <CardTitle>插件页面</CardTitle>
        <CardDescription>插件经 ctx.web.page 注册的页面，以 iframe 挂载在控制台内。</CardDescription>
      </CardHeader>
      <CardContent>
        <p v-if="!pages.length" class="text-xs text-muted-foreground">没有注册任何插件页面。</p>
        <ul v-else class="divide-y divide-border">
          <li
            v-for="page in pages"
            :key="page.path || page.id"
            class="flex min-w-0 items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
          >
            <div class="min-w-0">
              <p class="truncate text-[13px] font-medium">{{ page.title || page.name || page.path }}</p>
              <p class="break-all font-mono text-[11px] text-muted-foreground">{{ page.path }}</p>
            </div>
            <Badge v-if="page.settings" variant="secondary">设置</Badge>
            <Badge v-if="page.navigation" variant="outline">导航</Badge>
          </li>
        </ul>
      </CardContent>
    </Card>
  </section>

  <section v-if="builtins.length" class="mt-6">
    <Card>
      <CardHeader>
        <CardTitle>内置核心服务</CardTitle>
        <CardDescription>由主干提供、不可停用，仅作状态展示。</CardDescription>
      </CardHeader>
      <CardContent>
        <div class="flex flex-wrap gap-2">
          <Badge v-for="service in builtins" :key="service.id" :variant="service.status === 'active' ? 'secondary' : 'outline'">
            {{ service.name || service.id }}
          </Badge>
        </div>
      </CardContent>
    </Card>
  </section>
</template>
