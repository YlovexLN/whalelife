<script setup vapor lang="ts">
import { computed } from 'vue'
import { cn } from '@/lib/utils'
const props = withDefaults(defineProps<{ class?: string }>(), { class: '' })
// 规范 4.3：flex-1 让同排卡片内容高度一致，footer 才能对齐到同一水平线。
const classes = computed(() => cn('flex-1 px-5 pb-5', props.class))
</script>

<template>
  <div :class="classes"><slot /></div>
</template>
