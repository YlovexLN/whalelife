<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed } from 'vue'
import { cn } from '@/lib/utils'

// 自绘 24x24 线性图标：单 path 多子路径，避免运行时图标库与 Vapor 的互操作开销。
const paths: Record<string, string> = {
  menu: "M4 6h16M4 12h16M4 18h16",
  sun: "M12 3v2M12 19v2M5.6 5.6L7 7M17 17l1.4 1.4M3 12h2M19 12h2M5.6 18.4L7 17M17 7l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 1 0 0-8",
  moon: "M20 14.2A8.4 8.4 0 1 1 9.8 4a6.9 6.9 0 0 0 10.2 10.2z",
  monitor: "M3 5h18v11H3zM9 20h6M12 16v4",
  "chevron-down": "M6 9l6 6 6-6",
  check: "M4 12.5l5 5L20 6.5",
  refresh: "M20.5 12a8.5 8.5 0 1 1-2.5-6M20.5 3.5v4h-4",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  cube: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5",
  sliders: "M4 7h9M17 7h3M4 17h3M11 17h9M15 4v6M9 14v6",
  persona: "M12 5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 1 0 0-7M5 20a7 7 0 0 1 14 0",
  chat: "M4 5h16v11H9l-5 4z",
  database: "M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6",
  puzzle: "M9 4h2a2 2 0 1 1 4 0h3v5h-2a2 2 0 1 0 0 4h2v5h-5v-2a2 2 0 1 0-4 0v2H4v-5h2a2 2 0 1 0 0-4H4V4z",
  terminal: "M4 6l5 6-5 6M12 18h8",
  lock: "M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 1 0 0-14M16.5 16.5L21 21",
  plus: "M12 5v14M5 12h14",
  alert: "M12 4l9 16H3zM12 10v4M12 17v.5",
  spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z",
  bolt: "M13 2L5 14h6l-1 8 8-12h-6z",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6",
}

const props = withDefaults(defineProps<{ name: string; class?: string }>(), { class: "" })

const classes = computed(() => cn("size-4 shrink-0", props.class))
const d = computed(() => paths[props.name] ?? '')
</script>

<template>
  <svg
    :class="classes"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path :d="d" />
  </svg>
</template>
