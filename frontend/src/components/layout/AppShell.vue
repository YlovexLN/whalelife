<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import AppSidebar from './AppSidebar.vue'
import AppTopbar from './AppTopbar.vue'
import OverviewView from '@/views/OverviewView.vue'
import ModelServicesView from '@/views/ModelServicesView.vue'
import BindingsView from '@/views/BindingsView.vue'
import PersonasView from '@/views/PersonasView.vue'
import MemoryView from '@/views/MemoryView.vue'
import ChatView from '@/views/ChatView.vue'
import PluginsView from '@/views/PluginsView.vue'
import LogsView from '@/views/LogsView.vue'
import PluginStoreView from '@/views/PluginStoreView.vue'
import PluginPageView from '@/views/PluginPageView.vue'
import SystemSettingsView from '@/views/SystemSettingsView.vue'
import PlaceholderView from '@/views/PlaceholderView.vue'
import { route, startRouter } from '@/lib/router'

const props = withDefaults(defineProps<{ status?: any; degraded?: string }>(), {
  status: null,
  degraded: "",
})
const emit = defineEmits<{ (event: "refresh"): void }>()

// 规范 5.1：移动端侧边栏转为抽屉，由 topbar 的汉堡按钮控制。
const sidebarOpen = ref(false)
let stopRouter = () => {}

onMounted(() => {
  stopRouter = startRouter()
})
onUnmounted(() => stopRouter())
</script>

<template>
  <div class="min-h-dvh lg:pl-[232px]">
    <AppSidebar :open="sidebarOpen" :status="status" @close="sidebarOpen = false" />
    <div class="flex min-h-dvh flex-col">
      <AppTopbar
        :status="status"
        :degraded="degraded"
        @toggle-sidebar="sidebarOpen = !sidebarOpen"
        @refresh="emit('refresh')"
      />
      <main id="content" tabindex="-1" class="mx-auto w-full max-w-[1440px] flex-1 p-4 lg:p-6 xl:p-8">
        <OverviewView v-if="route.id === 'overview'" :status="status" @refresh="emit('refresh')" />
        <ModelServicesView v-else-if="route.id === 'models'" @refresh="emit('refresh')" />
        <BindingsView v-else-if="route.id === 'bindings'" :status="status" @refresh="emit('refresh')" />
        <PersonasView v-else-if="route.id === 'personas'" @refresh="emit('refresh')" />
        <MemoryView v-else-if="route.id === 'memory'" />
        <ChatView v-else-if="route.id === 'chat'" :status="status" />
        <PluginsView v-else-if="route.id === 'plugins'" :status="status" @refresh="emit('refresh')" />
        <LogsView v-else-if="route.id === 'logs'" />
        <PluginStoreView v-else-if="route.id === 'store'" @refresh="emit('refresh')" />
        <SystemSettingsView v-else-if="route.id === 'system'" @refresh="emit('refresh')" />
        <PluginPageView v-else-if="route.id === 'plugin-page'" />
        <PlaceholderView v-else :title="route.label" :description="route.description" />
      </main>
    </div>
  </div>
</template>
