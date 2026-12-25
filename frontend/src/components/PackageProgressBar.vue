<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed, onMounted, onUnmounted } from 'vue'
import Icon from '@/components/ui/Icon.vue'
import { packageProgressView } from '@/lib/package-progress'
import { sharedPackageProgress, startPackageProgressWatch, stopPackageProgressWatch } from '@/lib/package-progress-state'

const view = computed(() => packageProgressView(sharedPackageProgress.active))

onMounted(() => startPackageProgressWatch())
onUnmounted(() => stopPackageProgressWatch())
</script>

<template>
  <div v-if="view" data-package-progress class="mb-4 flex flex-col gap-2 rounded-xl border border-border bg-card px-4 py-3 text-xs shadow-sm" role="status">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex min-w-0 items-center gap-2">
        <Icon name="refresh" class="size-3.5 shrink-0 animate-spin text-accent-foreground" />
        <strong class="truncate font-medium text-foreground">{{ view.label }}</strong>
      </div>
      <div class="flex shrink-0 items-center gap-3 text-[11px] text-muted-foreground">
        <span v-if="view.sizeText" class="tabular-nums">{{ view.sizeText }}</span>
        <b v-if="view.speedText" class="font-semibold text-accent-foreground tabular-nums">{{ view.speedText }}</b>
        <span v-if="view.percent !== null" class="tabular-nums">{{ view.percent }}%</span>
      </div>
    </div>
    <progress aria-label="插件包下载与安装进度" max="100" :value="view.percent ?? undefined" class="h-1.5 w-full accent-primary"></progress>
  </div>
</template>