<script setup vapor lang="ts">
import { computed, onMounted, ref } from 'vue'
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
import Select from '@/components/ui/Select.vue'
import { api, post } from '@/lib/api'

// 绑定槽位与主干 config.model_bindings 的键一一对应（见 config.example.json）。
const slots = [
  { key: "chat", label: "对话模型", hint: "主对话、工具调用与网页聊天", type: "chat" },
  { key: "embedding", label: "向量模型", hint: "记忆召回用的嵌入模型", type: "embedding" },
  { key: "rerank", label: "重排模型", hint: "召回结果重排，可选", type: "rerank" },
  { key: "image", label: "图像模型", hint: "图片理解或生成", type: "image" },
  { key: "stt", label: "语音识别", hint: "语音转文字", type: "stt" },
  { key: "tts", label: "语音合成", hint: "文字转语音", type: "tts" },
]

const config = ref<any>(null)
const bindings = ref<Record<string, string>>({})
const personaModels = ref<Record<string, string>>({})
const loading = ref(true)
const saving = ref(false)
const error = ref("")
const notice = ref("")

function toDraft(value: any) {
  const next: Record<string, string> = {}
  for (const slot of slots) next[slot.key] = value?.bindings?.[slot.key] ?? ""
  return next
}

function toPersonaDraft(value: any) {
  const next: Record<string, string> = {}
  for (const persona of value?.personas ?? []) next[persona.id] = persona.model ?? ""
  return next
}

async function load() {
  loading.value = true
  error.value = ""
  try {
    const data = await api<any>("/api/model-config")
    config.value = data
    bindings.value = toDraft(data)
    personaModels.value = toPersonaDraft(data)
  } catch (caught: any) {
    error.value = String(caught?.message ?? "无法读取模型配置")
  } finally {
    loading.value = false
  }
}

const models = computed<any[]>(() => (Array.isArray(config.value?.models) ? config.value.models : []))
const personas = computed<any[]>(() => (Array.isArray(config.value?.personas) ? config.value.personas : []))

function optionsFor(type: string) {
  const typed = models.value.filter((model) => !type || model.type === type)
  return typed.length ? typed : models.value
}

const dirty = computed(() => {
  if (!config.value) return false
  return JSON.stringify(bindings.value) !== JSON.stringify(toDraft(config.value)) ||
    JSON.stringify(personaModels.value) !== JSON.stringify(toPersonaDraft(config.value))
})

async function save() {
  if (!config.value || saving.value) return
  saving.value = true
  error.value = ""
  notice.value = ""
  try {
    // 与主干 configDraft() 一致：回传完整快照；providers 缺 api_key 时由 protectKeys 保留原密钥。
    await post("/api/model-config", {
      revision: config.value.revision,
      timezone: config.value.timezone,
      providers: config.value.providers,
      models: config.value.models,
      bindings: bindings.value,
      personaModels: personaModels.value,
    })
    await load()
    notice.value = "配置已保存，将用于下一次请求。"
  } catch (caught: any) {
    error.value = String(caught?.message ?? "保存失败")
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>

<template>
  <PageHeader
    eyebrow="工作空间"
    title="使用配置"
    description="为不同能力选择模型绑定；留空则沿用默认或视为未配置。"
  >
    <template #actions>
      <Badge variant="secondary">{{ models.length }} 个模型</Badge>
      <Badge v-if="dirty" variant="warning">有未保存改动</Badge>
    </template>
  </PageHeader>

  <p v-if="error" role="alert" class="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive break-all">
    {{ error }}
  </p>
  <p v-if="notice" role="status" class="mb-4 rounded-lg border border-success/30 bg-success-soft px-3 py-2 text-xs leading-relaxed text-success">
    {{ notice }}
  </p>

  <div v-if="loading" class="text-sm text-muted-foreground">正在读取配置…</div>

  <div v-else class="@container">
    <section class="grid grid-cols-1 gap-4 @3xl:grid-cols-2">
    <Card>
      <CardHeader>
        <CardTitle>能力绑定</CardTitle>
        <CardDescription>每个能力对应一类模型；下拉只列出同类型模型，未配置时回退为全部模型。</CardDescription>
      </CardHeader>
      <CardContent>
        <div class="grid gap-4">
          <div v-for="slot in slots" :key="slot.key" class="grid gap-1.5">
            <div class="flex items-baseline justify-between gap-3">
              <label :for="'binding-' + slot.key" class="text-[13px] font-medium">{{ slot.label }}</label>
              <span class="shrink-0 font-mono text-[11px] text-muted-foreground">{{ slot.key }}</span>
            </div>
            <Select :id="'binding-' + slot.key" v-model="bindings[slot.key]">
              <option value="">未绑定</option>
              <option v-for="model in optionsFor(slot.type)" :key="model.id" :value="model.id">
                {{ model.name || model.id }} · {{ model.model }}
              </option>
            </Select>
            <p class="text-[11px] leading-normal text-muted-foreground">{{ slot.hint }}</p>
          </div>
        </div>
      </CardContent>
    </Card>

    <div class="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>人格模型覆盖</CardTitle>
          <CardDescription>留空则使用「对话模型」绑定。</CardDescription>
        </CardHeader>
        <CardContent>
          <p v-if="!personas.length" class="text-xs text-muted-foreground">还没有人格配置。</p>
          <div v-else class="grid gap-3">
            <div v-for="persona in personas" :key="persona.id" class="grid gap-1.5">
              <label :for="'persona-model-' + persona.id" class="flex min-w-0 items-baseline justify-between gap-3">
                <span class="min-w-0 truncate text-[13px] font-medium">{{ persona.name || persona.id }}</span>
                <span class="shrink-0 font-mono text-[11px] text-muted-foreground break-all">{{ persona.id }}</span>
              </label>
              <Select :id="'persona-model-' + persona.id" v-model="personaModels[persona.id]">
                <option value="">沿用对话模型</option>
                <option v-for="model in models" :key="model.id" :value="model.id">{{ model.name || model.id }}</option>
              </Select>
            </div>
          </div>
        </CardContent>
        <CardFooter class="justify-end">
          <Button variant="ghost" size="sm" :disabled="saving" @click="load">放弃改动</Button>
          <Button size="sm" :disabled="saving || !dirty" @click="save">
            <Icon name="check" />{{ saving ? "保存中…" : "保存配置" }}
          </Button>
        </CardFooter>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>已配置模型</CardTitle>
          <CardDescription>模型连接在「模型服务」中维护，这里只做绑定。</CardDescription>
        </CardHeader>
        <CardContent>
          <p v-if="!models.length" class="text-xs text-muted-foreground">尚未配置模型。</p>
          <ul v-else class="divide-y divide-border">
            <li v-for="model in models" :key="model.id" class="flex min-w-0 items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
              <span class="min-w-0 truncate text-[13px]">{{ model.name || model.id }}</span>
              <span class="shrink-0 font-mono text-[11px] text-muted-foreground">{{ model.type }}</span>
            </li>
          </ul>
        </CardContent>
      </Card>
    </div>
    </section>
  </div>
</template>
