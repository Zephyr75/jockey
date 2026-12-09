<script setup lang="ts">
// A task in the left panel: its reference and title, its status and its PR.
// In a sister family it also names its project, says what its part of the
// work does on hover, and the big sister (the task that started the others)
// has a crown. In the slot before the title, one button highlights the task:
// a star, shown on hover until the task is highlighted, then filled in the
// highlight colour; for the big sister its crown, filled when highlighted.
// Never two icons side by side. A sister task
// set aside once done (inactive) is greyed. The Archive of every project
// names each task's project too.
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

// Where the PR stands, in colour: merged (Dev, QA, Master) green, ready for review yellow; a draft or a closed PR stays muted.
const prState = (state: string) => (['Dev', 'QA', 'Master'].includes(state) ? 'ok' : state === 'Ready' ? 'ready' : '')

// GitHub's PR icons: draft, open (ready for review), merged, closed.
const mark = () => (props.big ? (props.task.starred ? 'crown-on' : 'crown') : props.task.starred ? 'star-on' : 'star')
const markTitle = () => [props.big && 'Started the sister tasks', props.task.starred ? 'Remove the highlight' : 'Highlight'].filter(Boolean).join(' · ')

const prIcon = (t: Task) => (t.prState === 'merged' ? 'rebase' : t.prState && t.prState !== 'open' ? 'pr-closed' : t.draft ? 'pr-draft' : 'pr')
</script>

<template>
  <div class="card" role="button" tabindex="0" :class="{ on: task.id === jockey.sel, inactive: task.inactive, 'm-crown': big, 'm-star': !big && task.starred }" :title="family ? (task.inactive ? 'Set aside: ' : '') + task.part : undefined" @click="jockey.pickTask(task.id)" @keydown.enter.self.prevent="jockey.pickTask(task.id)" @keydown.space.self.prevent="jockey.pickTask(task.id)">
    <span class="row">
      <button v-if="!task.archived" class="mark" :class="{ hl: task.starred, crown: big, off: !big && !task.starred }" :aria-label="task.starred ? 'Remove the highlight' : 'Highlight'" :title="markTitle()" @click.stop="jockey.starTask(task, !task.starred)"><Icon :name="mark()" :size="big ? 12.5 : 11" /></button>
      <span v-else-if="big" class="mark crown" title="Started the sister tasks"><Icon name="crown" :size="12.5" /></span>
      <span class="title">{{ taskName(task) }}</span>
      <span v-if="family || project" class="proj">{{ task.projectName }}</span>
    </span>
    <span class="row wrap">
      <StatusBadge :kind="task.status.kind" :label="statusText()" :title="statusFull()" />
      <span v-if="jockey.prBadge(task)" :class="['badge', 'pr', `s-${jockey.prBadge(task)!.kind}`]" :title="prTitle(task)">
        <Icon :name="prIcon(task)" :size="12" />#{{ task.pr }} · <span :class="prState(jockey.prBadge(task)!.state)">{{ jockey.prBadge(task)!.state }}</span>
      </span>
    </span>
  </div>
</template>

<style scoped>
.card {
  position: relative;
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
/* a done sister task set aside: greyed until its family is archived */
.card.inactive > .row {
  opacity: 0.45;
  filter: grayscale(1);
}
.card.inactive:hover > .row,
.card.inactive.on > .row {
  opacity: 0.7;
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
/* merged (Dev, QA, Master) is green, ready for review yellow; a Draft or a Closed PR stays muted */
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
/* the star or the crown: as wide as its icon in the row, its button 20px around it */
.mark {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  margin: -4.5px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--faint);
}
.mark.crown {
  margin: -3.75px;
  color: var(--muted);
}
/* no highlight yet: the star shows on hover */
.mark.off {
  display: none;
}
.card:hover .mark.off,
.card:focus-visible .mark.off,
.mark.off:focus-visible {
  display: flex;
}
button.mark:hover {
  background: color-mix(in srgb, var(--text) 10%, transparent);
  color: var(--text);
}
/* the status dot under the crown or the star, centred on it (the dot is 7px wide) */
.card.m-crown :deep(.badge > .dot) {
  margin-left: 2.75px; /* the crown: 12.5px; the text keeps its gap */
}
.card.m-star :deep(.badge > .dot) {
  margin-left: 2px; /* the star: 11px */
}
.mark.hl {
  color: var(--highlight);
}

</style>
