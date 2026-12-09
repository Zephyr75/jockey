<script setup lang="ts">
// Editing a queued comment, in place: ⌘⏎ saves, Esc cancels.
import { nextTick, onMounted, ref } from 'vue'
import { jockey } from '../../lib/state'
import type { Note } from '../../lib/types'

const props = defineProps<{ note: Note }>()
const emit = defineEmits<{ done: [] }>()

const box = ref<HTMLTextAreaElement>()
onMounted(() =>
  void nextTick(() => {
    box.value?.focus()
    box.value?.setSelectionRange(box.value.value.length, box.value.value.length)
  }),
)
function save() {
  const text = box.value?.value.trim() ?? ''
  if (!text) return void box.value?.focus()
  if (text !== props.note.text) void jockey.updateNote(props.note.id, text)
  emit('done')
}
function key(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault()
    emit('done')
  } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault()
    save()
  }
}
</script>

<template>
  <div class="edit">
    <div class="field">
      <textarea ref="box" :value="note.text" rows="2" data-own-escape aria-label="Edit the comment" @keydown="key"></textarea>
    </div>
    <div class="bar">
      <span class="grow"></span>
      <button class="cancel" @click="emit('done')">Cancel</button>
      <button class="go" @click="save">Save</button>
    </div>
  </div>
</template>

<style scoped>
.edit {
  flex: 1;
  min-width: 0;
}
.field {
  border-radius: 8px;
  background: var(--bg);
  box-shadow: inset 0 0 0 1.5px var(--accent);
}
textarea {
  display: block;
  width: 100%;
  min-height: 46px;
  padding: 8px 10px;
  border: 0;
  outline: none;
  resize: none;
  background: transparent;
  color: var(--text);
  font-family: var(--ui-font);
  font-size: var(--fs-12-5);
  line-height: 1.5;
  text-align: left;
}
.bar {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
}
.grow {
  flex: 1;
}
.cancel {
  height: 26px;
  padding: 0 10px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--muted);
  font-size: var(--fs-12-5);
}
.cancel:hover {
  background: var(--hover);
  color: var(--text);
}
.go {
  height: 26px;
  padding: 0 12px;
  border: 0;
  border-radius: 7px;
  background: var(--accent);
  color: #fff;
  font-size: var(--fs-12-5);
  font-weight: 500;
}
.go:hover {
  filter: brightness(1.12);
}
</style>
