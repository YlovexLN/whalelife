<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed } from 'vue'
import { cn } from '@/lib/utils'
const props = withDefaults(defineProps<{ class?: string }>(), { class: '' })
// 规范 4.2：大容器 rounded-xl、描边用 var(--border)；深色下靠描边而非投影区分层次。
const classes = computed(() => cn('flex flex-col rounded-xl border border-border bg-card text-card-foreground', props.class))
</script>

<template>
  <div :class="classes">
    <slot />
  </div>
</template>
