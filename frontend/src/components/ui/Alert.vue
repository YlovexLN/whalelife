<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed } from 'vue'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

// 规范 2.3：状态色只取语义 token；文本一律允许换行，避免长错误信息撑破布局。
const alertVariants = cva(
  'rounded-lg border px-3 py-2 text-xs leading-relaxed break-words',
  {
    variants: {
      tone: {
        info: "border-primary/30 bg-primary-soft text-accent-foreground",
        success: "border-success/30 bg-success-soft text-success",
        warning: "border-warning/30 bg-warning-soft text-warning",
        danger: "border-destructive/30 bg-destructive/10 text-destructive",
        muted: "border-border bg-muted text-muted-foreground",
      },
    },
    defaultVariants: { tone: "muted" },
  },
)

type AlertVariants = VariantProps<typeof alertVariants>
const props = withDefaults(defineProps<{ tone?: AlertVariants["tone"]; class?: string; role?: string }>(), {
  class: "",
  role: "status",
})

const classes = computed(() => cn(alertVariants({ tone: props.tone }), props.class))
</script>

<template>
  <p :class="classes" :role="props.role"><slot /></p>
</template>
