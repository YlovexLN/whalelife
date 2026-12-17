<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { ref } from 'vue'
import Button from '@/components/ui/Button.vue'
import Input from '@/components/ui/Input.vue'
import { post } from '@/lib/api'

const emit = defineEmits<{ (event: "done"): void }>()

const password = ref("")
const error = ref("")
const saving = ref(false)

async function submit() {
  if (saving.value) return
  saving.value = true
  error.value = ""
  try {
    await post("/api/login", { password: password.value })
    emit("done")
  } catch (caught: any) {
    error.value = String(caught?.message ?? "登录失败")
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="grid min-h-dvh place-items-center px-4 py-10">
    <form
      class="w-full max-w-[380px] rounded-xl border border-border bg-card p-7 shadow-sm"
      @submit.prevent="submit"
    >
      <div class="mb-6 flex flex-col gap-2">
        <span
          class="inline-grid size-10 place-items-center rounded-lg bg-primary-soft text-accent-foreground"
        >
          <svg viewBox="0 0 24 24" class="size-6" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
            <path d="M3 13c2.5 0 3.5-2 6-2s3.5 2 6 2 3.5-2 6-2v5c0 2-2.5 3.5-6 3.5h-6C5.5 19.5 3 18 3 16z" stroke-linejoin="round" />
            <path d="M8 11V8M12 11V7M16 11V8" stroke-linecap="round" />
          </svg>
        </span>
        <h1 class="text-2xl font-semibold leading-tight tracking-tight">欢迎回到 WhaleLife</h1>
        <p class="text-xs leading-normal text-muted-foreground">连接鲸鲸，管理你的模型与能力。</p>
      </div>

      <div class="grid gap-1.5">
        <label for="password" class="text-[13px] font-medium">控制台访问密码</label>
        <Input
          id="password"
          v-model="password"
          type="password"
          autocomplete="current-password"
          placeholder="未设置密码时可直接进入"
        />
        <p class="min-h-4 text-xs leading-normal text-destructive">{{ error }}</p>
      </div>

      <Button type="submit" class="mt-4 w-full" :disabled="saving">
        {{ saving ? "正在进入…" : "进入控制台" }}
      </Button>
      <p class="mt-5 text-center text-[11px] leading-none text-muted-foreground">
        你的模型，你的记忆，你的鲸鲸。
      </p>
    </form>
  </div>
</template>
