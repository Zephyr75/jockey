<script setup lang="ts">
// The card under a selection once Explain or Comment was chosen in the toolbar.
// Explain: an optional question, Claude only reads. Comment: queued for the
// next step. Enter explains, ⌘⏎ adds a comment, Esc cancels.
import { nextTick, onMounted, ref } from 'vue'
import { jockey } from '../../lib/state'
import Icon from '../ui/Icon.vue'

const box = ref<HTMLTextAreaElement>()
onMounted(() => void nextTick(() => box.value?.focus()))

const c = () => jockey.composer!
// The text is read from the box itself when a button is pressed: a v-model skips what is still being composed (accents, dictation), and a button disabled for that reason ate the first click.
const read = () => {
  if (box.value) c().text = box.value.value
}
function submit() {
  read()
  if (c().mode === 'comment' && !c().text.trim()) return void box.value?.focus()
  void jockey.submitComposer()
}
function key(e: KeyboardEvent) {
  const explain = c().mode === 'explain'
  if (e.key === 'Escape') {
    e.preventDefault()
    jockey.cancelComposer()
  } else if (e.key === 'Enter' && (explain ? !e.shiftKey : e.metaKey || e.ctrlKey)) {
    e.preventDefault()
    submit()
  }
}
</script>

<template>
  <div v-if="jockey.composer" class="card" :class="c().mode">
    <div class="top">
      <Icon :name="c().mode" :size="14" />
      <span class="lbl">{{ c().mode === 'explain' ? 'Explain' : 'Comment' }}</span>
      <span class="hint">{{ c().mode === 'explain' ? 'Claude only reads' : 'sent with the next step' }}</span>
      <span class="grow"></span>
      <button class="x" aria-label="Cancel" title="Cancel (Esc)" @click="jockey.cancelComposer()"><Icon name="close" :size="14" /></button>
    </div>
    <div class="field">
      <textarea ref="box" :value="c().text" rows="2" data-own-escape :placeholder="c().mode === 'explain' ? 'Ask something specific (optional)' : 'Comment for Claude'" @input="read" @keydown="key"></textarea>
    </div>
    <div class="bar">
      <span class="grow"></span>
      <button class="cancel" @click="jockey.cancelComposer()">Cancel</button>
      <button v-if="c().mode === 'explain'" class="go" @click="submit">Explain</button>
      <button v-else class="go pri" :class="{ off: !c().text.trim() }" @click="submit">Add comment</button>
    </div>
  </div>
</template>

<style scoped>
.card {
  padding: 9px 10px 10px;
  border-radius: 10px;
  background: var(--surface);
}
.top {
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 24px;
  margin-bottom: 4px;
  color: var(--text);
}
.card.comment .top {
  color: var(--accent);
}
.lbl {
  font-size: var(--fs-12-5);
  font-weight: 600;
}
.hint {
  color: var(--muted);
  font-size: var(--fs-11-5);
  font-weight: 400;
}
.grow {
  flex: 1;
  min-width: 0;
}
.x {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
}
.x:hover {
  background: var(--hover);
  color: var(--text);
}
/* a darker field with a hairline, and the accent when it has the focus: easy to see on the card */
.field {
  border-radius: 8px;
  background: var(--bg);
  box-shadow: inset 0 0 0 1px var(--border);
}
.field:focus-within {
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
textarea::placeholder {
  color: var(--faint);
}
.bar {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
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
  background: var(--chip-hover);
  color: var(--text);
  font-size: var(--fs-12-5);
  font-weight: 500;
}
.go.pri {
  background: var(--accent);
  color: #fff;
}
.go:hover:not(:disabled) {
  filter: brightness(1.12);
}
.go.off {
  opacity: 0.45;
}
</style>
