<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { api } from '../lib/api'
import { jockey } from '../lib/state'
import Icon from './ui/Icon.vue'

const t = computed(() => jockey.selTask)
const nx = computed(() => t.value?.next)
const running = computed(() => t.value?.status.kind === 'running')
const runnable = computed(() => !!t.value && !t.value.archived && !!nx.value?.options.length)
// Nothing to act on, e.g. while an agent runs: the box hides.
const show = computed(() => {
  const task = t.value
  const n = nx.value
  if (!task || !n) return false
  return task.archived || task.projectGone || runnable.value || !!n.sisters.length || running.value
})

async function restore() {
  const task = t.value
  if (task) await jockey.restoreTask(task)
}
// Deleting is for good: jockey forgets the task and removes its worktree, local
// branch and run files. Two clicks.
async function deleteTask() {
  const task = t.value
  if (!task) return
  if (jockey.confirmDelete !== task.id) {
    jockey.confirmDelete = task.id
    return
  }
  jockey.confirmDelete = ''
  await jockey.attempt('Could not delete the task', () => api.DeleteTask(task.id))
}
// One click per repository the plan also needs: its sister task, or first its project.
async function createSister(key: string) {
  const task = t.value
  if (!task) return
  await jockey.attempt('Could not create the sister task', () => api.CreateSister(task.id, key))
}
const addProject = () => jockey.attempt('Could not add the project', () => api.AddProject())

// The next step to run: the first offered unless one is picked in the chip.
const optKey = (o: { agent: string; n: number }) => o.agent + o.n
const sel = computed(() => nx.value?.options.find((o) => optKey(o) === jockey.nextPick) ?? nx.value?.options[0])
const stepItems = computed(() => (nx.value?.options ?? []).map((o) => ({ value: optKey(o), label: o.label })))

// Two small menus above the toolbar: the step to run, and the plan's suggestions.
const menu = ref<'' | 'step' | 'sis'>('')
const root = ref<HTMLElement>()
const outside = (e: PointerEvent) => root.value && !root.value.contains(e.target as Node) && (menu.value = '')
watch(menu, (m) => (m ? window.addEventListener('pointerdown', outside, true) : window.removeEventListener('pointerdown', outside, true)))
onBeforeUnmount(() => window.removeEventListener('pointerdown', outside, true))
// Escape closes an open menu and stops there.
function onEscape(e: KeyboardEvent) {
  if (!menu.value) return
  e.stopPropagation()
  menu.value = ''
}
function pickStep(v: string) {
  jockey.nextPick = v
  menu.value = ''
}
function sister(o: { key: string; project?: string }) {
  menu.value = ''
  return o.project ? createSister(o.key) : addProject()
}
</script>

<template>
  <div v-if="t && nx && show" ref="root" class="box" :class="{ arch: t.archived }" @keydown.esc="onEscape">
    <template v-if="t.archived">
      <p v-if="t.projectGone">{{ t.projectName }} is no longer in Settings &gt; Projects, so Jockey cannot restore this task or touch its repository. Delete task only removes it from jockey.</p>
      <div class="opts">
        <button v-if="!t.worktreeRemoved && !t.projectGone" class="btn" @click="restore"><span>Restore to Tasks</span></button>
        <button class="btn" :class="{ danger: jockey.confirmDelete === t.id }" title="The PR stays on GitHub" @click="deleteTask">
          <span>{{ jockey.confirmDelete === t.id ? 'Delete for good? This cannot be undone' : t.projectGone ? 'Delete task' : 'Delete task and worktree' }}</span>
        </button>
      </div>
    </template>

    <template v-else>
      <p v-if="runnable && nx.warning" class="warn" :title="nx.warning"><Icon name="warn" :size="13" /><span>{{ nx.warning }}</span></p>
      <p v-if="runnable && nx.elsewhere.length" class="warn" :title="`Steps also edited files outside the worktree, in ${nx.elsewhere.join(', ')}. Jockey only commits ${t.branch}: check those edits yourself.`">
        <Icon name="warn" :size="13" /><span>Steps also edited files outside the worktree, in {{ nx.elsewhere.join(', ') }}. Jockey only commits {{ t.branch }}: check those edits yourself.</span>
      </p>
      <div class="ntop">
        <template v-if="runnable && sel">
          <label for="guide" class="sr-only">Guidance for Claude</label>
          <textarea id="guide" v-model="jockey.guidance" :class="{ need: nx.warning && !jockey.guidance.trim() }" :placeholder="nx.warning ? 'Which option? e.g. take option B, because…' : `Guidance for ${sel.label} (optional)`"></textarea>
        </template>
        <div v-else class="wait">
          <Icon v-if="running" name="spinner" :size="14" />
          <span>{{ running ? 'The next steps appear when Claude stops.' : 'Nothing to run right now.' }}</span>
        </div>
      </div>
      <div class="row">
        <span v-if="runnable && sel" class="dd">
          <button type="button" class="chip pick" :class="{ on: menu === 'step' }" :disabled="nx.options.length < 2" aria-haspopup="menu" :aria-expanded="menu === 'step'" aria-label="Next step" title="Next step" @click="menu = menu === 'step' ? '' : 'step'">
            <span class="label">{{ sel.label }}</span><Icon v-if="nx.options.length > 1" name="chevron" :size="12" />
          </button>
          <span v-if="menu === 'step'" class="menu popup" role="menu">
            <button v-for="it in stepItems" :key="it.value" type="button" class="item" :class="{ cur: it.value === optKey(sel) }" role="menuitem" @click="pickStep(it.value)">{{ it.label }}</button>
          </span>
        </span>
        <span v-if="nx.sisters.length" class="dd">
          <button type="button" class="chip sug" :class="{ on: menu === 'sis' }" aria-haspopup="menu" :aria-expanded="menu === 'sis'" aria-label="Suggestions from the plan" title="The plan also needs other repositories" @click="menu = menu === 'sis' ? '' : 'sis'">
            <Icon name="sisters" :size="13" /><span class="label">{{ nx.sisters.length }} suggestion{{ nx.sisters.length > 1 ? 's' : '' }}</span><Icon name="chevron" :size="12" />
          </button>
          <span v-if="menu === 'sis'" class="menu popup sis" role="menu">
            <span class="group">The plan also needs</span>
            <button v-for="o in nx.sisters" :key="o.key" type="button" class="item two" role="menuitem" :title="o.project ? `Create a sister task in ${o.repo}` : `Add ${o.repo} to Jockey first`" @click="sister(o)">
              <Icon name="plus" :size="12" />
              <span class="txt"><b>{{ o.repo }}</b><small>{{ t?.step || o.step > 1 ? `Step ${o.step} · ` : '' }}{{ o.part || o.scope }}</small><small class="act">{{ o.project ? 'Create a sister task' : 'Add it as a project' }}</small></span>
            </button>
          </span>
        </span>
        <span class="grow"></span>
        <button v-if="runnable && sel" type="button" class="run" :title="`Run ${sel.label}`" :aria-label="`Run ${sel.label}`" @click="jockey.run(sel)"><Icon name="play" :size="13" />Run</button>
      </div>
    </template>
  </div>
