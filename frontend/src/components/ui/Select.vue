<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed } from 'vue'
import { cn } from '@/lib/utils'

// 原生 select 保证键盘与读屏可用；外观跟随统一控件高度 h-9。
const props = withDefaults(
  defineProps<{ modelValue?: string; disabled?: boolean; class?: string }>(),
  { modelValue: "", disabled: false, class: "" },
)
const emit = defineEmits<{ (event: 'update:modelValue', value: string): void }>()

const classes = computed(() => cn('h-9 w-full min-w-0 rounded-lg border border-input bg-card px-2.5 text-[13px] text-foreground transition-colors hover:border-primary/50 focus-visible:border-primary disabled:cursor-not-allowed disabled:opacity-50', props.class))
</script>

<template>
  <select
    :value="modelValue"
    :disabled="disabled"
    :class="classes"
    @change="emit('update:modelValue', ($event.target as HTMLSelectElement).value)"
  >
    <slot />
  </select>
</template>
