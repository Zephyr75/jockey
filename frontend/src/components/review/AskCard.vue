<script setup lang="ts">
// An explanation under the lines or the passage it is about. Claude only
// reads: it is a side question, nothing is saved in the step's session and
// nothing changes. It goes when the popups close.
import { computed } from 'vue'
import { render } from '../../lib/markdown'
import { jockey } from '../../lib/state'
import type { Ask } from '../../lib/review'
import Icon from '../ui/Icon.vue'

const props = defineProps<{ ask: Ask }>()
const open = computed(() => props.ask.open ?? true)
const busy = computed(() => props.ask.thread[props.ask.thread.length - 1]?.state === 'busy')
const summary = computed(() => {
  const m = [...props.ask.thread].reverse().find((x) => x.role === 'ai' && x.state !== 'busy')
  return (m?.text ?? '').split('\n\n')[0].replace(/[*`]/g, '')
})
function follow(e: Event) {
  const input = e.target as HTMLInputElement
  const q = input.value.trim()
  if (!q || busy.value) return
  input.value = ''
  void jockey.follow(props.ask, q)
}
// Turns the explanation into a comment on the same text.
const comment = () => (jockey.composer = { sel: { kind: props.ask.kind, path: props.ask.path, side: props.ask.side, from: props.ask.from, to: props.ask.to, code: props.ask.code, quote: props.ask.quote }, mode: 'comment', text: '' })
</script>

<template>
  <div v-if="!open" class="card min" @click="ask.open = true">
    <Icon name="explain" :size="14" />
    <span class="sum">{{ summary || 'Reading…' }}</span>
    <Icon name="chevron" :size="12" />
  </div>
  <div v-else class="card">
    <div class="head">
      <Icon name="explain" :size="14" />
      <span class="lbl" title="Claude only reads. It cannot change anything.">Explain</span>
      <span class="grow"></span>
      <button v-if="!busy" class="x" aria-label="Collapse" title="Collapse" @click="ask.open = false"><Icon name="chevron" :size="14" /></button>
      <button class="x" aria-label="Dismiss" title="Dismiss" @click="jockey.dismissAsk(ask.id)"><Icon name="close" :size="14" /></button>
    </div>
    <template v-for="(m, i) in ask.thread" :key="i">
      <p v-if="m.role === 'user'" class="um">{{ m.text }}</p>
      <p v-else-if="m.state === 'busy'" class="think"><i></i><i></i><i></i>Thinking…</p>
      <p v-else-if="m.state === 'error'" class="err">{{ m.text }}</p>
      <div v-else class="am md" v-html="render(m.text)"></div>
    </template>
    <div v-if="!busy" class="fu">
      <input data-own-escape placeholder="Ask a follow-up" @keydown.enter="follow" @keydown.esc="($event.target as HTMLInputElement).blur()" />
      <button class="ghost" title="Turn this into a comment for Claude" @click="comment"><Icon name="comment" :size="13" />Comment</button>
    </div>
  </div>
</template>

<style scoped>
.card {
  padding: 8px 12px 10px;
  border-radius: 10px;
  background: var(--surface);
}
.head {
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 24px;
  margin-bottom: 2px;
  color: var(--text);
}
.lbl {
  font-size: var(--fs-12-5);
  font-weight: 600;
  cursor: default;
}
.grow {
  flex: 1;
  min-width: 0;
}
.x {
  display: inline-grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
  opacity: 0;
  transition: opacity 0.12s;
}
.card:hover .x,
.x:focus-visible {
  opacity: 1;
}
.x:hover {
  background: var(--hover);
  color: var(--text);
}
.um {
  margin: 6px 0 0;
  color: var(--muted);
  font-size: var(--fs-12-5);
}
.am {
  margin-top: 6px;
  font-size: var(--fs-12-5);
  line-height: 1.55;
}
.am :deep(p) {
  margin: 0 0 7px;
}
.am :deep(p:last-child) {
  margin-bottom: 0;
}
.err {
  margin: 6px 0 0;
  color: var(--approval);
  font-size: var(--fs-12);
}
.think {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 6px 0 0;
  color: var(--muted);
  font-size: var(--fs-12);
}
.think i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--muted);
  animation: blink 1s infinite;
}
.think i:nth-child(2) {
  animation-delay: 0.15s;
}
.think i:nth-child(3) {
  animation-delay: 0.3s;
}
@keyframes blink {
  0%,
  100% {
    opacity: 0.25;
  }
  50% {
    opacity: 1;
  }
}
.fu {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
}
.fu input {
  flex: 1;
  min-width: 0;
  height: 30px;
  padding: 0 10px;
  border: 0;
  border-radius: 8px;
  outline: none;
  background: var(--bg);
  box-shadow: inset 0 0 0 1px var(--border);
  color: var(--text);
  font: inherit;
  font-size: var(--fs-12-5);
}
.fu input:focus {
  box-shadow: inset 0 0 0 1.5px var(--accent);
}
.fu input::placeholder {
  color: var(--faint);
}
.ghost {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
  font-size: var(--fs-12);
}
.ghost:hover {
  background: var(--hover);
  color: var(--accent);
}
.min {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  color: var(--text);
  font-size: var(--fs-12-5);
  cursor: pointer;
}
.min .sum {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: var(--muted);
}
</style>
