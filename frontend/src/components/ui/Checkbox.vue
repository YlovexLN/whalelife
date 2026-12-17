<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed } from 'vue'
import { cn } from '@/lib/utils'

// 原生 checkbox 保留键盘与读屏语义，只统一视觉。
const props = withDefaults(defineProps<{ modelValue?: boolean; id?: string; disabled?: boolean; class?: string }>(), {
  modelValue: false,
  disabled: false,
  class: "",
})
const emit = defineEmits<{ (event: 'update:modelValue', value: boolean): void }>()

const classes = computed(() => cn('size-4 shrink-0 cursor-pointer rounded border-input accent-[var(--color-primary)] disabled:cursor-not-allowed disabled:opacity-50', props.class))
</script>

<template>
  <input
    :id="id"
    type="checkbox"
    :checked="modelValue"
    :disabled="disabled"
    :class="classes"
    @change="emit('update:modelValue', ($event.target as HTMLInputElement).checked)"
  />
</template>
