<script setup lang="ts">
// What sits under a line of a diff or a paragraph of a report: the open card, the explanations, the queued comments.
import type { ThreadItem } from '../../lib/review'
import AskCard from './AskCard.vue'
import ComposerCard from './ComposerCard.vue'
import NoteCard from './NoteCard.vue'

defineProps<{ items: ThreadItem[] }>()
</script>

<template>
  <div class="stack">
    <template v-for="(it, i) in items" :key="it.type === 'ask' ? it.ask.id : it.type === 'note' ? it.note.id : 'comp' + i">
      <ComposerCard v-if="it.type === 'comp'" />
      <AskCard v-else-if="it.type === 'ask'" :ask="it.ask" />
      <NoteCard v-else :note="it.note" />
    </template>
  </div>
</template>

<style scoped>
.stack {
  display: grid;
  gap: 6px;
  max-width: 720px;
  font-family: var(--ui-font);
  font-size: var(--fs-12-5);
  line-height: 1.55;
  white-space: normal;
  text-align: left;
}
</style>
