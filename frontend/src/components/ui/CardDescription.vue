<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed } from 'vue'
import { cn } from '@/lib/utils'
const props = withDefaults(defineProps<{ class?: string }>(), { class: '' })
// 规范 3.2：Caption = 12px，辅助文本统一 muted-foreground。
const classes = computed(() => cn('text-xs leading-normal text-muted-foreground', props.class))
</script>

<template>
  <p :class="classes"><slot /></p>
</template>
