<script setup lang="ts">
// A task in the left panel: its reference and title, its status and its PR.
// In a sister family it also names its project, says what its part of the
// work does on hover, and the big sister (the task that started the others)
// has a flag. The Archive of every project names each task's project too.
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { jockey, taskName } from '../lib/state'
import Icon from './ui/Icon.vue'
import StatusBadge from './ui/StatusBadge.vue'
import type { Task } from '../lib/types'

const props = defineProps<{ task: Task; family?: boolean; big?: boolean; project?: boolean }>()

// The status and the PR share a line. When both do not fit, each drops its
// detail (the step's outcome, the CI result): the dot and the PR icon's colour say it too.
const row = ref<HTMLElement>()
const short = ref(false)
const statusFull = () => `${props.task.issue ? '#' + props.task.issue : 'Local'} · ${props.task.status.label}`
const statusText = () => (short.value ? statusFull().split(' · ').slice(0, 2).join(' · ') : statusFull())
function fit() {
  short.value = false
  void nextTick(() => {
    const [a, b] = row.value?.children ?? []
    short.value = !!b && (b as HTMLElement).offsetTop > (a as HTMLElement).offsetTop
  })
}
let width = 0
const watcher = new ResizeObserver(([e]) => {
  if (Math.round(e.contentRect.width) === width) return // only a change of width can change the fit
  width = Math.round(e.contentRect.width)
  fit()
})
onMounted(() => row.value && watcher.observe(row.value))
onBeforeUnmount(() => watcher.disconnect())
watch(() => [props.task.status.label, props.task.pr, props.task.prState, props.task.draft, props.task.issue], fit, { flush: 'post' })

// A merged PR on its way to production: where it is, and the next branch.
const mergedTitle = (t: Task) => {
  const path = [t.baseBranch, ...t.stages]
  const at = t.release || t.baseBranch
  return `PR #${t.pr} · merged · in ${at}` + (at !== path[path.length - 1] ? `, then ${path[path.indexOf(at) + 1]}` : '')
}
const prTitle = (t: Task) => {
  if (t.prState === 'merged') return mergedTitle(t)
  const b = jockey.prBadge(t)!
  const what = { Failed: 'CI failed', Running: 'CI running', Passed: 'CI passed', 'No CI': 'No CI yet', Conflict: 'Conflicts' }[b.label] ?? b.label
  return `PR #${t.pr} · ${what} · ${b.state}`
}

// GitHub's PR icons: draft, open (ready for review), merged, closed.
const prIcon = (t: Task) => (t.prState === 'merged' ? 'rebase' : t.prState && t.prState !== 'open' ? 'pr-closed' : t.draft ? 'pr-draft' : 'pr')
</script>

<template>
  <button class="card" :class="{ on: task.id === jockey.sel }" :title="family ? task.part : undefined" @click="jockey.pickTask(task.id)">
    <span class="row">
      <span v-if="big" class="big" title="Started the sister tasks"><Icon name="flag" :size="11" /></span>
      <span class="title">{{ taskName(task) }}</span>
      <span v-if="family || project" class="proj">{{ task.projectName }}</span>
    </span>
    <span ref="row" class="row wrap">
      <StatusBadge :kind="task.status.kind" :label="statusText()" :title="short ? statusFull() : undefined" />
      <span v-if="jockey.prBadge(task)" :class="['badge', 'pr', `s-${jockey.prBadge(task)!.kind}`]" :title="prTitle(task)">
        <Icon :name="prIcon(task)" :size="12" />#{{ task.pr }} · <template v-if="!short">{{ jockey.prBadge(task)!.label }} · </template><span :class="{ up: ['Ready', 'In QA', 'In Prod'].includes(jockey.prBadge(task)!.state) }">{{ jockey.prBadge(task)!.state }}</span>
      </span>
    </span>
  </button>
</template>

<style scoped>
.card {
  display: flex;
  flex-direction: column;
  gap: 7px;
  width: 100%;
  flex: none;
  text-align: left;
  padding: 10px 12px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  font-size: var(--fs-13);
  color: var(--text);
}
.card:hover {
  background: var(--hover);
}
.card.on {
  background: var(--sel);
}
.row {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  width: 100%;
}
.row.wrap {
  flex-wrap: wrap; /* the PR badge drops under the status when both do not fit */
  row-gap: 2px;
}
.row > .badge {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pr {
  flex: none;
  gap: 5px;
  margin-left: auto;
}
/* Ready, In QA and In Prod stand out from a Draft, which stays muted */
.pr .up {
  color: var(--done);
}
.title {
  flex: 1;
  min-width: 0;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.proj {
  flex: none;
  font-size: var(--fs-11-5);
  color: var(--faint);
}
.big {
  flex: none;
  display: flex;
  color: var(--muted);
}
</style>
