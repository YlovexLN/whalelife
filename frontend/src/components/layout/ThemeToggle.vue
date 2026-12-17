<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed } from 'vue'
import Icon from '@/components/ui/Icon.vue'
import { themeMode, setThemeMode, themeLabel, isDark, type ThemeMode } from '@/lib/theme'
import { cn } from '@/lib/utils'

// 规范 2.1：System / Light / Dark 三态循环切换，状态写入 localStorage。
const order: ThemeMode[] = ["system", "light", "dark"]

const icon = computed(() =>
  themeMode.value === "system" ? "monitor" : isDark.value ? "moon" : "sun",
)

const label = computed(() => themeLabel[themeMode.value])

function cycle() {
  const index = order.indexOf(themeMode.value)
  setThemeMode(order[(index + 1) % order.length])
}
</script>

<template>
  <button
    type="button"
    :class="cn('flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-[12px] text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground')"
    :aria-label="'切换主题，当前' + label"
    :title="'当前主题：' + label + '（点击切换）'"
    data-testid="theme-toggle"
    @click="cycle"
  >
    <Icon :name="icon" class="size-4" />
    <span class="truncate">{{ label }}</span>
  </button>
</template>
