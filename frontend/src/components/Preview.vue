<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { api } from '../lib/api'
import { jockey } from '../lib/state'
import Icon from './ui/Icon.vue'
import PaneHead from './ui/PaneHead.vue'
import ChangesView from './Changes.vue'
import PRSummary from './PRSummary.vue'
import ArtifactView from './ArtifactView.vue'
import TodoList from './TodoList.vue'
import QueueList from './QueueList.vue'
import TaskPage from './TaskPage.vue'
import { useCompact } from '../lib/compact'
import { summary } from '../lib/markdown'
import type { Artifact, Changes } from '../lib/types'

const step = computed(() => jockey.selStep)
const art = ref<Artifact | null>(null)

let seq = 0
watch(
  () => [step.value?.id, step.value?.state, jockey.artifactRev] as const,
  ([id]) => {
    const mine = ++seq
    if (!id) {
      art.value = null
      return
    }
    api.ReadArtifact(id).then(
      (a) => {
        if (mine === seq) art.value = a
      },
      () => {
        if (mine === seq) art.value = null
      },
    )
  },
  { immediate: true },
)

// The step's changed files, refreshed as the task changes (debounced: hooks
// fire often while a step works).
const changes = ref<Changes | null>(null)
let cseq = 0
let ctimer: ReturnType<typeof setTimeout> | undefined
function loadChanges(id: string | undefined, delay: number) {
  clearTimeout(ctimer)
  const mine = ++cseq
  if (!id) {
    changes.value = null
    return
  }
  ctimer = setTimeout(() => {
    api.StepChanges(id).then(
      (c) => mine === cseq && (changes.value = c),
      () => mine === cseq && (changes.value = { source: '', sha: '', via: '', files: [] }),
    )
  }, delay)
}
watch(
  () => step.value?.id,
  (id) => {
    changes.value = null
    loadChanges(id, 0)
  },
  { immediate: true },
)
watch(
  () => [jockey.selTask, step.value?.sha, step.value?.state] as const,
  () => loadChanges(step.value?.id, 800),
)

const file = computed(() => art.value?.file || step.value?.artifact || '')
// The report's TLDR and ELI5 only (its first paragraph without them; for a plan
// its Options): the expand button opens the whole of it.
const parts = computed(() => (art.value?.exists ? summary(art.value.body).map((p) => ({ ...p, art: { ...art.value!, body: p.md } })) : []))
// The three tabs always show, in equal parts; Changes is off while the step
// changed no files, and Report stands in for it. The PR is watched in the
// centre, on its Copilot step.
const task = computed(() => jockey.selTask)
const openTodos = computed(() => task.value?.todos.filter((x) => !x.done).length ?? 0)
const hasChanges = computed(() => !!(step.value && changes.value?.files.length))
// The Queue: comments and messages waiting for a step. A tab with something
// urgent in it turns red until that is started (Queue) or done (TODOs).
const queue = computed(() => task.value?.notes ?? [])
const queueUrgent = computed(() => queue.value.some((n) => n.urgent))
const todosUrgent = computed(() => !!task.value?.todos.some((x) => x.urgent && !x.done))
const tab = computed(() =>
  jockey.rightTab === 'queue' && task.value ? 'queue' : jockey.rightTab === 'todos' && task.value ? 'todos' : hasChanges.value && jockey.rightTab === 'changes' ? 'changes' : 'preview',
)
const diffTitle = computed(() => {
  if (!step.value) return 'No step open'
  if (changes.value && !changes.value.files.length) return 'No changes'
  if (step.value.full) return `Branch vs ${task.value?.baseBranch}`
  return `${step.value.name}'s changes`
})

// The tabs keep only their icons when one of their names doesn't fit.
const bar = ref<HTMLDivElement>()
const compact = useCompact(bar, (el) => [...el.children] as HTMLElement[])
</script>

