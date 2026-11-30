<script setup lang="ts">
import { jockey } from '../lib/state'
</script>

<template>
  <div v-if="jockey.toasts.length" class="stack" aria-live="polite">
    <div v-for="t in jockey.toasts" :key="t.id" class="toast popup">
      <span class="title">{{ t.title }}</span>
      <span v-if="t.body" class="body">{{ t.body }}</span>
    </div>
  </div>
</template>

<style scoped>
.stack {
  position: absolute;
  right: 16px;
  bottom: 16px;
  z-index: 10;
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-width: 470px;
}
.toast {
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.title {
  font-size: var(--fs-12);
  color: var(--approval);
}
.body {
  font-family: var(--mono);
  font-size: var(--fs-11-5);
  color: var(--text);
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
