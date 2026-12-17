<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed } from 'vue'
import { cn } from '@/lib/utils'

const props = withDefaults(
  defineProps<{ modelValue?: string; placeholder?: string; rows?: number; disabled?: boolean; class?: string }>(),
  { modelValue: "", placeholder: "", rows: 6, disabled: false, class: "" },
)
const emit = defineEmits<{ (event: 'update:modelValue', value: string): void }>()

const classes = computed(() => cn('w-full min-w-0 resize-y rounded-lg border border-input bg-card px-3 py-2 text-[13px] leading-relaxed text-foreground transition-colors placeholder:text-muted-foreground hover:border-primary/50 focus-visible:border-primary disabled:cursor-not-allowed disabled:opacity-50', props.class))
</script>

<template>
  <textarea
    :value="modelValue"
    :rows="rows"
    :placeholder="placeholder"
    :disabled="disabled"
    :class="classes"
    @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
  />
</template>
