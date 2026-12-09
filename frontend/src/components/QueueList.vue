<script setup lang="ts">
// A task's Queue: your comments on its diffs and reports, and the messages
// other tasks of the family sent it. Each waits for a step, like a todo: start
// the step on it with the play button (it then leaves the queue), mark it
// urgent (its text, and the Queue tab, turn red until it is started), delete
// it. Click its text to edit it.
import { nextTick, ref } from 'vue'
import { jockey } from '../lib/state'
import { whereShort } from '../lib/review'
import type { Note } from '../lib/types'
import Icon from './ui/Icon.vue'

defineProps<{ notes: Note[] }>()

// a message names the task that sent it: its repository, and its step when the work has several
const sender = (n: Note) => {
  const t = n.sender ? jockey.task(n.sender) : undefined
  return t ? jockey.shortName(t) : n.senderName
}
const source = (n: Note) =>
  n.kind === 'message' ? `From ${sender(n)}` : whereShort({ kind: n.kind ?? 'diff', path: n.path, side: n.side, from: n.from, to: n.to, quote: n.quote ?? '' })
const runName = (n: Note) => {
  const t = jockey.taskOfNote(n.id)
  return (t && jockey.todoAgent(t)?.name) || 'Implement'
}
const blocked = (n: Note) => {
  const t = jockey.taskOfNote(n.id)
  return t ? jockey.todoBlocked(t) : ''
}

const editing = ref('')
const draft = ref('')
const editor = ref<HTMLTextAreaElement[]>([])
async function edit(n: Note) {
  editing.value = n.id
  draft.value = n.text
  await nextTick()
  const el = editor.value[0]
  if (el) {
    grow(el)
    el.focus()
  }
}
function commit() {
  const id = editing.value
  if (!id) return
  editing.value = ''
  const text = draft.value.trim()
  if (text) void jockey.patchNote(id, { text })
  else void jockey.removeNote(id)
}
function editKey(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    commit()
  } else if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    editing.value = ''
  }
}
function grow(el: HTMLTextAreaElement) {
  el.style.height = 'auto'
  el.style.height = el.scrollHeight + 'px'
}
</script>

<template>
  <ul class="queue">
    <li v-for="n in notes" :key="n.id" class="item" :class="{ urgent: n.urgent }">
      <Icon class="kind" :name="n.kind === 'message' ? 'mail' : 'comment'" :size="13" />
      <span class="body">
        <span class="src">{{ source(n) }}</span>
        <textarea v-if="editing === n.id" ref="editor" v-model="draft" class="edit" rows="1" data-own-escape @input="grow($event.target as HTMLTextAreaElement)" @keydown="editKey" @blur="commit"></textarea>
        <span v-else class="text" title="Click to edit" @click="edit(n)">{{ n.text }}</span>
      </span>
      <button class="go" :disabled="!!blocked(n)" :aria-label="`Start ${runName(n)} on it`" :title="blocked(n) || `Start ${runName(n)} on it`" @click="jockey.startNote(n)"><Icon name="play-outline" :size="13" /></button>
      <button class="urg" :aria-pressed="!!n.urgent" :aria-label="n.urgent ? 'Urgent: unmark it' : 'Mark as urgent'" :title="n.urgent ? 'Unmark urgent' : 'Mark urgent'" @click="jockey.patchNote(n.id, { urgent: !n.urgent })"><Icon name="warn" :size="13" /></button>
      <button class="x" aria-label="Delete" title="Delete" @click="jockey.removeNote(n.id)"><Icon name="close" :size="12" /></button>
    </li>
  </ul>
</template>

<style scoped>
.queue {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
}
.item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 5px 6px;
  border-radius: 5px;
  font-size: var(--fs-13);
  line-height: 1.45;
}
.item:hover {
  background: var(--hover);
}
.kind {
  flex: none;
  margin-top: 3px;
  color: var(--accent);
}
.body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.src {
  color: var(--muted);
  font-family: var(--mono);
  font-size: var(--fs-11-5);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  cursor: text;
}
.urgent .text,
.urgent .urg {
  color: var(--urgent);
}
.edit {
  margin: -1px 0;
  padding: 1px 4px;
  border: 1px solid var(--accent);
  border-radius: 4px;
  background: var(--surface);
  color: var(--text);
  font: inherit;
  resize: none;
  outline: none;
  overflow: hidden;
}
.go,
.urg,
.x {
  flex: none;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  margin-top: 8px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--muted);
  visibility: hidden;
}
.item:hover :is(.go, .urg, .x),
.urgent .urg {
  visibility: visible;
}
.go:not(:disabled):hover {
  color: var(--accent);
}
.urg:hover {
  color: var(--urgent);
}
.x:hover {
  color: var(--text);
}
</style>
