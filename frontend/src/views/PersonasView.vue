<script setup vapor lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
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
import Input from '@/components/ui/Input.vue'
import Select from '@/components/ui/Select.vue'
import Textarea from '@/components/ui/Textarea.vue'
import { api, post } from '@/lib/api'

const config = ref<any>(null)
const selectedId = ref<string>("")
const prompt = ref<string>("")
const promptRevision = ref<string>("")
const originalPrompt = ref<string>("")
const loading = ref(true)
const loadingPrompt = ref(false)
const saving = ref(false)
const error = ref("")
const notice = ref("")

const creating = ref(false)
const newName = ref<string>("")
const newModel = ref<string>("")
const newPrompt = ref<string>("")

const personas = computed<any[]>(() => (Array.isArray(config.value?.personas) ? config.value.personas : []))
const models = computed<any[]>(() => (Array.isArray(config.value?.models) ? config.value.models : []))
const activePersona = computed(() => config.value?.activePersona ?? "")
const selected = computed(() => personas.value.find((persona) => persona.id === selectedId.value) ?? null)
const dirty = computed(() => prompt.value !== originalPrompt.value)

async function loadConfig() {
  loading.value = true
  try {
    const data = await api<any>("/api/model-config")
    config.value = data
    const list = Array.isArray(data?.personas) ? data.personas : []
    if (!list.some((persona: any) => persona.id === selectedId.value))
      selectedId.value = data?.activePersona ?? list[0]?.id ?? ""
  } catch (caught: any) {
    error.value = String(caught?.message ?? "无法读取人格配置")
  } finally {
    loading.value = false
  }
}

async function loadPrompt(id: string) {
  if (!id) {
    prompt.value = ""
    originalPrompt.value = ""
    promptRevision.value = ""
    return
  }
  loadingPrompt.value = true
  error.value = ""
  try {
    const data = await api<any>("/api/persona?id=" + encodeURIComponent(id))
    prompt.value = String(data?.prompt ?? "")
    originalPrompt.value = prompt.value
    promptRevision.value = String(data?.revision ?? "")
  } catch (caught: any) {
    error.value = String(caught?.message ?? "无法读取人格内容")
  } finally {
    loadingPrompt.value = false
  }
}

watch(selectedId, (id) => {
  notice.value = ""
  if (!creating.value) loadPrompt(id)
})

async function savePrompt() {
  if (!selected.value || saving.value) return
  saving.value = true
  error.value = ""
  notice.value = ""
  try {
    // /api/persona 会用快照里的 name/model 补全，只允许改正文。
    await post("/api/persona", { id: selected.value.id, prompt: prompt.value, revision: promptRevision.value })
    notice.value = "人格内容已保存。"
    await loadPrompt(selected.value.id)
  } catch (caught: any) {
    error.value = String(caught?.message ?? "保存失败")
  } finally {
    saving.value = false
  }
}

async function activate() {
  if (!selected.value || saving.value) return
  saving.value = true
  error.value = ""
  notice.value = ""
  try {
    await post("/api/persona/config", {
      configRevision: config.value.revision,
      id: selected.value.id,
      name: selected.value.name || selected.value.id,
      model: selected.value.model ?? null,
      prompt: prompt.value,
      revision: promptRevision.value,
      activate: true,
    })
    notice.value = "已切换为当前人格。"
    await loadConfig()
    await loadPrompt(selected.value.id)
  } catch (caught: any) {
    error.value = String(caught?.message ?? "切换失败")
  } finally {
    saving.value = false
  }
}

async function create() {
  if (saving.value) return
  if (!newName.value.trim() || !newPrompt.value.trim()) {
    error.value = "请填写人格名称与人格内容。"
    return
  }
  saving.value = true
  error.value = ""
  notice.value = ""
  try {
    await post("/api/persona/config", {
      configRevision: config.value.revision,
      name: newName.value.trim(),
      model: newModel.value || null,
      prompt: newPrompt.value,
      activate: false,
    })
    notice.value = "已创建新人格。"
    creating.value = false
    newName.value = ""
    newModel.value = ""
    newPrompt.value = ""
    const keep = selectedId.value
    selectedId.value = ""
    await loadConfig()
    selectedId.value = keep || config.value?.personas?.[0]?.id || ""
    await loadPrompt(selectedId.value)
  } catch (caught: any) {
    error.value = String(caught?.message ?? "创建失败")
  } finally {
    saving.value = false
  }
}

onMounted(async () => {
  await loadConfig()
  await loadPrompt(selectedId.value)
})
</script>

