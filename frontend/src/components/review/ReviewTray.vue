<script setup lang="ts">
// The comments written in the popups, in a small chip under them. It blocks
// nothing: the comments are already in the task's Queue. A click lists them
// with the Queue's buttons (start a step on one, mark it urgent, delete it).
import { computed } from 'vue'
import { jockey } from '../../lib/state'
import Icon from '../ui/Icon.vue'
import QueueList from '../QueueList.vue'

const notes = computed(() => jockey.queued.filter((n) => n.kind !== 'message'))
</script>

<template>
  <div v-if="notes.length" class="tray">
    <div v-if="jockey.trayOpen" class="panel popup" role="dialog" aria-label="Your comments">
      <div class="head"><b>{{ notes.length }} comment{{ notes.length > 1 ? 's' : '' }}</b><span>in the Queue</span></div>
      <QueueList :notes="notes" />
    </div>
    <button class="count popup" :class="{ on: jockey.trayOpen }" title="Your comments: they wait in the Queue" @click="jockey.trayOpen = !jockey.trayOpen"><Icon name="comment" :size="13" />{{ notes.length }} comment{{ notes.length > 1 ? 's' : '' }}<Icon :name="jockey.trayOpen ? 'close' : 'chevron-up'" :size="12" class="tg" /></button>
  </div>
</template>

<style scoped>
.tray {
  position: fixed;
  z-index: 22;
  left: 50%;
  bottom: 52px;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  pointer-events: none;
}
.tray > * {
  pointer-events: auto;
}
.panel {
  width: 420px;
  max-height: min(60vh, 440px);
  overflow: auto;
  padding: 8px;
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: var(--fs-12-5);
}
.head {
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding: 4px 6px 6px;
}
.head span {
  color: var(--muted);
}
.count {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 30px;
  padding: 0 10px 0 12px;
  border: 0;
  border-radius: 15px;
  background: color-mix(in srgb, var(--elev) 100%, var(--text) 11%);
  color: var(--text);
  font-size: var(--fs-12-5);
}
.count > svg:first-child {
  color: var(--accent);
}
.count .tg {
  color: var(--muted);
}
.count:hover,
.count.on {
  background: color-mix(in srgb, var(--elev) 100%, var(--text) 18%);
}
</style>
