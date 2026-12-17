<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
// 规范 4.3：左侧标题+副标题，右侧操作组，移动端自动折行且不挤压标题。
const props = withDefaults(defineProps<{ title: string; description?: string; eyebrow?: string }>(), {
  description: "",
  eyebrow: "",
})
</script>

<template>
  <div class="mb-5 flex flex-wrap items-start justify-between gap-3 md:mb-6">
    <div class="flex min-w-0 flex-col gap-2">
      <p
        v-if="eyebrow"
        class="text-[11px] font-semibold uppercase leading-4 tracking-wider text-muted-foreground"
      >{{ eyebrow }}</p>
      <h1 class="text-2xl font-semibold leading-tight tracking-tight">{{ title }}</h1>
      <p v-if="description" class="text-xs leading-normal text-muted-foreground">
        {{ description }}
      </p>
    </div>
    <div class="flex shrink-0 flex-wrap items-center gap-2">
      <slot name="actions" />
    </div>
  </div>
</template>