<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed } from 'vue'
import { cn } from '@/lib/utils'

// 规范 4.3：控件统一 h-9；规范 3.3：长 ID/URL 允许换行，不做横向撑破。
const props = withDefaults(
  defineProps<{
    modelValue?: string
    type?: string
    placeholder?: string
    disabled?: boolean
    class?: string
    autocomplete?: string
  }>(),
  { modelValue: "", type: "text", disabled: false, class: "" },
)
const emit = defineEmits<{ (event: 'update:modelValue', value: string): void }>()

const classes = computed(() => cn('h-9 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-[13px] text-foreground transition-colors placeholder:text-muted-foreground hover:border-primary/50 focus-visible:border-primary disabled:cursor-not-allowed disabled:opacity-50', props.class))
</script>

<template>
  <input
    :type="type"
    :value="modelValue"
    :placeholder="placeholder"
    :disabled="disabled"
    :autocomplete="autocomplete"
    :class="classes"
    @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
  />
</template>
