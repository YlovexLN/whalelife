<script setup vapor lang="ts">
import { computed } from 'vue'
import PageHeader from '@/components/layout/PageHeader.vue'
import Badge from '@/components/ui/Badge.vue'
import Button from '@/components/ui/Button.vue'
import Card from '@/components/ui/Card.vue'
import CardHeader from '@/components/ui/CardHeader.vue'
import CardTitle from '@/components/ui/CardTitle.vue'
import CardDescription from '@/components/ui/CardDescription.vue'
import CardContent from '@/components/ui/CardContent.vue'
import CardFooter from '@/components/ui/CardFooter.vue'
import Icon from '@/components/ui/Icon.vue'

const props = withDefaults(defineProps<{ status?: any }>(), { status: null })

const models = computed<any[]>(() => (Array.isArray(props.status?.models) ? props.status.models : []))
</script>

<template>
  <PageHeader
    eyebrow="工作空间"
    title="模型服务"
    description="模型连接由主干统一管理，插件按配置 ID 读取，不在插件内保存密钥。"
  >
    <template #actions>
      <Badge variant="secondary">{{ models.length }} 条连接</Badge>
    </template>
  </PageHeader>

  <!-- 规范 4.3：卡片三段式 + mt-auto，保证同排卡片底部按钮水平对齐 -->
  <section class="@container">
    <div v-if="models.length" class="grid grid-cols-1 gap-4 @xl:grid-cols-2 @5xl:grid-cols-3">
      <Card v-for="model in models" :key="model.id + model.model">
        <CardHeader>
          <div class="flex min-w-0 items-center justify-between gap-2">
            <CardTitle class="min-w-0 truncate">{{ model.id }}</CardTitle>
            <Badge variant="success">已配置</Badge>
          </div>
          <CardDescription class="break-all font-mono">{{ model.model }}</CardDescription>
        </CardHeader>
        <CardContent>
          <p class="text-xs leading-relaxed text-muted-foreground">
            该连接由主干保存密钥与参数；插件只经公开接口读取，无法取得原始 Key。
          </p>
        </CardContent>
        <CardFooter>
          <Button variant="outline" size="sm" disabled>
            <Icon name="sliders" />编辑参数
          </Button>
          <span class="ml-auto text-[11px] text-muted-foreground">迁移中</span>
        </CardFooter>
      </Card>
    </div>

    <Card v-else>
      <CardContent class="flex flex-col items-center gap-2 py-12 text-center">
        <span class="grid size-11 place-items-center rounded-lg bg-muted text-muted-foreground">
          <Icon name="cube" class="size-5" />
        </span>
        <p class="text-sm font-semibold">还没有模型服务</p>
        <p class="max-w-[36ch] text-xs leading-relaxed text-muted-foreground">
          模型连接由主干统一配置，配置完成后此处会列出全部条目。
        </p>
      </CardContent>
    </Card>
  </section>
</template>