</template>

<style scoped>
/* The chat's twin: the same background, the same height (so the top lines meet)
   and a toolbar row at the same place; the step is a ghost chip and a square
   button runs it. */
.box {
  flex: none;
  height: var(--dock-h);
  box-sizing: border-box;
  border-top: 1px solid var(--border);
  background: var(--bg);
  padding: 8px 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 0;
}
.box.arch {
  padding: 10px 12px 12px;
  gap: 8px;
  overflow: auto;
}
.ntop {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 0 8px;
}
textarea {
  flex: 1;
  min-height: 0;
  width: 100%;
  resize: none;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text);
  font-family: var(--ui-font);
  font-size: var(--fs-13-5);
  line-height: 1.5;
  padding: 4px 10px 0 8px;
}
textarea::placeholder {
  color: var(--faint);
}
textarea.need::placeholder {
  color: var(--waiting);
}
.wait {
  flex: 1;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 5px 10px 0 8px;
  color: var(--muted);
  font-size: var(--fs-12-5);
  line-height: 1.5;
}
.wait :deep(svg) {
  flex: none;
  margin-top: 3px;
}
.warn {
  flex: none;
  display: flex;
  gap: 7px;
  align-items: center;
  margin: 0 8px;
  padding: 3px 8px;
  border-radius: 6px;
  background: var(--waiting-bg);
  color: var(--waiting);
  font-size: var(--fs-12);
  line-height: 1.4;
  min-width: 0;
}
.warn span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.warn :deep(svg) {
  flex: none;
  color: var(--waiting-dot);
}
.row {
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 8px;
}
.grow {
  flex: 1;
}
.dd {
  position: relative;
  display: inline-flex;
  min-width: 0;
}
.chip {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  height: 26px;
  padding: 0 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
  font-size: var(--fs-12-5);
}
.chip.pick {
  color: var(--text);
}
.chip:hover:not(:disabled),
.chip.on {
  background: var(--hover);
  color: var(--text);
}
.chip:disabled {
  opacity: 1;
  cursor: default;
}
.chip .label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.chip.sug :deep(svg:first-child) {
  color: var(--waiting-dot);
}
.run {
  flex: none;
  height: 28px;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 14px 0 12px;
  border: 0;
  border-radius: 8px;
  background: var(--button);
  color: var(--button-text);
  font-size: var(--fs-13);
  font-weight: 500;
}
.run:hover {
  filter: brightness(1.1);
}
/* the menus open upward, in the standard dropdown look */
.menu {
  position: absolute;
  z-index: 30;
  bottom: calc(100% + 4px);
  left: 0;
  min-width: 100%;
  max-height: 50vh;
  overflow: auto;
  padding: 6px;
  display: flex;
  flex-direction: column;
}
.item {
  flex: none;
  padding: 6px 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text);
  text-align: left;
  font-size: var(--fs-12-5);
  white-space: nowrap;
}
.item:hover {
  background: var(--hover);
}
.item.cur {
  background: var(--sel);
}
.menu.sis {
  width: 300px;
  max-width: calc(100vw - 24px);
}
.group {
  padding: 4px 10px 2px;
  font-size: var(--fs-10-5);
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--faint);
}
.item.two {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  white-space: normal;
  padding: 8px 10px;
}
.item.two :deep(svg) {
  flex: none;
  margin-top: 3px;
  color: var(--muted);
}
.item.two .txt {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.item.two b {
  font-weight: 500;
  overflow-wrap: anywhere;
}
.item.two small.act {
  color: var(--accent);
}
.item.two small {
  font-size: var(--fs-11-5);
  line-height: 1.4;
  color: var(--muted);
}
/* archived tasks */
.opts {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.opts:empty {
  display: none;
}
.opts .btn {
  justify-content: center;
}
.opts .btn:not(.danger) {
  border-color: var(--border);
}
.opts .btn span {
  min-width: 0;
  white-space: normal;
  text-align: center;
  line-height: 1.3;
}
p {
  margin: 0;
  font-size: var(--fs-12-5);
  line-height: 1.5;
  color: var(--muted);
}
</style>
