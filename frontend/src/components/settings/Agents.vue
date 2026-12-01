<script setup lang="ts">
// Settings > Agents: the pipeline and one agent's definition. Edits save to
// ~/.jockey/agents.toml and regenerate the agent's /jockey: command. The first
// agent starts every task; Copilot is built in (jockey runs it, not Claude).
// Each field says whether it differs from the default agent and can go back to it.
import { computed, ref } from 'vue'
import { api } from '../../lib/api'
import { debounce } from '../../lib/debounce'
import { jockey } from '../../lib/state'
import { afterOf, type Agent } from '../../lib/types'
import Icon from '../ui/Icon.vue'
import Dropdown from '../ui/Dropdown.vue'
import Edited from '../ui/Edited.vue'
import ContextPreview from './ContextPreview.vue'

const agents = computed(() => jockey.settings?.agents ?? [])
const claudeAgents = computed(() => agents.value.filter((a) => !a.builtin))
const firstId = computed(() => claudeAgents.value[0]?.id ?? '')
const selId = ref(claudeAgents.value[0]?.id ?? '')
const A = computed(() => agents.value.find((a) => a.id === selId.value) ?? claudeAgents.value[0])
const confirmDelete = ref(false)
const def = computed(() => jockey.settings?.defaults.find((d) => d.id === A.value?.id))
// Empty values (no list, false, "") all count as unset.
const unset = (v: unknown) => (Array.isArray(v) ? (v.length ? v : null) : v || null)
const edited = (k: keyof Agent) => JSON.stringify(unset(A.value?.[k])) !== JSON.stringify(unset(def.value?.[k]))
const reset = (k: keyof Agent) => def.value && set(k, JSON.parse(JSON.stringify(def.value[k] ?? (Array.isArray(A.value?.[k]) ? [] : ''))))

const models: [string, string][] = [['fable', 'Fable'], ['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']]
const efforts = ['low', 'medium', 'high', 'xhigh', 'max']
const modelLabel = (m: string) => models.find((x) => x[0] === m)?.[1] ?? m
const isAuto = (a: Agent) => a.trigger.startsWith('after:')
const vFocus = { mounted: (el: HTMLElement) => el.focus() }

const save = debounce(() => {
  const s = jockey.settings
  if (s) void jockey.attempt('Could not save agents.toml', () => api.SaveAgents(JSON.parse(JSON.stringify(s.agents))))
}, 500)
function changed() {
  jockey.edited()
  save()
}

function set<K extends keyof Agent>(k: K, v: Agent[K]) {
  if (!A.value) return
  A.value[k] = v
  changed()
}
const val = (e: Event) => (e.target as HTMLInputElement).value
const checked = (e: Event) => (e.target as HTMLInputElement).checked

const nameOf = (id: string) => agents.value.find((x) => x.id === id)?.name ?? id
const afterName = (a: Agent) => nameOf(afterOf(a.trigger))
const sub = (a: Agent) => (a.builtin ? 'run by Jockey · ' : modelLabel(a.model) + ' · ') + (isAuto(a) ? 'automatic after ' + afterName(a) : a.builtin ? 'not started' : 'manual')

// "Starts after X" would loop when X (or what X waits for) starts after this agent.
function loops(a: Agent, target: string) {
  for (let cur = target, n = 0; cur && n <= agents.value.length; n++) {
    if (cur === a.id) return true
    cur = afterOf(agents.value.find((x) => x.id === cur)?.trigger ?? '')
  }
  return false
}
// Claude agents start by hand or after another Claude agent; Copilot after
// the agent that opens the PR (it reviews that PR), or never by itself.
const triggers = computed(() => {
  const a = A.value
  if (!a) return []
  if (a.builtin)
    return [
      { value: 'manual', label: 'Only when a review arrives on its own', disabled: false },
      ...claudeAgents.value.map((x) => ({ value: 'after:' + x.id, label: 'Automatically when ' + x.name + ' succeeds', disabled: false })),
    ]
  const out = [{ value: 'manual', label: 'Manually, with play', disabled: false }]
  for (const x of claudeAgents.value) {
    if (x.id === a.id) continue
    const loop = loops(a, x.id)
    out.push({ value: 'after:' + x.id, label: 'Automatically when ' + x.name + ' succeeds' + (loop ? ' (would loop)' : ''), disabled: loop })
  }
  return out
})

