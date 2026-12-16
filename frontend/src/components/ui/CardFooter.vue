<script setup vapor lang="ts">
import { computed } from 'vue'
import { cn } from '@/lib/utils'
const props = withDefaults(defineProps<{ class?: string }>(), { class: '' })
// 规范 4.3：mt-auto + 上边框，保证网格内多张卡片底部操作按钮水平对齐。
const classes = computed(() => cn('mt-auto flex items-center gap-2 border-t border-border px-5 py-3', props.class))
</script>

<template>
  <div :class="classes"><slot /></div>
</template>