<template>
  <PageHeader
    eyebrow="工作空间"
    title="人格配置"
    description="人格决定鲸鲸的语气、边界与记忆倾向；正文保存后会立即用于下一次对话。"
  >
    <template #actions>
      <Badge variant="secondary">{{ personas.length }} 个人格</Badge>
      <Button variant="outline" size="sm" @click="creating = !creating">
        <Icon :name="creating ? 'chevron-down' : 'plus'" />{{ creating ? "取消新建" : "新建人格" }}
      </Button>
    </template>
  </PageHeader>

  <p v-if="error" role="alert" class="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive break-all">
    {{ error }}
  </p>
  <p v-if="notice" role="status" class="mb-4 rounded-lg border border-success/30 bg-success-soft px-3 py-2 text-xs leading-relaxed text-success">
    {{ notice }}
  </p>

  <Card v-if="creating" class="mb-4">
    <CardHeader>
      <CardTitle>新建人格</CardTitle>
      <CardDescription>创建后可随时切换为当前人格；不会自动启用。</CardDescription>
    </CardHeader>
    <CardContent>
      <div class="grid gap-4 @3xl:grid-cols-2">
        <div class="grid gap-1.5">
          <label for="new-persona-name" class="text-[13px] font-medium">人格名称</label>
          <Input id="new-persona-name" v-model="newName" placeholder="例如：鲸鲸" />
        </div>
        <div class="grid gap-1.5">
          <label for="new-persona-model" class="text-[13px] font-medium">专属模型（可选）</label>
          <Select id="new-persona-model" v-model="newModel">
            <option value="">沿用对话模型</option>
            <option v-for="model in models" :key="model.id" :value="model.id">{{ model.name || model.id }}</option>
          </Select>
        </div>
      </div>
      <div class="mt-4 grid gap-1.5">
        <label for="new-persona-prompt" class="text-[13px] font-medium">人格内容</label>
        <Textarea id="new-persona-prompt" v-model="newPrompt" :rows="8" placeholder="写下人格设定：身份、语气、边界与偏好…" />
      </div>
    </CardContent>
    <CardFooter class="justify-end">
      <Button variant="ghost" size="sm" @click="creating = false">取消</Button>
      <Button size="sm" :disabled="saving" @click="create"><Icon name="check" />创建</Button>
    </CardFooter>
  </Card>

  <div v-if="loading" class="text-sm text-muted-foreground">正在读取人格…</div>

  <div v-else class="@container">
    <section class="grid grid-cols-1 gap-4 @3xl:grid-cols-[260px_minmax(0,1fr)]">
    <Card class="h-fit">
      <CardHeader>
        <CardTitle>人格列表</CardTitle>
      </CardHeader>
      <CardContent>
        <p v-if="!personas.length" class="text-xs text-muted-foreground">还没有人格。</p>
        <nav class="grid gap-1" aria-label="人格列表">
          <button
            v-for="persona in personas"
            :key="persona.id"
            type="button"
            class="flex min-w-0 cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-[13px] transition-colors"
            :class="persona.id === selectedId ? 'bg-primary-soft font-semibold text-accent-foreground' : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'"
            :aria-current="persona.id === selectedId ? 'true' : undefined"
            @click="(creating = false), (selectedId = persona.id)"
          >
            <span class="min-w-0 truncate">{{ persona.name || persona.id }}</span>
            <Badge v-if="persona.id === activePersona" variant="success">使用中</Badge>
          </button>
        </nav>
      </CardContent>
    </Card>

    <Card>
      <CardHeader>
        <div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <CardTitle class="min-w-0 truncate">{{ selected ? selected.name || selected.id : "未选择人格" }}</CardTitle>
          <div class="flex shrink-0 items-center gap-2">
            <Badge v-if="selected && selected.id === activePersona" variant="success">当前人格</Badge>
            <Badge v-if="dirty" variant="warning">未保存</Badge>
          </div>
        </div>
        <CardDescription class="break-all font-mono">{{ selected ? selected.id : "" }}</CardDescription>
      </CardHeader>
      <CardContent>
        <div class="grid gap-1.5">
          <label for="persona-prompt" class="text-[13px] font-medium">人格内容</label>
          <Textarea
            id="persona-prompt"
            v-model="prompt"
            :rows="18"
            :disabled="!selected || loadingPrompt || saving"
            class="font-mono text-[12px]"
            placeholder="读取中…"
          />
          <p class="text-[11px] leading-normal text-muted-foreground">
            内容上限 32 KiB。保存使用读取时的版本号，若其他窗口已修改会提示重新读取。
          </p>
        </div>
      </CardContent>
      <CardFooter class="flex-wrap justify-end">
        <Button
          variant="outline"
          size="sm"
          :disabled="saving || !selected || selected.id === activePersona"
          @click="activate"
        >设为当前</Button>
        <Button size="sm" :disabled="saving || !dirty" @click="savePrompt">
          <Icon name="check" />{{ saving ? "保存中…" : "保存人格" }}
        </Button>
      </CardFooter>
    </Card>
    </section>
  </div>
</template>