// A new agent is named first: its id (used by triggers and step names) comes
// from the name and never changes, so nothing that points at it breaks.
const adding = ref(false)
const newName = ref('')
const idFor = (name: string) => {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'agent'
  let id = base
  for (let i = 2; agents.value.some((a) => a.id === id); i++) id = `${base}-${i}`
  return id
}
function addAgent() {
  const s = jockey.settings
  const name = newName.value.trim()
  if (!s || !name) return
  const id = idFor(name)
  s.agents.push({
    id, name, command: `/jockey:${id} {task} -- {guidance}`, model: 'sonnet', trigger: 'manual', writes: id.toUpperCase() + '-{n}.md',
    revert: false, rerun: false, choose: false, builtin: false,
    ignoreRules: false, showDiff: false, fullDiff: false, sisters: false, allow: [], next: [], onFail: [], effort: 'xhigh',
    instructions: 'Describe what this agent reads, what it does and what it writes.',
  })
  selId.value = id
  adding.value = false
  newName.value = ''
  changed()
}
// Any Claude agent moves and goes; the first one starts every task. Copilot
// sits after the agent it follows.
const index = computed(() => claudeAgents.value.findIndex((a) => a.id === A.value?.id))
function move(delta: number) {
  const s = jockey.settings
  const a = A.value
  if (!s || !a || a.builtin) return
  const list = s.agents.filter((x) => !x.builtin)
  const i = list.findIndex((x) => x.id === a.id)
  const j = i + delta
  if (j < 0 || j >= list.length) return
  ;[list[i], list[j]] = [list[j], list[i]]
  s.agents = [...list, ...s.agents.filter((x) => x.builtin)] // jockey puts Copilot back after its agent
  changed()
}
function remove() {
  const s = jockey.settings
  if (!s || !A.value || A.value.builtin) return
  if (!confirmDelete.value) {
    confirmDelete.value = true
    return
  }
  const id = A.value.id
  s.agents = s.agents.filter((a) => a.id !== id)
  for (const a of s.agents) {
    if (afterOf(a.trigger) === id) a.trigger = 'manual' // nothing to wait for any more
    a.next = (a.next ?? []).filter((x) => x !== id)
    a.onFail = (a.onFail ?? []).filter((x) => x !== id)
  }
  selId.value = s.agents.find((a) => !a.builtin)?.id ?? ''
  confirmDelete.value = false
  changed()
}
// What Next step offers after an agent's step: two ordered lists of Claude
// agents (the first one is the highlighted button). Loops back are fine.
type ListKey = 'next' | 'onFail'
const addable = (k: ListKey) => claudeAgents.value.filter((x) => !(A.value?.[k] ?? []).includes(x.id)).map((x) => ({ value: x.id, label: x.name }))
const addTo = (k: ListKey, id: string) => A.value && set(k, [...(A.value[k] ?? []), id])
const dropFrom = (k: ListKey, id: string) => A.value && set(k, (A.value[k] ?? []).filter((x) => x !== id))
function pick(id: string) {
  selId.value = id
  confirmDelete.value = false
}

</script>

