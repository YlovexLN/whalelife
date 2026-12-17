<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import Button from './Button.vue'
import Icon from './Icon.vue'

// 危险操作统一用页面内联确认条，不使用原生 confirm（规范 4.3 的破坏性动作约定）。
const props = withDefaults(
  defineProps<{
    message: string
    confirmLabel?: string
    cancelLabel?: string
    busy?: boolean
    tone?: "danger" | "warning"
  }>(),
  { confirmLabel: "确认", cancelLabel: "取消", busy: false, tone: "danger" },
)
const emit = defineEmits<{ (event: "confirm"): void; (event: "cancel"): void }>()
</script>

<template>
  <div
    class="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-xs leading-relaxed"
    :class="tone === 'danger' ? 'border-destructive/30 bg-destructive/10 text-destructive' : 'border-warning/30 bg-warning-soft text-warning'"
    role="alertdialog"
  >
    <Icon name="alert" class="size-4" />
    <span class="min-w-0 flex-1 break-words">{{ message }}</span>
    <Button size="sm" variant="ghost" :disabled="busy" @click="emit('cancel')">{{ cancelLabel }}</Button>
    <Button size="sm" :variant="tone === 'danger' ? 'destructive' : 'default'" :disabled="busy" @click="emit('confirm')">
      {{ busy ? "处理中…" : confirmLabel }}
    </Button>
  </div>
</template>
