<script setup lang="ts">
// A comment queued for the next step, under the lines or the passage it is about.
import { ref } from 'vue'
import { jockey } from '../../lib/state'
import type { Note } from '../../lib/types'
import Icon from '../ui/Icon.vue'
import NoteEditor from './NoteEditor.vue'

defineProps<{ note: Note }>()
const editing = ref(false)
</script>

<template>
  <div class="card">
    <Icon name="comment" :size="14" />
    <NoteEditor v-if="editing" :note="note" @done="editing = false" />
    <template v-else>
      <span class="text" title="Click to edit" @click="editing = true">{{ note.text }}</span>
      <button class="x" aria-label="Remove the comment" title="Remove the comment" @click="jockey.removeNote(note.id)"><Icon name="close" :size="14" /></button>
    </template>
  </div>
</template>

<style scoped>
.card {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 7px 6px 7px 11px;
  border-radius: 10px;
  background: var(--surface);
  color: var(--accent);
}
.card > svg {
  flex: none;
  margin-top: 3px;
}
.text {
  flex: 1;
  min-width: 0;
  padding-top: 1px;
  color: var(--text);
  font-size: var(--fs-12-5);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  cursor: text;
}
.x {
  flex: none;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
  opacity: 0;
}
.card:hover .x,
.x:focus-visible {
  opacity: 1;
}
.x:hover {
  background: var(--hover);
  color: var(--text);
}
</style>
