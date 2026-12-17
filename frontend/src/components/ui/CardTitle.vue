<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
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