<template>
  <div class="intro">
    <h1>Agents</h1>
    <p>Each step of a task runs one agent: a Claude Code session started with the agent's command, model and instructions, in Claude Code's auto mode. The first agent starts every task, and the order below is the pipeline. Nothing about an agent is built into Jockey: commit, push and the PR are in the Push agent's instructions.</p>
  </div>

  <div class="pipeline">
    <template v-for="(a, i) in agents" :key="a.id">
      <span class="pp" :class="{ auto: isAuto(a) }"><Icon v-if="a.id === firstId" name="play" :size="10" />{{ a.name }}{{ isAuto(a) ? ' (auto)' : '' }}</span>
      <span v-if="i < agents.length - 1" class="muted" aria-hidden="true">→</span>
    </template>
  </div>

  <div class="split">
    <div class="list">
      <button v-for="a in agents" :key="a.id" class="list-btn" :class="{ on: a.id === A?.id }" @click="pick(a.id)">
        <span class="name">{{ a.name }}<span v-if="a.id === firstId" class="badge" title="Starts every task"><Icon name="play" :size="9" />first</span><span v-if="a.builtin" class="badge">built in</span></span>
        <span class="sub">{{ sub(a) }}</span>
      </button>
      <input v-if="adding" v-model="newName" v-focus class="input new-name" placeholder="Name, then Enter" @keydown.enter="addAgent" @blur="adding = false" />
      <button v-else class="add" @click="adding = true">+ Add agent</button>
      <span v-if="adding && newName.trim()" class="muted small new-id">id <span class="mono">{{ idFor(newName) }}</span></span>
    </div>

    <div v-if="A" class="editor">
      <div v-if="A.builtin" class="card">
        <div class="head"><b>Built in</b><span>Run by Jockey, because it works with GitHub.</span></div>
        <div class="body">
          <p class="special">
            It asks Copilot to review the PR, then waits for the review and the CI checks (checked every minute), and fails when there is something to fix. The PR tab shows both.
            When it passes, the task is done (green). It writes no report: the review and checks it keeps in {{ A.writes.replace('{n}', 'n') }} are for the steps that fix them.
          </p>
        </div>
      </div>
      <div v-else class="card">
        <div class="head"><b>Identity</b><span>ID <span class="mono">{{ A.id }}</span>, made from the name when the agent was created, used by triggers and step names.</span></div>
        <div class="body">
          <p v-if="A.id === firstId" class="first"><Icon name="play" :size="12" />First in the list: it starts every task and every sister task. Move another agent above it to change that.</p>
          <div class="grid2">
            <label class="field"><span>Name <Edited v-if="def" :on="edited('name')" @reset="reset('name')" /></span><input class="input" :value="A.name" @input="set('name', val($event))" /></label>
            <label class="field"><span>Writes artifact <Edited v-if="def" :on="edited('writes')" @reset="reset('writes')" /></span><input class="input mono" :value="A.writes" @input="set('writes', val($event))" /></label>
          </div>
          <label class="field"><span>Command sent to Claude Code <Edited v-if="def" :on="edited('command')" @reset="reset('command')" /></span><input class="input mono" :value="A.command" @input="set('command', val($event))" /></label>
        </div>
      </div>
      <div v-if="!A.builtin" class="card">
        <div class="head"><b>Model</b><span>Which Claude runs it, and how hard it thinks.</span></div>
        <div class="body">
          <div class="field">
            <span>Model <Edited v-if="def" :on="edited('model')" @reset="reset('model')" /></span>
            <div class="segs">
              <button v-for="[v, l] in models" :key="v" class="seg" :class="{ on: A.model === v }" @click="set('model', v)">{{ l }}</button>
            </div>
          </div>
          <div class="field">
            <span>Effort <Edited v-if="def" :on="edited('effort')" @reset="reset('effort')" /></span>
            <div class="segs">
              <button v-for="v in efforts" :key="v" class="seg" :class="{ on: (A.effort || 'xhigh') === v }" @click="set('effort', v)">{{ v }}</button>
            </div>
          </div>
        </div>
      </div>
      <div class="card">
        <div class="head"><b>Flow</b><span>When it starts, and what Next step offers after it.</span></div>
        <div class="body">
          <div class="field">
            <span>Starts <Edited v-if="def" :on="edited('trigger')" @reset="reset('trigger')" /></span>
            <Dropdown class="starts" wide :items="triggers" :value="A.trigger" @pick="set('trigger', $event)" />
          </div>
          <div v-for="[k, label] in ([['next', A.builtin ? 'When it passes, Next step offers' : 'After its step succeeds, Next step offers'], ['onFail', A.builtin ? 'When there is something to fix (and while it waits), Next step offers' : 'After its step fails, Next step offers']] as [ListKey, string][])" :key="k" class="field">
            <span>{{ label }} <Edited v-if="def" :on="edited(k)" @reset="reset(k)" /></span>
            <div class="offers">
              <span v-for="(id, i) in A[k] ?? []" :key="id" class="offer" :class="{ main: i === 0 }" :title="i === 0 ? 'The highlighted button' : ''">{{ nameOf(id) }}<button class="x" :aria-label="'Remove ' + nameOf(id)" @click="dropFrom(k, id)">×</button></span>
              <Dropdown v-if="addable(k).length" :items="addable(k)" @pick="addTo(k, $event)"><Icon name="plus" :size="11" />Add</Dropdown>
              <span v-if="k === 'onFail' && !(A[k] ?? []).length && !A.builtin" class="muted small">{{ A.name }} again</span>
            </div>
          </div>
        </div>
      </div>
      <div v-if="!A.builtin" class="card">
        <div class="head"><b>Its steps</b><span>What Jockey does around them.</span></div>
        <div class="body checks">
          <label class="cb"><input type="checkbox" :checked="A.revert" @change="set('revert', checked($event))" /><span class="ct"><span>Can be reverted <Edited v-if="def" :on="edited('revert')" @reset="reset('revert')" /></span><span class="hint">On its latest step, once all steps finished and none committed since: undoes it and the steps after it.</span></span></label>
          <label class="cb"><input type="checkbox" :checked="A.rerun" @change="set('rerun', checked($event))" /><span class="ct"><span>Can be rerun <Edited v-if="def" :on="edited('rerun')" @reset="reset('rerun')" /></span><span class="hint">On the latest step, once all steps finished: runs it again on the worktree as it is now.</span></span></label>
          <label class="cb"><input type="checkbox" :checked="A.choose" @change="set('choose', checked($event))" /><span class="ct"><span>Asks you to choose <Edited v-if="def" :on="edited('choose')" @reset="reset('choose')" /></span><span class="hint">When its artifact has an Options section, Next step asks you to name the option to take in the guidance.</span></span></label>
          <label class="cb"><input type="checkbox" :checked="A.showDiff" @change="set('showDiff', checked($event))" /><span class="ct"><span>Makes changes <Edited v-if="def" :on="edited('showDiff')" @reset="reset('showDiff')" /></span><span class="hint">Its steps are listed in the diff pop-up.</span></span></label>
          <label class="cb"><input type="checkbox" :checked="A.fullDiff" @change="set('fullDiff', checked($event))" /><span class="ct"><span>Sees all changes <Edited v-if="def" :on="edited('fullDiff')" @reset="reset('fullDiff')" /></span><span class="hint">Its Changes are the whole work's, sister tasks included, not one commit's.</span></span></label>
          <label class="cb"><input type="checkbox" :checked="A.sisters" @change="set('sisters', checked($event))" /><span class="ct"><span>Can create sister tasks <Edited v-if="def" :on="edited('sisters')" @reset="reset('sisters')" /></span><span class="hint">Offers sister tasks for other repositories.</span></span></label>
          <label class="cb"><input type="checkbox" :checked="A.ignoreRules" @change="set('ignoreRules', checked($event))" /><span class="ct"><span>Ignores the common rules <Edited v-if="def" :on="edited('ignoreRules')" @reset="reset('ignoreRules')" /></span><span class="hint">Leaves out the Rules of Settings › Context.</span></span></label>
        </div>
      </div>
      <div v-if="!A.builtin" class="card">
        <div class="head"><b>Instructions</b><span>What it reads, does and writes. Placeholders: {{ '{task} {guidance} {n} {sha} {issue} {base}' }}</span></div>
        <div class="body">
          <label class="field"
            ><span>Runs without asking (one Claude Code permission rule per line) <Edited v-if="def" :on="edited('allow')" @reset="reset('allow')" /></span>
            <textarea class="area mono" rows="2" placeholder="Bash(make test-path:*)" :value="(A.allow ?? []).join('\n')" @input="set('allow', val($event).split('\n'))"></textarea>
            <span class="hint">Tools and commands this agent may use without a permission prompt. Your rules still apply: only list what they allow.</span>
          </label>
          <label class="field"><span>Instructions (the agent's skill) <Edited v-if="def" :on="edited('instructions')" @reset="reset('instructions')" /></span><textarea class="area mono" rows="9" :value="A.instructions" @input="set('instructions', val($event))"></textarea></label>
          <ContextPreview :agent="A" />
        </div>
      </div>
      <div v-if="!A.builtin" class="actions">
        <span class="grow"></span>
        <button class="btn ghost" :disabled="index <= 0" @click="move(-1)">Move up</button>
        <button class="btn ghost" :disabled="index === claudeAgents.length - 1" @click="move(1)">Move down</button>
        <button class="btn" :class="confirmDelete ? 'danger' : 'ghost'" @click="remove">{{ confirmDelete ? 'Remove ' + A.name + '?' : 'Remove' }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
  .pipeline {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    padding: 10px 14px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--surface) 45%, transparent);
  }
  .pp {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 10px;
    border-radius: 12px;
    font-size: var(--fs-12-5);
    background: var(--surface);
  }
  .pp.auto {
    background: var(--sel);
  }
  .grow {
    flex: 1;
  }
  .small {
    font-size: var(--fs-12);
  }
  .split {
    display: flex;
    gap: 18px;
    flex-wrap: wrap;
    align-items: flex-start;
  }
  .list {
    flex: 1 1 200px;
    max-width: 230px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .name {
    font-weight: 500;
  }
  .add {
    margin-top: 6px;
    height: 28px;
    border-radius: 8px;
    border: 0;
    background: transparent;
    color: var(--muted);
  }
  .editor {
    flex: 999 1 420px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
  }
  .grid2 {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .segs {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }
  .checks {
    gap: 10px;
    font-size: var(--fs-13);
  }
  .cb {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    cursor: pointer;
  }
  .cb input {
    margin-top: 2px;
  }
  .ct {
    display: flex;
    flex-direction: column;
  }
  .actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .starts {
    width: 100%;
    max-width: 340px;
  }
  /* a filled select, like the text fields */
  .starts :deep(.chip) {
    height: 30px;
    padding: 0 10px;
    border: 0;
    border-radius: 8px;
    background: var(--surface);
    font-size: var(--fs-13);
  }
  .new-name {
    margin-top: 6px;
    height: 28px;
  }
  .new-id {
    padding: 2px 4px;
  }
  .badge {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    margin-left: 6px;
    padding: 0 6px;
    border-radius: 8px;
    background: var(--surface);
    color: var(--muted);
    font-size: var(--fs-10-5);
    font-weight: 400;
    vertical-align: 1px;
  }
  .first {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    font-size: var(--fs-12-5);
    color: var(--muted);
  }
  .hint {
    font-size: var(--fs-12);
    line-height: 1.45;
    color: var(--muted);
  }
  .special {
    margin: 0;
    font-size: var(--fs-12-5);
    line-height: 1.5;
    color: var(--muted);
  }
  .offers {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }
  .offer {
    display: flex;
    align-items: center;
    gap: 2px;
    height: 24px;
    padding: 0 2px 0 9px;
    border-radius: 6px;
    background: var(--surface);
    font-size: var(--fs-12-5);
  }
  .offer.main {
    background: var(--sel);
    color: var(--accent);
  }
  .offers :deep(.chip) {
    border: 0;
    background: transparent;
    color: var(--muted);
  }
  .offer .x {
    border: 0;
    background: none;
    color: var(--muted);
    padding: 0 4px;
  }
</style>
