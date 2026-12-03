<script setup lang="ts">
// New task (⌘N): a project, then an issue, a description, or both. A picked
// issue shows in full (description, comments, images) before the task starts.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { api, errorText } from '../../lib/api'
import { jockey } from '../../lib/state'
import { isMac } from '../../lib/keymap'
import Icon from '../ui/Icon.vue'
import Dropdown from '../ui/Dropdown.vue'
import ArtifactView from '../ArtifactView.vue'
import type { Artifact, Issue } from '../../lib/types'

// jockey.previewNew pre-fills the preview's artboards 4 to 6 in the browser mock.
const presets: Record<string, { p: string; i: string; d: string }> = {
  issue: { p: 'core', i: '1190', d: '' },
  both: { p: 'core', i: '1190', d: 'Start with the API flag only; the app change is a separate task.' },
  local: { p: 'rider', i: '', d: 'Add haptic feedback when a ride starts and ends.' },
}
const pre = presets[jockey.previewNew]

const project = ref(pre?.p ?? jockey.selTask?.project ?? jockey.projects[0]?.id ?? '')
const issue = ref(pre?.i ?? '')
// The repository of the picked issue when it is not the project's issues repository.
const issueRepo = ref('')
// What the API takes: a number, or owner/name#number for another repository.
const issueRef = computed(() => (issueRepo.value ? `${issueRepo.value}#${issue.value.trim()}` : issue.value.trim()))
const desc = ref(pre?.d ?? '')
const files = ref<string[]>([])
const issueTitle = ref('')
const titleError = ref('')
const busy = ref(false)
const error = ref('')
const issueInput = ref<HTMLInputElement>()
// The field has the focus from the start, but its list stays shut: the issues
// load quietly until a click or a key asks for them.
let quiet = false
onMounted(() => {
  quiet = true
  issueInput.value?.focus()
  quiet = false
  if (pre?.i) void fetchTitle()
})
function onFocus() {
  if (!quiet) openMenu()
}

