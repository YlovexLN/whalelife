<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed } from 'vue'
import { cn } from '@/lib/utils'
const props = withDefaults(defineProps<{ class?: string }>(), { class: '' })
const classes = computed(() => cn('flex flex-col gap-1 px-5 pt-5 pb-3', props.class))
</script>

<template>
  <div :class="classes"><slot /></div>
</template>
