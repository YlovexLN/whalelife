<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed } from 'vue'
import Icon from '@/components/ui/Icon.vue'
import { cn } from '@/lib/utils'

// 规范 3.3：数值加 tabular-nums；规范 4.3：图标固定尺寸，不随长文本压缩。
const props = withDefaults(
  defineProps<{ label: string; value: string | number; hint?: string; icon?: string; tone?: "default" | "success" | "warning" }>(),
  { hint: "", icon: "", tone: "default" },
)

const valueClass = computed(() =>
  cn(
    'text-[22px] font-semibold leading-none tabular-nums tracking-tight',
    props.tone === 'success' && 'text-success',
    props.tone === 'warning' && 'text-warning',
  ),
)
</script>

<template>
  <div class="@container flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card p-4">
    <div class="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
      <Icon v-if="icon" :name="icon" class="size-3.5" />
      <span class="min-w-0 truncate">{{ label }}</span>
    </div>
    <p :class="valueClass">{{ value }}</p>
    <p v-if="hint" class="min-w-0 text-[11px] leading-normal text-muted-foreground">{{ hint }}</p>
  </div>
</template>
