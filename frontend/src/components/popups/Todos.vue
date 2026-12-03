<script setup lang="ts">
// Every todo list: the open tasks with todos (and the selected task), then
// Others, for the todos of no task; the Archived tab has the todos of archived
// tasks. A task's name opens it.
import { computed, ref } from 'vue'
import { jockey, taskName } from '../../lib/state'
import type { Task, Todo } from '../../lib/types'
import Icon from '../ui/Icon.vue'
import Dropdown from '../ui/Dropdown.vue'
import TaskRef from '../ui/TaskRef.vue'
import TodoList from '../TodoList.vue'

const open = (ts: Todo[]) => ts.filter((x) => !x.done).length
const tab = ref<'active' | 'archived'>(jockey.selTask?.archived ? 'archived' : 'active')
const byName = (a: Task, b: Task) => a.projectName.localeCompare(b.projectName) || a.id.localeCompare(b.id)
// Sister tasks share one list: it is shown once, under the task that started the work.
const owner = (t: Task) => {
  const ids = jockey.sisterGroups.get(t.id)
  if (!ids) return t
  const family = ids.map((id) => jockey.task(id)).filter((x): x is Task => !!x)
  return family.find((x) => !x.sister) ?? family[0]
}
const tasks = computed(() => {
  const list =
    tab.value === 'archived'
      ? jockey.tasks.filter((t) => t.archived && t.todos.length)
      : jockey.tasks.filter((t) => !t.archived && (t.id === jockey.sel || t.todos.length))
  const seen = new Set<string>()
  return list
    .map(owner)
    .filter((t) => !seen.has(t.id) && seen.add(t.id))
    .sort(byName)
})
// The projects of a family's tasks, for its heading.
const projects = (t: Task) => (jockey.sisterGroups.get(t.id) ?? [t.id]).map((id) => jockey.task(id)?.projectName).filter(Boolean).join(', ')

// a family's list counts once
const owners = (archived: boolean) => [...new Set(jockey.tasks.filter((t) => !!t.archived === archived).map((t) => owner(t).id))].map((id) => jockey.task(id)!)
const openActive = computed(() => open(jockey.todos) + owners(false).reduce((n, t) => n + open(t.todos), 0))
const openArchived = computed(() => owners(true).reduce((n, t) => n + open(t.todos), 0))

// Active / Archived is a dropdown in the header (it replaced the two tabs).
const scopeItems = computed(() => [
  { value: 'active', label: `Active tasks · ${openActive.value}`, title: `${openActive.value} open todo${openActive.value === 1 ? '' : 's'} in the open tasks` },
  { value: 'archived', label: `Archived tasks · ${openArchived.value}`, title: `${openArchived.value} open todo${openArchived.value === 1 ? '' : 's'} in the archived tasks` },
])

function go(t: Task) {
  jockey.overlay = 'none'
  jockey.left = t.archived ? 'archive' : 'tasks'
  jockey.pickTask(t.id)
}
</script>

<template>
  <button class="scrim dim" aria-label="Close the todo lists" @click="jockey.overlay = 'none'"></button>
  <div class="box popup pop pop-small" role="dialog" aria-label="Todo lists">
    <div class="head pop-head">
      <Icon name="todo" :size="16" />
      <span class="title">Todos</span>
      <Dropdown class="scope" :items="scopeItems" :value="tab" label="Which tasks" @pick="(v) => (tab = v as 'active' | 'archived')" />
      <span class="grow"></span>
      <label class="hide small" :class="{ on: jockey.hideDone }"><input v-model="jockey.hideDone" type="checkbox" />Hide done</label>
      <button class="pop-x" aria-label="Close" @click="jockey.overlay = 'none'"><Icon name="close" :size="14" /></button>
    </div>
    <div class="body">
      <section v-for="t in tasks" :key="t.id">
        <button class="task" :title="`Open ${taskName(t)}`" @click="go(t)">
          <TaskRef :issue="t.issue" :task="t.id" />
          <span class="name">{{ taskName({ name: t.name, title: t.title }) }}</span>
          <span class="muted small">{{ projects(t) }}</span>
        </button>
        <TodoList :todos="t.todos" :hide-done="jockey.hideDone" @change="jockey.setTodos(t, $event)" :run="jockey.todoAgent(t)?.name ?? 'Implement'" :blocked="jockey.todoBlocked(t)" @run="jockey.runTodo(t, $event)" />
      </section>
      <p v-if="tab === 'archived' && !tasks.length" class="muted small none">No archived task has todos.</p>
      <section v-if="tab === 'active'">
        <span class="task static"><span class="name">Others</span><span class="muted small">not related to a task</span></span>
        <TodoList :todos="jockey.todos" :hide-done="jockey.hideDone" @change="jockey.setTodos(null, $event)" />
      </section>
    </div>
  </div>
</template>

<style scoped>
/* the same top and width as the other small pop-ups, but longer: down to as far above the bottom as it starts from the top, and no further than 960px on a big screen */
.box {
  height: min(960px, calc(100vh - 64px - 64px));
}
.title {
  font-weight: 600;
}
.grow {
  flex: 1;
}
.small {
  font-size: var(--fs-12);
}
.head {
  height: 52px;
  padding: 0 10px 0 20px;
  gap: 10px;
}
.head .title {
  font-size: var(--fs-16);
}
/* the scope dropdown is a filled chip, like the other header chips */
.scope :deep(.chip) {
  height: 26px;
  border: 0;
  border-radius: 7px;
  background: var(--chip);
}
.scope :deep(.chip:hover:not(:disabled)),
.scope :deep(.chip.on) {
  background: var(--chip-hover);
}
.none {
  margin: 0;
  padding: 0 8px;
}
/* Hide done: a round chip, filled blue while on */
.hide {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 24px;
  padding: 0 10px 0 8px;
  border-radius: 12px;
  color: var(--muted);
  cursor: pointer;
  white-space: nowrap;
}
.hide:hover {
  background: var(--hover);
  color: var(--text);
}
.hide.on {
  background: var(--sel);
  color: var(--text);
}
.body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 10px 14px 16px;
}
.task {
  display: flex;
  align-items: baseline;
  gap: 8px;
  width: 100%;
  padding: 6px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text);
  text-align: left;
}
button.task:hover {
  background: var(--hover);
}
.task .name {
  font-weight: 600;
  font-size: var(--fs-13);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.task .small {
  flex: none;
}
</style>