<template>
  <div class="wrap">
    <div ref="bar" class="bar" :class="{ compact }" role="tablist">
      <button class="tab" role="tab" :aria-selected="tab === 'preview'" :class="{ on: tab === 'preview' }" :title="file || 'Report'" aria-label="Report" @click="jockey.rightTab = 'preview'">
        <span class="in"><Icon name="file" /><span class="label">Report</span></span>
      </button>
      <button class="tab" role="tab" :aria-selected="tab === 'changes'" :aria-disabled="!hasChanges" :class="{ on: tab === 'changes', off: !hasChanges }" :title="diffTitle" aria-label="Changes" @click="hasChanges && (jockey.rightTab = 'changes')">
        <span class="in"><Icon name="diff" /><span class="label">Changes</span></span>
      </button>
      <button class="tab" role="tab" :aria-selected="tab === 'todos'" :aria-disabled="!task" :class="{ on: tab === 'todos', off: !task, urgent: todosUrgent }" :title="todosUrgent ? 'An urgent todo is open' : openTodos ? `${openTodos} open` : 'Todos'" aria-label="TODOs" @click="task && (jockey.rightTab = 'todos')">
        <span class="in"><Icon name="todo" /><span class="label">TODOs</span></span>
      </button>
      <button class="tab" role="tab" :aria-selected="tab === 'queue'" :aria-disabled="!task" :class="{ on: tab === 'queue', off: !task, urgent: queueUrgent }" :title="queueUrgent ? 'Something urgent waits to be started' : queue.length ? `${queue.length} waiting for a step` : 'Nothing queued'" aria-label="Queue" @click="task && (jockey.rightTab = 'queue')">
        <span class="in"><Icon name="inbox" /><span class="label">Queue</span></span>
      </button>
    </div>
    <div class="content">
      <template v-if="tab === 'queue' && task">
        <PaneHead :title="queue.length ? `${queue.length} queued` : 'Queue'" :meta="'comments and messages'" tip="Waiting for a step: start one on an item, or mark it urgent" />
        <p v-if="!queue.length" class="empty">Comments you write in the diff or the report, and messages from the sister tasks, wait here until you start a step on them.</p>
        <QueueList v-else :notes="queue" />
      </template>
      <template v-else-if="tab === 'todos' && task">
        <PaneHead :title="`${openTodos} open`" :meta="`${task.todos.length - openTodos} done`" tip="The task's todos">
          <button v-if="task.todos.length > openTodos" :title="jockey.hideDone ? 'Show done' : 'Hide done'" @click="jockey.hideDone = !jockey.hideDone">{{ jockey.hideDone ? 'Show done' : 'Hide done' }}</button>
        </PaneHead>
        <TodoList :todos="task.todos" :hide-done="jockey.hideDone" @change="jockey.setTodos(task, $event)" :run="jockey.todoAgent(task)?.name ?? 'Implement'" :blocked="jockey.todoBlocked(task)" @run="jockey.runTodo(task, $event)" />
      </template>
      <PRSummary v-else-if="tab === 'preview' && step?.external && task" :task="task" />
      <ChangesView v-else-if="tab === 'changes'" :changes="changes" />
      <template v-else-if="jockey.onTaskStep && task">
        <PaneHead title="Task" :tip="task.source" />
        <TaskPage compact />
      </template>
      <p v-else-if="!step" class="empty">Open a step to preview the artifact it wrote.</p>
      <template v-else>
        <PaneHead :title="file || 'Report'" :tip="art?.path">
          <button v-if="art?.exists" title="Expand" aria-label="Open the whole report" @click="jockey.openArtifactPopup(step.id)"><Icon name="maximize" :size="13" /></button>
        </PaneHead>
        <p v-if="!art || !art.exists" class="empty">{{ file || 'The artifact' }} has not been written yet. It appears here as soon as Claude writes it.</p>
        <p v-else-if="!parts.length" class="empty">The report is empty.</p>
        <section v-for="p in parts" :key="p.label" class="part">
          <div v-if="p.label" class="plabel">{{ p.label }}</div>
          <ArtifactView :art="p.art" :task="step.taskId" />
        </section>
      </template>
    </div>
  </div>
</template>

<style scoped>

  .wrap {
    flex: 1;
    display: flex;
    flex-direction: column;
    background: var(--bg);
    border-top: 1px solid var(--border);
    min-height: 0;
  }
  /* Report, Changes, TODOs in three equal parts, like the left panel's tabs:
     boxed and black when not open, the open one on its content's colour with no
     line between them */
  .bar {
    display: flex;
    flex: none;
    height: 32px; /* Zed's tab bar */
    background: var(--tab-off);
  }
  .tab {
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0 4px;
    overflow: hidden;
    border: 0;
    border-right: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
    background: var(--tab-off);
    color: var(--muted);
    white-space: nowrap;
    font-size: var(--fs-12-5);
    cursor: default;
  }
  /* something urgent in it: red until it is started */
  .tab.urgent,
  .tab.urgent.on {
    color: var(--urgent);
  }
  .tab:last-child {
    border-right: 0; /* the panel's own line is next to it */
  }
  .tab:hover:not(.off):not(.on) {
    background: var(--tab-hover);
    color: var(--text);
  }
  .tab.on {
    border-bottom-color: transparent;
    background: var(--bg);
    color: var(--text);
    font-weight: 500;
  }
  /* unavailable: only the label and icon fade, the bar's borders stay as they are */
  .tab.off {
    opacity: 1;
    color: color-mix(in srgb, var(--muted) 35%, transparent);
  }
  .in {
    flex: none;
    display: flex;
    align-items: center;
  }
  .label {
    margin-left: 6px; /* LABEL_GAP in lib/compact.ts */
    overflow: hidden;
  }
  .compact .label {
    max-width: 0;
    margin-left: 0;
  }
  /* a summary part's label, like the PR view's section names */
  .plabel {
    margin-bottom: 4px;
    color: var(--muted);
    font-size: var(--fs-12);
    font-weight: 600;
  }
  .part :deep(.md > :last-child) {
    margin-bottom: 0;
  }
  .content {
    flex: 1;
    min-height: 0;
    padding: 16px 20px 28px;
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .empty {
    margin: 0;
    color: var(--muted);
    font-size: var(--fs-12-5);
    line-height: 1.5;
  }
</style>
