<script setup lang="ts">
// Go to task (⌘P): every word must match the title, issue or PR number (with
// or without its #), project, description or LOCAL. Open tasks first, archived last.
import { computed, onMounted, ref, watch } from 'vue'
import { jockey, taskName } from '../../lib/state'
import { isMac } from '../../lib/keymap'
import Icon from '../ui/Icon.vue'
import TaskRef from '../ui/TaskRef.vue'
import type { Task } from '../../lib/types'

const query = ref(jockey.previewQuery)
const hi = ref(0)
const list = ref<HTMLDivElement>()
const input = ref<HTMLInputElement>()
onMounted(() => input.value?.focus())

const matches = computed(() => {
  const words = query.value.toLowerCase().trim().split(/\s+/).map((w) => w.replace(/^#/, '')).filter(Boolean)
  const out = jockey.tasks.filter((t) => {
    const hay = `${t.name} ${t.title} ${t.issue} ${t.pr ? 'pr ' + t.pr : ''} ${t.projectName} ${t.issue ? '' : 'local'} ${t.description} ${t.slug}`.toLowerCase()
    return words.every((w) => hay.includes(w))
  })
  return out.sort((a, b) => Number(a.archived) - Number(b.archived))
})
// The results grouped by project (open tasks first, then an Archived group),
// each group keeping the order above. rows is what the arrow keys walk.
const groups = computed(() => {
  const out: { label: string; tasks: Task[] }[] = []
  for (const t of matches.value) {
    const label = t.archived ? 'Archived' : t.projectName
    let g = out.find((x) => x.label === label)
    if (!g) out.push((g = { label, tasks: [] }))
    g.tasks.push(t)
  }
  return out
})
const rows = computed(() => groups.value.flatMap((g) => g.tasks))
watch(query, () => (hi.value = 0))

function key(e: KeyboardEvent) {
  const mod = isMac() ? e.metaKey : e.ctrlKey
  const all = rows.value
  if (e.key === 'ArrowDown') hi.value = Math.min(all.length - 1, hi.value + 1)
  else if (e.key === 'ArrowUp') hi.value = Math.max(0, hi.value - 1)
  else if (e.key === 'Enter' && all[hi.value]) {
    jockey.pickTask(all[hi.value].id)
    if (mod) void jockey.openWorktree()
  } else return
  e.preventDefault()
  list.value?.querySelectorAll('button')[hi.value]?.scrollIntoView({ block: 'nearest' })
}
</script>

<template>
  <button class="scrim dim" aria-label="Close search" @click="jockey.overlay = 'none'"></button>
  <div class="box popup pop pop-small" role="dialog" aria-label="Go to task">
    <div class="search">
      <span class="muted ico"><Icon name="search" :size="16" /></span>
      <label for="pq" class="sr-only">Search tasks</label>
      <input id="pq" ref="input" v-model="query" placeholder="Search tasks in all projects…" autocomplete="off" spellcheck="false" @keydown="key" />
      <button class="pop-x" aria-label="Close" @click="jockey.overlay = 'none'"><Icon name="close" :size="14" /></button>
    </div>
    <div ref="list" class="rows">
      <template v-for="g in groups" :key="g.label">
        <span class="group">{{ g.label }}</span>
        <button v-for="t in g.tasks" :key="t.id" class="row" :class="{ hi: rows.indexOf(t) === hi }" @click="jockey.pickTask(t.id)" @mousemove="hi = rows.indexOf(t)">
          <TaskRef :issue="t.issue" width="46px" :task="t.id" />
          <span class="title">{{ taskName(t) }}</span>
          <span v-if="t.archived" class="proj">{{ t.projectName }}</span>
          <span :class="['badge', `s-${t.status.kind}`]"><span class="dot"></span>{{ t.status.short }}</span>
        </button>
      </template>
      <span v-if="!matches.length" class="none">No tasks match “{{ query }}”.</span>
    </div>
  </div>
</template>

<style scoped>
  /* The same sheet as New task and Todos: the search field is the title row,
     one rule under it, and the list below. It takes the height it needs. */
  .box {
    height: auto;
    max-height: min(720px, 100vh - 112px);
  }
  .search {
    flex: none;
    display: flex;
    align-items: center;
    gap: 10px;
    height: 52px;
    padding: 0 10px 0 20px;
    border-bottom: 1px solid var(--border);
  }
  .ico {
    display: flex;
  }
  input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: none;
    background: transparent;
    color: var(--text);
    font-size: var(--fs-14);
  }
  .rows {
    display: flex;
    flex-direction: column;
    flex: 0 1 auto;
    min-height: 0;
    padding: 6px 8px 12px;
    overflow: auto;
  }
  .group {
    flex: none;
    padding: 8px 10px 2px;
    font-size: var(--fs-10-5);
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--faint);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    flex: none;
    height: 34px;
    padding: 0 10px;
    border-radius: 8px;
    border: 0;
    text-align: left;
    font-size: var(--fs-13);
    color: var(--text);
    background: transparent;
  }
  .row.hi {
    background: var(--sel);
  }
  .title {
    flex: 1;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .proj {
    flex: none;
    font-size: var(--fs-12);
    color: var(--muted);
  }
  .badge {
    align-self: center;
    flex: none;
  }
  .badge .dot {
    width: 6px;
    height: 6px;
  }
  .none {
    padding: 16px 12px;
    color: var(--muted);
  }
</style>
