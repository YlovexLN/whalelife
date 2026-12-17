<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import PageHeader from '@/components/layout/PageHeader.vue'
import Card from '@/components/ui/Card.vue'
import CardContent from '@/components/ui/CardContent.vue'
import Icon from '@/components/ui/Icon.vue'

const props = withDefaults(defineProps<{ title: string; description?: string }>(), {
  description: "",
})
</script>

<template>
  <PageHeader eyebrow="工作空间" :title="title" :description="description" />
  <Card>
    <CardContent class="flex flex-col items-center gap-2 py-12 text-center">
      <span class="grid size-11 place-items-center rounded-lg bg-muted text-muted-foreground">
        <Icon name="spark" class="size-5" />
      </span>
      <p class="text-sm font-semibold">该页面正在按新规范迁移</p>
      <p class="max-w-[40ch] text-xs leading-relaxed text-muted-foreground">
        骨架、配色与响应式基座已就位，业务表单将在后续提交中按 UI-SPEC 逐步接入。
      </p>
    </CardContent>
  </Card>
</template>
