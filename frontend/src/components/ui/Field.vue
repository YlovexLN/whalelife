<script setup vapor lang="ts">
// 规范 4.3：统一「上标签 + 下控件」；说明文字固定 12px，不使用浮动标签。
const props = withDefaults(defineProps<{ label: string; hint?: string; for?: string; required?: boolean }>(), {
  hint: "",
  for: "",
  required: false,
})
</script>

<template>
  <div class="grid gap-1.5">
    <label :for="props.for || undefined" class="flex items-baseline gap-1 text-[13px] font-medium">
      <span class="min-w-0">{{ props.label }}</span>
      <span v-if="props.required" class="text-destructive" aria-hidden="true">*</span>
    </label>
    <slot />
    <p v-if="props.hint" class="text-[11px] leading-normal text-muted-foreground break-words">{{ props.hint }}</p>
  </div>
</template>
