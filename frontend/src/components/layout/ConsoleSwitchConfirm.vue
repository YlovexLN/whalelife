<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { onMounted, onUnmounted } from 'vue'
import Button from '@/components/ui/Button.vue'
import { cancelConsoleSwitch, confirmConsoleSwitch } from '@/lib/console-switch'
import { sharedConsoleSwitch } from '@/lib/console-switch-state'

const state = sharedConsoleSwitch

function proceed() {
  const href = confirmConsoleSwitch(state)
  window.location.assign(href)
}

function cancel() {
  cancelConsoleSwitch(state)
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && state.open) cancel()
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <Teleport to="body">
    <div
      v-if="state.open"
      id="console-switch-confirm"
      class="fixed inset-0 z-[110] flex items-center justify-center bg-black/60 p-3"
      role="dialog"
      aria-modal="true"
      aria-label="切换控制台确认"
      @click.self="cancel"
    >
      <div class="w-[min(420px,94vw)] rounded-xl border border-border bg-card p-4 text-sm shadow-2xl">
        <h2 class="text-base font-semibold">切换控制台</h2>
        <p class="mt-2 text-xs leading-relaxed text-muted-foreground">{{ state.text }}确定要继续切换吗？</p>
        <div class="mt-4 flex justify-end gap-2">
          <Button id="console-switch-cancel" variant="ghost" size="sm" @click="cancel">取消</Button>
          <Button id="console-switch-continue" size="sm" @click="proceed">继续切换</Button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
