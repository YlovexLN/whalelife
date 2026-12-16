<script setup vapor lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import AppSidebar from './AppSidebar.vue'
import AppTopbar from './AppTopbar.vue'
import OverviewView from '@/views/OverviewView.vue'
import ModelsView from '@/views/ModelsView.vue'
import BindingsView from '@/views/BindingsView.vue'
import PersonasView from '@/views/PersonasView.vue'
import MemoryView from '@/views/MemoryView.vue'
import ChatView from '@/views/ChatView.vue'
import PluginsView from '@/views/PluginsView.vue'
import LogsView from '@/views/LogsView.vue'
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
        <ModelsView v-else-if="route.id === 'models'" :status="status" />
        <BindingsView v-else-if="route.id === 'bindings'" />
        <PersonasView v-else-if="route.id === 'personas'" />
        <MemoryView v-else-if="route.id === 'memory'" />
        <ChatView v-else-if="route.id === 'chat'" />
        <PluginsView v-else-if="route.id === 'plugins'" :status="status" @refresh="emit('refresh')" />
        <LogsView v-else-if="route.id === 'logs'" />
        <PlaceholderView v-else :title="route.label" :description="route.description" />
      </main>
    </div>
  </div>
</template>