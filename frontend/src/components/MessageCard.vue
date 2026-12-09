<script setup lang="ts">
// A message an agent wrote for another task of the family (a file in its run
// folder's messages folder), as a card where the chat shows that write.
// Queuing it adds it to that task's Queue, like a comment; when the family has
// no task in that repository (at that step) yet, the same button creates that
// sister task first. Edit the text before, mark it urgent, or dismiss it.
import { computed, nextTick, ref, watch } from 'vue'
import { api, errorText } from '../lib/api'
import { jockey } from '../lib/state'
import type { Message } from '../lib/types'
import Icon from './ui/Icon.vue'

// written: the write finished (the file is there to read)
const props = defineProps<{ task: string; file: string; written: boolean }>()

const msg = ref<Message | null>(null)
const failed = ref('')
const text = ref('')
const editing = ref(false)
const urgent = ref(false)
const busy = ref(false)
const box = ref<HTMLTextAreaElement>()

async function load() {
  try {
    const m = await api.Message(props.task, props.file)
    if (!editing.value) text.value = m.text
    msg.value = m
    failed.value = ''
  } catch (e) {
    failed.value = errorText(e)
  }
}
watch(() => [props.task, props.file, props.written] as const, load, { immediate: true })

// the repository, and the step when the work has several: "2 · okai-tcp-server"
const toName = computed(() => {
  const m = msg.value
  if (!m) return ''
  return m.steps && m.step ? `${m.step} · ${m.toName}` : m.toName
})
const label = computed(() => (msg.value?.create ? `Create the ${toName.value} task and queue it` : `Queue in ${toName.value}`))
const hint = computed(() => {
  const m = msg.value
  if (!m?.create) return ''
  return `A sister task in ${m.toName} is created${m.steps ? `, step ${m.step} of the work,` : ''} with the message in its Queue. Nothing starts by itself.`
})

async function edit() {
  editing.value = true
  await nextTick()
  if (box.value) {
    grow(box.value)
    box.value.focus()
  }
}
function grow(el: HTMLTextAreaElement) {
  el.style.height = 'auto'
  el.style.height = el.scrollHeight + 'px'
}
async function send() {
  const m = msg.value
  if (!m || busy.value) return
  busy.value = true
  const to = await jockey.sendMessage(props.task, m, text.value.trim(), urgent.value)
  busy.value = false
  if (to) {
    editing.value = false
    await load()
  }
}
async function dismiss(on: boolean) {
  const m = msg.value
  if (!m) return
  await jockey.dismissMessage(props.task, m, on)
  await load()
}
function open() {
  const to = msg.value?.queuedTo
  if (!to) return
  jockey.pickTask(to)
  jockey.rightTab = 'queue'
}
</script>

<template>
  <div v-if="!msg" class="mcard quiet">
    <div class="head"><Icon name="message" :size="14" /><span class="who">A message</span><span class="new">{{ failed && written ? failed : 'being written…' }}</span></div>
  </div>
  <div v-else-if="msg.state === 'dismissed'" class="gone">
    <Icon name="message" :size="12" />Message to {{ toName }} dismissed
    <button @click="dismiss(false)">Undo</button>
  </div>
  <div v-else class="mcard" :class="{ sent: msg.state === 'queued' }">
    <div class="head">
      <Icon :name="msg.state === 'queued' ? 'check' : msg.create ? 'plus' : 'message'" :size="14" />
      <span v-if="msg.state === 'queued'" class="who">Queued in {{ toName }}</span>
      <span v-else class="who">To {{ toName }}</span>
      <span v-if="msg.state !== 'queued' && msg.create" class="new">no task yet</span>
      <span class="grow"></span>
      <button v-if="msg.state === 'queued'" class="link" @click="open">Open its Queue</button>
    </div>
    <div v-if="msg.state === 'queued'" class="sent-text">{{ text }}</div>
    <template v-else>
      <div class="field" :class="{ on: editing }">
        <textarea v-if="editing" ref="box" v-model="text" rows="1" data-own-escape @input="grow($event.target as HTMLTextAreaElement)" @keydown.esc.stop.prevent="editing = false" @keydown.meta.enter.prevent="send"></textarea>
        <span v-else class="text" title="Click to edit" @click="edit">{{ text }}</span>
      </div>
      <p v-if="msg.problem" class="hint bad">{{ msg.problem }}</p>
      <p v-else-if="hint" class="hint">{{ hint }}</p>
      <div class="acts">
        <button class="pri" :disabled="!!msg.problem || busy" @click="send"><Icon :name="msg.create ? 'plus' : 'inbox'" :size="13" />{{ label }}</button>
        <button class="urg" :class="{ on: urgent }" :aria-pressed="urgent" :title="urgent ? 'Queued as urgent: its Queue tab turns red until it is started' : 'Queue it as urgent'" @click="urgent = !urgent"><Icon name="warn" :size="13" />Urgent</button>
        <span class="grow"></span>
        <button class="ghost" @click="dismiss(true)">Dismiss</button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.mcard {
  margin: 8px 20px;
  padding: 10px 12px 12px;
  border-radius: 12px;
  background: var(--surface);
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: var(--fs-13);
}
.mcard.quiet {
  padding-bottom: 10px;
}
.head {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--accent);
}
.who {
  color: var(--text);
  font-weight: 600;
  font-size: var(--fs-12-5);
}
.new {
  color: var(--muted);
  font-size: var(--fs-12);
}
.grow {
  flex: 1;
}
.field {
  padding: 7px 10px;
  border-radius: 8px;
  background: var(--bg);
  box-shadow: inset 0 0 0 1px var(--border);
  line-height: 1.5;
}
.field.on {
  box-shadow:
    inset 0 0 0 1px var(--accent),
    0 0 0 3px color-mix(in srgb, var(--accent) 22%, transparent);
}
.text {
  display: block;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  cursor: text;
}
textarea {
  display: block;
  width: 100%;
  padding: 0;
  border: 0;
  outline: none;
  resize: none;
  overflow: hidden;
  background: transparent;
  color: var(--text);
  font: inherit;
  line-height: 1.5;
}
.hint {
  margin: 0;
  color: var(--muted);
  font-size: var(--fs-12);
  line-height: 1.45;
}
.hint.bad {
  color: var(--approval);
}
.acts {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.acts button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 11px;
  border: 0;
  border-radius: 7px;
  font-size: var(--fs-12-5);
  font-weight: 500;
}
.pri {
  background: var(--accent);
  color: #fff;
}
.pri:hover:not(:disabled) {
  filter: brightness(1.12);
}
.pri:disabled {
  opacity: 0.45;
}
.urg {
  background: transparent;
  color: var(--muted);
}
.urg:hover {
  background: var(--hover);
  color: var(--text);
}
.urg.on {
  color: var(--urgent);
  background: color-mix(in srgb, var(--urgent) 12%, transparent);
}
.ghost {
  background: transparent;
  color: var(--muted);
}
.ghost:hover {
  background: var(--hover);
  color: var(--text);
}
.sent .head {
  color: var(--done-dot);
}
.sent-text {
  color: var(--muted);
  line-height: 1.5;
  white-space: pre-wrap;
}
.link {
  border: 0;
  padding: 0;
  background: none;
  color: var(--accent);
  font-size: var(--fs-12-5);
}
.link:hover {
  text-decoration: underline;
}
.gone {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 4px 20px;
  color: var(--faint);
  font-size: var(--fs-12);
}
.gone button {
  border: 0;
  padding: 0;
  background: none;
  color: var(--muted);
  font-size: var(--fs-12);
}
.gone button:hover {
  color: var(--text);
}
</style>
