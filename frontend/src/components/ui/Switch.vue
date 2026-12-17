<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup lang="ts">
// reka-ui 依赖 VNode/Slot 机制，按规范 1.2 保持 VDOM 模式（不加 vapor）。
import { SwitchRoot, SwitchThumb } from 'reka-ui'
import { computed } from 'vue'
import { cn } from '@/lib/utils'

const props = withDefaults(defineProps<{ modelValue?: boolean; disabled?: boolean; class?: string; id?: string }>(), {
  modelValue: false,
  disabled: false,
  class: "",
})
const emit = defineEmits<{ (event: 'update:modelValue', value: boolean): void }>()

// 视觉轨道固定 36×20；触屏命中区由 before 伪元素扩到 44×44，
// 避免全局 44px 规则把 rounded-full 拉成竖直胶囊。
const classes = computed(() =>
  cn(
    'relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors',
    'before:absolute before:left-1/2 before:top-1/2 before:size-11 before:-translate-x-1/2 before:-translate-y-1/2 before:content-[""]',
    props.modelValue ? 'bg-primary' : 'bg-input',
    props.disabled && 'cursor-not-allowed opacity-50',
    props.class,
  ),
)
</script>

<template>
  <SwitchRoot
    :id="id"
    data-hit="compact"
    :model-value="modelValue"
    :disabled="disabled"
    :class="classes"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <SwitchThumb
      class="pointer-events-none block size-4 rounded-full bg-white shadow-sm transition-transform data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0.5"
    />
  </SwitchRoot>
</template>
