<script setup lang="ts">
// A task in the left panel: its reference and title, its status and its PR.
// In a sister family it also names its project, says what its part of the
// work does on hover, and the big sister (the task that started the others)
// has a flag. The Archive of every project names each task's project too.
import { jockey, taskName } from '../lib/state'
import Icon from './ui/Icon.vue'
import StatusBadge from './ui/StatusBadge.vue'
import type { Task } from '../lib/types'

const props = defineProps<{ task: Task; family?: boolean; big?: boolean; project?: boolean }>()

// The status and the PR say only what is not already in their colour: the
// reference and the step's name, the PR's number and where it is. The step's
// outcome and the CI result are in the full text of the tooltips.
const statusFull = () => `${props.task.issue ? '#' + props.task.issue : 'Local'} · ${props.task.status.label}`
const statusText = () => statusFull().split(' · ').slice(0, 2).join(' · ')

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

// Where the PR stands, in colour: merged and on its way to QA and Prod green, ready for review yellow; a draft or a closed PR stays muted.
const prState = (state: string) => (['Merged', 'QA', 'Prod'].includes(state) ? 'ok' : state === 'Ready' ? 'ready' : '')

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
    <span class="row wrap">
      <StatusBadge :kind="task.status.kind" :label="statusText()" :title="statusFull()" />
      <span v-if="jockey.prBadge(task)" :class="['badge', 'pr', `s-${jockey.prBadge(task)!.kind}`]" :title="prTitle(task)">
        <Icon :name="prIcon(task)" :size="12" />#{{ task.pr }} · <span :class="prState(jockey.prBadge(task)!.state)">{{ jockey.prBadge(task)!.state }}</span>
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
/* merged (QA, Prod) is green, ready for review yellow; a Draft or a Closed PR stays muted */
.pr .ok {
  color: var(--done);
}
.pr .ready {
  color: var(--waiting);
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
