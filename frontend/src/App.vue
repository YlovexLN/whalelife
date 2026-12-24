<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import LoginScreen from './components/layout/LoginScreen.vue'
import AppShell from './components/layout/AppShell.vue'
import ConsoleSwitchConfirm from './components/layout/ConsoleSwitchConfirm.vue'
import { api, onUnauthorized } from './lib/api'
import { ensureSessionInitialized } from './lib/session-init'
import { applyTheme, watchSystemTheme } from './lib/theme'

const gate = ref<"checking" | "login" | "ready">("checking")
const status = ref<any>(null)
const degraded = ref("")
let stopTheme = () => {}
let stopUnauthorized = () => {}

async function loadStatus() {
  try {
    status.value = await api("/api/status")
    // 首次初始化统一处理旧版 whaleSession 的 legacyId，先于各视图读取 /api/session/current。
    try {
      await ensureSessionInitialized()
    } catch {
      // 读取会话失败不阻塞控制台渲染；各视图仍可重试读取当前会话。
    }
    gate.value = "ready"
    degraded.value = ""
  } catch (error: any) {
    // 401 交给登录页；其它失败（宿主未就绪 / 独立预览）仍渲染界面并标注离线。
    if (error?.status === 401) {
      gate.value = "login"
      return
    }
    gate.value = "ready"
    degraded.value = String(error?.message ?? error ?? "无法连接本机核心")
  }
}

onMounted(() => {
  applyTheme()
  stopTheme = watchSystemTheme()
  stopUnauthorized = onUnauthorized(() => {
    gate.value = "login"
  })
  loadStatus()
})

onUnmounted(() => {
  stopTheme()
  stopUnauthorized()
})
</script>

<template>
  <div class="min-h-dvh bg-background text-foreground">
    <LoginScreen v-if="gate === 'login'" @done="loadStatus" />
    <div
      v-else-if="gate === 'checking'"
      class="grid min-h-dvh place-items-center text-sm text-muted-foreground"
    >
      正在连接本机核心…
    </div>
    <AppShell v-else :status="status" :degraded="degraded" @refresh="loadStatus" />
    <ConsoleSwitchConfirm />
  </div>
</template>
