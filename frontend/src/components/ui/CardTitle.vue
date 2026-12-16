<script setup vapor lang="ts">
import { computed } from 'vue'
import { cn } from '@/lib/utils'
const props = withDefaults(defineProps<{ class?: string }>(), { class: '' })
// 规范 3.2：Card H3 = 14px / 1.4 / font-semibold。
const classes = computed(() => cn('text-sm leading-snug font-semibold text-card-foreground', props.class))
</script>

<template>
  <h3 :class="classes"><slot /></h3>
</template>