// The picked issue in full, as Claude will read it (ISSUE.md).
const preview = ref<Artifact | null>(null)
const previewError = ref('')
const previewOpen = ref(true)
let pseq = 0
async function loadPreview() {
  const want = ++pseq
  preview.value = null
  previewError.value = ''
  if (!nIssue.value || !issuesRepo.value) return
  try {
    const a = await api.IssuePreview(project.value, issueRef.value)
    if (want === pseq) preview.value = a
  } catch (e) {
    if (want === pseq) previewError.value = errorText(e)
  }
}
// The title already shows on the issue line: the preview starts at the description.
const previewArt = computed(() => preview.value && { ...preview.value, body: preview.value.body.replace(/^\s*# .*\n+/, '') })
const front = (k: string) => preview.value?.front?.find((f) => f.k === k)?.v ?? ''
const comments = computed(() => (preview.value?.body.split('\n## Comments\n')[1]?.match(/^### /gm) ?? []).length)
const previewMeta = computed(() =>
  [front('author') && 'by ' + front('author'), front('created'), front('labels'), comments.value ? `${comments.value} comment${comments.value > 1 ? 's' : ''}` : 'no comments'].filter(Boolean).join(' · '),
)

const p = computed(() => jockey.project(project.value))
const nIssue = computed(() => issue.value.trim())
const nDesc = computed(() => desc.value.trim())
const mode = computed(() => (nIssue.value && nDesc.value ? 'both' : nIssue.value ? 'issue' : nDesc.value ? 'local' : 'none'))
// The branch: the prefix from Settings, then words from the issue title or
// the description, until the user edits it.
const prefix = computed(() => jockey.settings?.config.branchPrefix ?? 'ar-')
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean).slice(0, 7).join('-')
const branchEdited = ref(false)
const branchInput = ref('')
const suggested = computed(() => prefix.value + (words(issueTitle.value) || words(nDesc.value) || nIssue.value || 'task'))
const branch = computed({
  get: () => (branchEdited.value ? branchInput.value : suggested.value),
  set: (v: string) => {
    branchEdited.value = true
    branchInput.value = v.replace(/\s+/g, '-')
  },
})
const branchOk = computed(() => branch.value.startsWith(prefix.value) && branch.value.length > prefix.value.length && /^[A-Za-z0-9._/-]+$/.test(branch.value))

// One quiet line in the footer says what Claude will start from.
const hint = computed(
  () =>
    ({
      issue: `Claude plans from issue ${issueRepo.value}#${nIssue.value}`,
      both: `Claude plans from issue ${issueRepo.value}#${nIssue.value} and your instructions`,
      local: 'LOCAL task: Claude works from your instructions',
      none: 'Pick an issue, describe the task, or both',
    })[mode.value],
)
const keys = isMac() ? '⌘⏎' : 'Ctrl+⏎'
const first = computed(() => jockey.settings?.agents.find((a) => !a.builtin)?.name ?? 'Plan')
const valid = computed(() => mode.value !== 'none' && !!p.value && !busy.value && branchOk.value)

async function fetchTitle() {
  if (!nIssue.value || !issuesRepo.value) return
  if (!preview.value) void loadPreview()
  const want = nIssue.value
  try {
    const t = await api.IssueTitle(project.value, issueRef.value)
    if (want === nIssue.value) issueTitle.value = t
  } catch (e) {
    if (want === nIssue.value) titleError.value = errorText(e)
  }
}

// Where the project's issues live: the common issues repository when it uses it.
const issuesRepo = computed(() => (p.value?.commonIssues && jockey.settings?.config.issuesRepo) || p.value?.repo || '')
// The open issues of the project, yours first: the Issue field searches them.
const openIssues = ref<Issue[] | null>(null)
const openError = ref('')
let oseq = 0
watch(
  project,
  async (id) => {
    const want = ++oseq
    openIssues.value = null
    openError.value = ''
    if (!issuesRepo.value) return
    try {
      const is = await api.OpenIssues(id)
      if (want === oseq) openIssues.value = is
    } catch (e) {
      if (want === oseq) (openError.value = errorText(e)), (openIssues.value = [])
    }
  },
  { immediate: true },
)
// The issue's Priority field, coloured with the status colours of the theme.
const priorityClass: Record<string, string> = { urgent: 's-failed', high: 's-waiting', medium: 's-running', low: 's-idle' }
const hasTask = (n: number) => jockey.tasks.some((t) => t.project === project.value && t.issue === String(n))
const shortRepo = (r: string) => r.split('/').pop() ?? r
// Issues of another repository than the issues repository are labelled with it.
const otherRepo = (is: Issue) => (is.repo && is.repo !== issuesRepo.value ? is.repo : '')
// "3d", "2w": how long ago the issue changed.
function age(iso?: string) {
  const t = iso ? Date.parse(iso) : NaN
  if (isNaN(t)) return ''
  const m = Math.max(0, Math.round((Date.now() - t) / 60000))
  if (m < 60) return `${m}m`
  if (m < 1440) return `${Math.floor(m / 60)}h`
  const d = Math.floor(m / 1440)
  return d < 14 ? `${d}d` : d < 60 ? `${Math.floor(d / 7)}w` : `${Math.floor(d / 30)}mo`
}

// The search field: words match the number, title and labels; a number, an
// issue URL or owner/name#number can be used as it is.
const q = ref('')
const menuOpen = ref(false)
const hi = ref(0)
const combo = ref<HTMLElement>()
const NUMBER = /^(?:(?:https:\/\/github\.com\/)?([\w.-]+\/[\w.-]+)(?:#|\/issues\/))?#?(\d+)\s*$/
const typed = computed(() => {
  const m = q.value.trim().match(NUMBER)
  return m ? { repo: m[1] && m[1] !== issuesRepo.value ? m[1] : '', num: m[2] } : null
})
interface Row {
  key: string
  issue?: Issue
  use?: { repo: string; num: string }
}
const matches = computed(() => {
  const t = q.value.trim().toLowerCase().replace(/^#/, '')
  return (openIssues.value ?? []).filter((is) => !t || `${is.number} ${is.title} ${(is.labels ?? []).join(' ')}`.toLowerCase().includes(t))
})
const rows = computed<Row[]>(() => {
  const r: Row[] = []
  const t = typed.value
  if (t && !matches.value.some((is) => String(is.number) === t.num && otherRepo(is) === t.repo)) r.push({ key: 'use', use: t })
  for (const is of matches.value) r.push({ key: `${is.repo}#${is.number}`, issue: is })
  return r
})
// Group titles in the list, when some of the issues are yours.
const anyMine = computed(() => rows.value.some((r) => r.issue?.mine))
function groupOf(i: number) {
  if (!anyMine.value) return ''
  const mine = !!rows.value[i].issue?.mine
  if (!rows.value[i].issue) return ''
  const prev = rows.value[i - 1]?.issue
  if (mine && (!prev || !prev.mine) && i === rows.value.findIndex((r) => r.issue?.mine)) return 'Assigned to you'
  if (!mine && (!prev || prev.mine)) return 'Open issues'
  return ''
}
const disabledRow = (r: Row) => !!r.issue && hasTask(r.issue.number)
const none = computed(() => (openIssues.value === null ? (issuesRepo.value ? 'Loading…' : 'The project has no GitHub repo') : openError.value ? 'Could not load: ' + openError.value : 'No open issue matches'))
// The highlighted row starts on the first one that can be picked.
watch(rows, () => (hi.value = Math.max(0, rows.value.findIndex((r) => !disabledRow(r)))), { immediate: true })

function openMenu() {
  menuOpen.value = true
}
function closeMenu() {
  menuOpen.value = false
}
function resetIssue() {
  issueTitle.value = ''
  titleError.value = ''
  pseq++
  preview.value = null
  previewError.value = ''
}
function useNumber(repo: string, num: string) {
  issue.value = num
  issueRepo.value = repo
  q.value = ''
  resetIssue()
  closeMenu()
  void fetchTitle()
}
function pickRow(r: Row) {
  if (r.use) return useNumber(r.use.repo, r.use.num)
  const is = r.issue!
  if (hasTask(is.number)) return
  issue.value = String(is.number)
  issueRepo.value = otherRepo(is)
  q.value = ''
  resetIssue()
  issueTitle.value = is.title
  closeMenu()
  void loadPreview()
}
// A number typed and left as it is counts as picked.
function commitTyped() {
  if (!issue.value && typed.value) useNumber(typed.value.repo, typed.value.num)
}
async function clearIssue() {
  issue.value = ''
  issueRepo.value = ''
  q.value = ''
  resetIssue()
  await nextTick()
  issueInput.value?.focus()
  openMenu()
}
function comboKey(e: KeyboardEvent) {
  const mod = isMac() ? e.metaKey : e.ctrlKey
  if (e.key === 'Escape') {
    // Escape closes an open list and stops there; a closed one lets it reach the dialog.
    if (!menuOpen.value) return
    e.stopPropagation()
    e.preventDefault()
    closeMenu()
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    if (!menuOpen.value) return openMenu()
    const n = rows.value.length
    if (n) hi.value = (hi.value + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
    void nextTick(() => combo.value?.querySelector('.row.hi')?.scrollIntoView({ block: 'nearest' }))
  } else if (e.key === 'Enter' && !mod && menuOpen.value && rows.value[hi.value]) {
    e.preventDefault()
    pickRow(rows.value[hi.value])
  } else if (e.key === 'Tab') closeMenu()
}
const outside = (e: PointerEvent) => combo.value && !combo.value.contains(e.target as Node) && closeMenu()
onMounted(() => window.addEventListener('pointerdown', outside, true))
onBeforeUnmount(() => window.removeEventListener('pointerdown', outside, true))

// Files attached to the task: jockey copies them to the run folder and TASK.md lists them.
const baseName = (f: string) => f.split(/[\\/]/).pop() ?? f
async function addFiles() {
  const picked = await jockey.attempt('Could not open the file picker', () => api.ChooseFiles('Attach files to the task'))
  for (const f of picked ?? []) if (!files.value.includes(f)) files.value.push(f)
}

// The project, picked in the header; its last item adds one.
const ADD = '\u0000add'
const projectItems = computed(() => [...jockey.projects.map((pr) => ({ value: pr.id, label: pr.name, title: pr.path })), { value: ADD, label: 'Add project…', title: 'Add a git repository' }])
const onProject = (v: string) => (v === ADD ? void addProject() : pickProject(v))

// Adds a project without leaving the pop-up, then selects it.
async function addProject() {
  const pr = await jockey.attempt('Could not add the project', () => api.AddProject())
  if (!pr) return
  pickProject(pr.id)
}

function pickProject(id: string) {
  project.value = id
  issueRepo.value = ''
  q.value = ''
  issueTitle.value = ''
  preview.value = null
  titleError.value = ''
  void fetchTitle()
}

async function create() {
  commitTyped()
  if (!valid.value) return
  busy.value = true
  error.value = ''
  try {
    const t = await api.CreateTask(project.value, issueRef.value, nDesc.value, branch.value, true, files.value)
    jockey.overlay = 'none'
    // The task:changed event may arrive after the call returns.
    if (!jockey.task(t.id)) jockey.tasks.push(t)
    jockey.pickTask(t.id)
  } catch (e) {
    error.value = errorText(e)
  } finally {
    busy.value = false
  }
}

function key(e: KeyboardEvent) {
  const mod = isMac() ? e.metaKey : e.ctrlKey
  if (e.key === 'Enter' && mod) {
    e.preventDefault()
    void create()
  }
}
</script>

<template>
  <button class="scrim dim" aria-label="Cancel new task" @click="jockey.overlay = 'none'"></button>
  <div class="box popup pop pop-small" role="dialog" aria-label="New task" tabindex="-1" @keydown="key">
    <div class="head">
      <Icon name="plus" :size="16" class="hico" />
      <span class="title">New task</span>
      <Dropdown class="proj" :items="projectItems" :value="project" placeholder="Pick a project" title="The project to work in" @pick="onProject" />
      <span class="grow"></span>
      <button class="pop-x" aria-label="Close" @click="jockey.overlay = 'none'"><Icon name="close" :size="14" /></button>
    </div>
    <div class="body">
      <div class="sec iss">
        <label for="nfissue" class="lbl">Issue</label>
        <div class="issue-line">
          <span v-if="nIssue" class="picked">
            <b class="pn">{{ issueRepo ? shortRepo(issueRepo) : '' }}#{{ nIssue }}</b>
            <span v-if="titleError" class="pt err" :title="titleError">{{ titleError }}</span>
            <span v-else class="pt" :title="issueTitle">{{ issueTitle }}</span>
            <button class="px" aria-label="Pick another issue" title="Pick another issue" @click="clearIssue"><Icon name="close" :size="12" /></button>
          </span>
          <div v-else ref="combo" class="combo">
            <input
              id="nfissue"
              ref="issueInput"
              v-model="q"
              class="input"
              role="combobox"
              aria-autocomplete="list"
              :aria-expanded="menuOpen"
              :data-own-escape="menuOpen ? '' : undefined"
              :placeholder="issuesRepo ? 'Search the open issues, or type a number' : 'Issue number (the project has no GitHub repo)'"
              autocomplete="off"
              spellcheck="false"
              @focus="onFocus"
              @click="openMenu"
              @input="openMenu"
              @blur="commitTyped"
              @keydown="comboKey"
            />
            <span v-if="menuOpen" class="menu popup" role="listbox" @mousedown.prevent>
              <template v-for="(r, i) in rows" :key="r.key">
                <span v-if="groupOf(i)" class="g">{{ groupOf(i) }}</span>
                <button v-if="r.use" type="button" class="row" :class="{ hi: i === hi }" role="option" :aria-selected="i === hi" @click="pickRow(r)" @mousemove="hi = i">
                  <span class="n">{{ r.use.repo ? shortRepo(r.use.repo) : '' }}#{{ r.use.num }}</span>
                  <span class="t">Use this issue number</span>
                </button>
                <button v-else type="button" class="row" :class="{ hi: i === hi }" role="option" :aria-selected="i === hi" :disabled="disabledRow(r)" :title="disabledRow(r) ? 'The project already has a task for this issue' : r.issue!.title" @click="pickRow(r)" @mousemove="hi = i">
                  <span class="n">{{ otherRepo(r.issue!) ? shortRepo(r.issue!.repo) : '' }}#{{ r.issue!.number }}</span>
                  <span v-if="r.issue!.priority" :class="['tag', priorityClass[r.issue!.priority.toLowerCase()] ?? 's-idle']">{{ r.issue!.priority }}</span>
                  <span class="t">{{ r.issue!.title }}</span>
                  <span v-if="disabledRow(r)" class="lb">has a task</span>
                  <span v-else-if="r.issue!.labels?.length" class="lb">{{ r.issue!.labels[0] }}</span>
                  <span class="age">{{ age(r.issue!.updated) }}</span>
                </button>
              </template>
              <span v-if="!rows.length" class="none">{{ none }}</span>
            </span>
          </div>
        </div>
        <div v-if="nIssue && (preview || previewError)" class="issue-view">
          <button class="iv-head" :aria-expanded="previewOpen" @click="previewOpen = !previewOpen">
            <Icon :name="previewOpen ? 'chevron' : 'chevron-right'" :size="12" />
            <span class="iv-meta">{{ previewError ? 'Could not load the issue' : previewMeta }}</span>
          </button>
          <div v-if="previewOpen" class="iv-body">
            <p v-if="previewError" class="err">{{ previewError }}</p>
            <ArtifactView v-else-if="previewArt" :art="previewArt" task="" :zoom="1" />
          </div>
        </div>
      </div>
      <div class="sec grow">
        <label for="nfdesc" class="lbl">Description</label>
        <textarea id="nfdesc" v-model="desc" class="area" rows="5" aria-label="Instructions" :placeholder="nIssue ? 'Anything to add on top of the issue? (optional)' : 'What should Claude do?'"></textarea>
        <div v-if="files.length" class="files">
          <span v-for="f in files" :key="f" class="file" :title="f">
            <Icon name="file" :size="12" />{{ baseName(f) }}
            <button class="fx" :aria-label="`Remove ${baseName(f)}`" @click="files = files.filter((x) => x !== f)"><Icon name="close" :size="11" /></button>
          </span>
        </div>
      </div>
      <div class="sec">
        <label for="nfbranch" class="lbl">Branch</label>
        <div class="details">
          <label class="branch" :class="{ bad: mode !== 'none' && !branchOk }" :title="`Starts with ${prefix}`">
            <Icon name="branch" :size="13" />
            <input id="nfbranch" v-model="branch" aria-label="Branch" autocomplete="off" spellcheck="false" :style="{ width: branch.length + 1 + 'ch' }" />
          </label>
          <span class="grow"></span>
          <button class="btn ghost quiet" title="Attach files" @click="addFiles"><Icon name="plus" :size="13" />Attach files</button>
        </div>
      </div>
    </div>
    <p v-if="mode !== 'none' && !branchOk" class="err line">The branch starts with {{ prefix }}, then names the task: letters, digits, . _ / -</p>
    <p v-if="error" class="err line">{{ error }}</p>
    <div class="foot">
      <span class="hint" :class="{ local: mode === 'local' }">{{ hint }}</span>
      <span class="grow"></span>
      <button class="btn ghost" @click="jockey.overlay = 'none'">Cancel</button>
      <button class="btn primary" :disabled="!valid && !typed" :title="keys" @click="create()">Create and run {{ first }}<span class="keys">{{ keys }}</span></button>
    </div>
  </div>
</template>

<style scoped>
  .box {
    outline: none;
    /* the same size as the Todos pop-up: down to as far above the bottom as it starts from the top, no further than 960px */
    height: min(960px, calc(100vh - 64px - 64px));
  }
  /* One rule, under the title; the sections below are not ruled. */
  .head {
    flex: none;
    display: flex;
    align-items: center;
    gap: 10px;
    height: 52px;
    padding: 0 10px 0 20px;
    border-bottom: 1px solid var(--border);
  }
  .hico {
    flex: none;
  }
  .title {
    font-size: var(--fs-16);
    font-weight: 600;
  }
  .proj :deep(.chip:hover:not(:disabled)),
  .proj :deep(.chip.on) {
    background: var(--chip-hover);
  }
  .proj :deep(.chip) {
    border-color: transparent;
    background: var(--chip);
    padding: 0 6px 0 8px;
    font-weight: 500;
  }
  .grow {
    flex: 1;
  }
  .body {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-height: 0;
    padding: 6px 0;
  }
  .sec {
    flex: none;
    display: flex;
    flex-direction: column;
    min-height: 0;
    padding: 10px 20px;
  }
  .sec.grow {
    flex: 1;
    min-height: 146px; /* the label and the textarea's 96px: the issue above shrinks first */
  }
  /* The issue section gives way to the instructions: a long issue scrolls inside its own box. */
  .sec.iss {
    flex: 0 1 auto;
  }
  .lbl {
    flex: none;
    margin-bottom: 8px;
    color: var(--muted);
    font-size: var(--fs-11-5);
    font-weight: 500;
  }
  .issue-line {
    flex: none;
    display: flex;
    align-items: center;
    min-width: 0;
    min-height: 30px;
  }
  .combo {
    position: relative;
    flex: 1;
    display: flex;
    min-width: 0;
  }
  .combo .input {
    flex: 1;
    width: 100%;
  }
  .picked {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 10px;
    height: 30px;
    padding: 0 4px 0 10px;
    border-radius: 8px;
    background: var(--surface);
    font-size: var(--fs-13);
  }
  .pn {
    flex: none;
    color: var(--accent);
    font-family: var(--mono);
    font-weight: 500;
  }
  .pt {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .pt.err {
    font-size: var(--fs-12-5);
  }
  .px {
    flex: none;
    display: grid;
    place-items: center;
    width: 24px;
    height: 22px;
    padding: 0;
    border: 0;
    border-radius: 4px;
    background: none;
    color: var(--muted);
  }
  .px:hover {
    background: var(--hover);
    color: var(--text);
  }
  /* The list of issues, in the look of the other dropdown menus. */
  .menu {
    position: absolute;
    z-index: 30;
    top: calc(100% + 4px);
    left: 0;
    right: 0;
    max-height: 280px;
    overflow: auto;
    padding: 6px;
    display: flex;
    flex-direction: column;
  }
  .g {
    flex: none;
    padding: 6px 10px 2px;
    color: var(--faint);
    font-size: var(--fs-10-5);
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .row {
    flex: none;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 10px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--text);
    text-align: left;
    font-size: var(--fs-12-5);
  }
  .row.hi:not(:disabled) {
    background: var(--hover);
  }
  .row:disabled {
    opacity: 0.55;
  }
  .row .n {
    flex: none;
    min-width: 48px;
    color: var(--muted);
    font-family: var(--mono);
    font-size: var(--fs-12);
  }
  .row .t {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .row .tag {
    flex: none;
    padding: 0 6px;
    border-radius: 4px;
    font-size: var(--fs-11);
    font-weight: 600;
    line-height: 17px;
  }
  .row .lb {
    flex: none;
    padding: 1px 7px;
    border-radius: 8px;
    background: var(--surface);
    color: var(--muted);
    font-size: var(--fs-11);
  }
  .row .age {
    flex: none;
    width: 26px;
    color: var(--faint);
    font-size: var(--fs-11);
    text-align: right;
  }
  .none {
    padding: 8px 10px;
    color: var(--muted);
    font-size: var(--fs-12-5);
  }
  /* The issue takes what it needs; the instructions keep the rest. */
  .issue-view {
    flex: 0 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    margin-left: -4px;
  }
  .iv-head {
    flex: none;
    display: flex;
    align-items: center;
    gap: 6px;
    height: 22px;
    padding: 0 4px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--muted);
    font-size: var(--fs-12);
    text-align: left;
  }
  .iv-head:hover {
    color: var(--text);
  }
  .iv-meta {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .iv-body {
    min-height: 0;
    overflow: auto;
    margin: 4px 0 4px 10px;
    padding: 0 10px 0 12px;
    border-left: 2px solid var(--border);
  }
  .iv-body :deep(.md) {
    font-size: var(--fs-12-5);
  }
  /* ISSUE.md's sections (Comments, each author): plain bold lines */
  .iv-body :deep(h1),
  .iv-body :deep(h2),
  .iv-body :deep(h3),
  .iv-body :deep(h4) {
    margin: 12px 0 4px;
    padding: 0;
    border: 0;
    font-size: var(--fs-12-5);
  }
  .iv-body :deep(h2) {
    color: var(--muted);
  }
  .iv-body :deep(img) {
    max-width: 100%;
    height: auto;
    border-radius: 4px;
  }
  textarea {
    flex: 1 1 96px;
    min-height: 96px;
    resize: none;
    font-size: var(--fs-13);
  }
  textarea::placeholder {
    color: var(--faint);
  }
  .files {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 8px;
  }
  .file {
    display: flex;
    align-items: center;
    gap: 5px;
    height: 24px;
    padding: 0 2px 0 7px;
    border-radius: 5px;
    background: var(--surface);
    color: var(--muted);
    font-size: var(--fs-12);
  }
  .fx {
    display: flex;
    padding: 3px;
    border: 0;
    border-radius: 4px;
    background: none;
    color: var(--muted);
  }
  .fx:hover {
    background: var(--hover);
    color: var(--text);
  }
  .details {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .quiet {
    padding: 0 8px;
    color: var(--muted);
    font-size: var(--fs-12-5);
  }
  .quiet:hover {
    color: var(--text);
  }
  .branch {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    max-width: 60%;
    height: 26px;
    padding: 0 8px;
    border-radius: 6px;
    color: var(--muted);
  }
  .branch:hover,
  .branch:focus-within {
    background: var(--hover);
  }
  .branch.bad {
    color: var(--approval);
  }
  .branch input {
    flex: 0 1 auto;
    min-width: 8ch;
    padding: 0;
    border: 0;
    outline: none;
    background: transparent;
    color: var(--text);
    font-family: var(--mono);
    font-size: var(--fs-12);
  }
  .err {
    margin: 0;
    font-size: var(--fs-12);
    color: var(--approval);
  }
  .err.line {
    flex: none;
    padding: 0 20px 6px;
  }
  .foot {
    flex: none;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 10px 16px 14px 20px;
  }
  .hint {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--fs-12);
    color: var(--muted);
  }
  .hint.local {
    color: var(--toggle-text);
  }
  .keys {
    margin-left: 4px;
    opacity: 0.7;
    font-size: var(--fs-11-5);
  }
</style>
