<script setup lang="ts">
// A step's Claude Code session as a chat (Settings > Appearance > Session
// view), after Zed's agent panel (its thread view: spacing, cards, folding
// and controls follow Zed's source): the conversation read from Claude Code's
// transcript, and a message editor that types into the same session as the
// terminal.
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { api, errorText } from '../lib/api'
import { jockey, resumeCommand } from '../lib/state'
import { render, renderInline } from '../lib/markdown'
import { backgroundTasks, entries, toolView, diffStat, questions, todos, response, rawInput, commands, terminalCommand, commandFailure, commandLabel, leadIn, runLabel, type Entry, type ToolCall } from '../lib/chat'
import type { ChatItem, SessionStatus, Skill, Step } from '../lib/types'
import Icon from './ui/Icon.vue'
import Diff from './Diff.vue'
import Working from './ui/Working.vue'
import MessageCard from './MessageCard.vue'
import MessagePicker, { type Mark } from './MessagePicker.vue'

const props = defineProps<{ step: Step }>()
const task = computed(() => jockey.task(props.step.taskId))

// ---- the conversation, followed while the session runs ----
const items = ref<ChatItem[]>([])
const status = ref<SessionStatus | null>(null)
const skills = ref<Skill[]>([]) // the session's, for "/" (its transcript lists them once)
const found = ref(true)
const loaded = ref(false)
// The folder Claude Code asks to trust, before it starts (its first run in a new worktree).
const trust = ref('')
const suggestion = ref('') // what Claude Code suggests typing next
let offset = 0
let timer: ReturnType<typeof setTimeout> | undefined
let seq = 0
const thread = ref<HTMLDivElement>()
const open = ref<Record<string, boolean>>({}) // tool cards opened or closed by a click
const gopen = ref<Record<string, boolean>>({}) // groups of commands opened or closed by a click

async function load(id: string, mine: number) {
  try {
    const c = await api.StepChat(id, offset)
    if (mine !== seq) return
    const stick = atBottom()
    if (c.reset) items.value = []
    if (c.items.length) items.value.push(...c.items)
    offset = c.offset
    found.value = c.found
    trust.value = c.trust || ''
    suggestion.value = c.suggestion || ''
    if (c.title) jockey.chatTitles[id] = c.title
    if (c.skills?.length) skills.value = c.skills
    // The statusline's report wins; from the transcript, keep what was read before.
    const st = c.status
    status.value = c.live || !status.value ? st : { ...st, model: st.model || status.value.model, effort: st.effort || status.value.effort, contextUsed: st.contextUsed || status.value.contextUsed }
    if (!loaded.value || stick) scrollDown(!loaded.value)
    loaded.value = true
  } catch {
    /* the next poll retries */
  }
  if (mine === seq) timer = setTimeout(() => load(id, mine), props.step.live ? 700 : 2500)
}
function start(id: string) {
  clearTimeout(timer)
  seq++
  items.value = []
  status.value = null
  offset = 0
  loaded.value = false
  trust.value = ''
  suggestion.value = ''
  open.value = {}
  gopen.value = {}
  void load(id, seq)
}
watch(() => props.step.id, start, { immediate: true })
onBeforeUnmount(() => {
  clearTimeout(timer)
  seq++
})

function atBottom() {
  const el = thread.value
  return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 48
}
function scrollDown(now = false) {
  void nextTick(() => thread.value?.scrollTo({ top: thread.value.scrollHeight, behavior: now ? 'auto' : 'smooth' }))
}

const list = computed(() => entries(items.value))
// What the user sent, for the picker in the thread's corner.
const marks = computed<Mark[]>(() =>
  list.value.flatMap((e) =>
    e.kind === 'item' && (e.item.kind === 'user' || e.item.kind === 'command' || e.item.kind === 'bash')
      ? [{ turn: e.turn, text: e.item.kind === 'bash' ? '! ' + e.item.text : e.item.text, command: e.item.kind === 'command' ? e.item.tool : '', at: e.item.at ?? '' }]
      : [],
  ),
)
const html = (text: string) => render(text, { task: props.step.taskId, dark: jockey.dark })
// Claude's answers: the TLDR and ELI5 paragraphs are set apart
const answer = (text: string) => render(text, { task: props.step.taskId, dark: jockey.dark, lead: true })
const view = (t: ToolCall) => toolView(t.call, task.value?.worktree ?? '', task.value?.runDir ?? '')

// Three or more calls in a row (reads, thinking, edits, commands) fold into one
// line saying what Claude did (the sentence it wrote before them, else their first actions); the one that is still running starts unfolded.
// A tool that waits for an answer or approval is never folded.
type Row = (Entry & { grouped?: boolean }) | { kind: 'group'; id: string; summary: string; open: boolean; failed: boolean; live: boolean }
const groupable = (e: Entry) => (e.kind === 'tool' && !confirming(e.tool) && view(e.tool).body !== 'question' && !messageOf(e.tool)) || (e.kind === 'item' && e.item.kind === 'thinking')
// A message for another task of the family: a file Claude writes in its run
// folder's messages folder. It shows as a card where it was written.
function messageOf(t: ToolCall): string {
  const path = t.call.tool === 'Write' ? String(t.call.input?.file_path ?? '') : ''
  return /\/messages\/[^/]+\.md$/i.test(path) ? path : ''
}
// What a folded run says when Claude wrote no lead-in: its first actions.
function summary(run: Entry[]) {
  return runLabel(run.flatMap((e) => (e.kind === 'tool' ? [view(e.tool).body === 'command' ? commandLabel(e.tool.call.input) : view(e.tool).title] : [])))
}
const rows = computed<Row[]>(() => {
  const all = list.value
  // the runs of three or more groupable entries, as [from, to)
  const runs: [number, number][] = []
  for (let i = 0; i < all.length; ) {
    let j = i
    while (j < all.length && groupable(all[j])) j++
    if (j - i >= 3) runs.push([i, j])
    i = Math.max(j, i + 1)
  }
  const out: Row[] = []
  let at = 0
  runs.forEach(([from, to], n) => {
    // the sentence Claude wrote just before the run is its title, and is not shown twice
    const before = from > at ? all[from - 1] : undefined
    const lead = before?.kind === 'item' && before.item.kind === 'text' ? leadIn(before.item.text) : ''
    out.push(...all.slice(at, lead ? from - 1 : from))
    const run = all.slice(from, to)
    const id = 'g' + run[0].id
    const live = n === runs.length - 1 && running.value && !approval.value && !asking.value // the last run, while Claude works
    const isOpen = gopen.value[id] ?? live
    out.push({ kind: 'group', id, summary: lead || summary(run), open: isOpen, live: live && run.some((e) => e.kind === 'tool' && busy(e.tool)), failed: run.some((e) => e.kind === 'tool' && !!e.tool.result?.isError) })
    if (isOpen) for (const e of run) out.push({ ...e, grouped: true })
    at = to
  })
  out.push(...all.slice(at))
  return out
})
const toggleGroup = (g: { id: string; open: boolean }) => (gopen.value[g.id] = !g.open)

// Everything starts folded, to read the answers at a glance; a click unfolds.
const isOpen = (id: string) => !!open.value[id]
const toggle = (id: string) => (open.value[id] = !open.value[id])
// A long message (a paste) shows its first lines; a click shows the rest.
function fold(id: string, text: string) {
  const lines = text.split('\n')
  if (lines.length <= 12) return null
  return { text: isOpen(id) ? text : lines.slice(0, 6).join('\n'), more: lines.length - 6 }
}

// ---- the session's state ----
// An Esc in Claude's terminal sends no hook (Jockey learns of it a minute
// later): its transcript ends on the interruption.
const interrupted = computed(() => {
  const last = items.value[items.value.length - 1]
  return last?.kind === 'note' && last.text === 'Interrupted'
})
const running = computed(() => props.step.live && props.step.state === 'running' && !interrupted.value)
const approval = computed(() => props.step.live && props.step.state === 'approval' && !interrupted.value)
// The tool call Claude waits on: the last one without a result.
const pending = computed(() => {
  const l = list.value
  for (let i = l.length - 1; i >= 0; i--) {
    const e = l[i]
    if (e.kind === 'tool') return e.tool.result ? null : e.tool
  }
  return null
})
const busy = (t: ToolCall) => !t.result && props.step.live && (running.value || approval.value)
// Claude's question form waits for the user too (the step is idle, not approval).
const asking = computed(() => props.step.live && !running.value && pending.value?.call.tool === 'AskUserQuestion')
const others = computed(() => (props.step.live ? undefined : jockey.elsewhere[props.step.id]))
const paused = computed(() => props.step.paused && !props.step.live)
const canRestore = computed(() => !!task.value && !task.value.worktreeRemoved && !task.value.projectGone)
const blocked = computed(() => !!others.value || paused.value || (!!task.value?.archived && !canRestore.value))

// ---- the message box ----
const draft = ref('')
const box = ref<HTMLTextAreaElement>()
const sending = ref(false)
// /btw questions and their answers: shown here only, kept out of the session.
interface Btw { id: number; q: string; a: string; error: boolean; loading: boolean }
const btws = ref<Btw[]>([])
let btwId = 0
watch(() => props.step.id, () => (btws.value = []))
async function btw(q: string) {
  const b = reactive<Btw>({ id: ++btwId, q, a: '', error: false, loading: true })
  btws.value.push(b)
  draft.value = ''
  pastes.value = {}
  scrollDown()
  try {
    b.a = await api.SideQuestion(props.step.id, q)
  } catch (e) {
    b.a = errorText(e)
    b.error = true
  } finally {
    b.loading = false
    scrollDown()
  }
}
function grow() {
  const el = box.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = Math.min(el.scrollHeight, 300) + 'px'
}
watch(draft, () => void nextTick(grow))

// A long paste shows as "[42 lines pasted]" in the box, as in Claude Code's
// prompt, and goes out in full on send. Backspace or Delete removes it whole.
const pastes = ref<Record<string, string>>({})
function paste(e: ClipboardEvent) {
  const text = (e.clipboardData?.getData('text/plain') ?? '').replace(/\r\n?/g, '\n')
  const lines = text.replace(/\n$/, '').split('\n').length
  if (lines < 10 && text.length < 1000) return
  e.preventDefault()
  for (const k of Object.keys(pastes.value)) if (!draft.value.includes(k)) delete pastes.value[k]
  const what = lines > 1 ? `${lines} lines` : `${text.length.toLocaleString('en-US')} characters`
  let token = `[${what} pasted]`
  for (let n = 2; token in pastes.value; n++) token = `[${what} pasted #${n}]`
  pastes.value[token] = text
  const el = e.target as HTMLTextAreaElement
  // insertText keeps the paste in the box's undo history.
  if (document.execCommand('insertText', false, token)) return
  const [a, b] = [el.selectionStart, el.selectionEnd]
  draft.value = draft.value.slice(0, a) + token + draft.value.slice(b)
  void nextTick(() => {
    el.setSelectionRange(a + token.length, a + token.length)
    sync()
  })
}
function expand(s: string) {
  const keys = Object.keys(pastes.value)
  if (!keys.length) return s
  const re = new RegExp(keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g')
  return s.replace(re, (k) => pastes.value[k])
}
// selectPaste selects the paste next to the caret, for Backspace or Delete to remove.
function selectPaste(back: boolean) {
  const el = box.value
  if (!el || el.selectionStart !== el.selectionEnd) return
  const at = el.selectionStart
  for (const k of Object.keys(pastes.value)) {
    if (back ? draft.value.slice(0, at).endsWith(k) : draft.value.startsWith(k, at)) {
      el.setSelectionRange(back ? at - k.length : at, back ? at : at + k.length)
      return
    }
  }
}

async function send() {
  const text = expand(draft.value).trim()
  if (!text || sending.value || blocked.value) return
  const side = /^\/btw(?:\s+([\s\S]*))?$/.exec(text)
  if (side) return side[1]?.trim() ? void btw(side[1].trim()) : jockey.toast('Add your question', 'Type it after /btw, e.g. /btw which file holds the retry budget?')
  // Typed into the trust dialog, it would answer it (Enter on "No" exits).
  if (trust.value) return jockey.toast('Trust the folder first', 'Claude Code starts once the folder is trusted; then send your message.')
  // While Claude works the message waits above the editor, and goes when its turn ends.
  if (running.value) {
    jockey.enqueue(props.step.id, text)
    draft.value = ''
    pastes.value = {}
    return
  }
  sending.value = true
  try {
    if (!(await jockey.restoreFor(props.step))) return
    await api.SendToStep(props.step.id, text)
    // Commands like /context or /usage show in a panel of Claude Code's own: there.
    if (terminalCommand(text)) {
      void jockey.setSessionView('terminal')
    }
    draft.value = ''
    pastes.value = {}
    scrollDown()
  } catch (e) {
    const procs = await api.SessionElsewhere(props.step.id).catch(() => [])
    if (procs.length) jockey.elsewhere[props.step.id] = procs
    else jockey.toast('Could not send', errorText(e))
  } finally {
    sending.value = false
  }
}
function key(e: KeyboardEvent) {
  if (sugs.value.length && !e.isComposing) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const n = sugs.value.length
      sugIx.value = (sugIx.value + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
      return
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault()
      accept(sugs.value[sugIx.value])
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      dismissed.value = draft.value.slice(0, caret.value)
      return
    }
  }
  if (e.key === 'Tab' && !e.shiftKey && !e.isComposing && suggested.value) {
    e.preventDefault()
    useSuggestion()
    return
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    void send()
  }
  if ((e.key === 'Backspace' || e.key === 'Delete') && !e.isComposing && !e.altKey && !e.metaKey) selectPaste(e.key === 'Backspace')
}

// ---- "/" for commands, "@" for files, "!" for bash mode, as Claude Code's prompt ----
const caret = ref(0)
const sync = () => (caret.value = box.value?.selectionStart ?? draft.value.length)
// The word being completed: "/" at the start of the message, "@" after a space.
const trigger = computed(() => {
  const before = draft.value.slice(0, caret.value)
  if (/^\/[^\s]*$/.test(before)) return { kind: 'command' as const, start: 0, query: before.slice(1) }
  const m = /(^|\s)@("?)([^\s"]*)$/.exec(before)
  if (m) return { kind: 'file' as const, start: before.length - m[3].length - m[2].length - 1, query: m[3] }
  return null
})
const dismissed = ref('') // Esc closes the list until the word changes
const files = ref<string[]>([])
let fseq = 0
let ftimer: ReturnType<typeof setTimeout> | undefined
watch(
  () => (trigger.value?.kind === 'file' ? trigger.value.query : null),
  (q) => {
    clearTimeout(ftimer)
    if (q === null) return
    const mine = ++fseq
    ftimer = setTimeout(() => {
      api.StepFiles(props.step.id, q).then(
        (fs) => mine === fseq && (files.value = fs),
        () => mine === fseq && (files.value = []),
      )
    }, 120)
  },
)
interface Sug {
  label: string
  detail: string
  insert: string // replaces the word, trigger included
  more: boolean // a folder: the list stays open to go into it
}
const sugs = computed<Sug[]>(() => {
  const t = trigger.value
  if (!t || blocked.value || dismissed.value === draft.value.slice(0, caret.value)) return []
  if (t.kind === 'command') return commands(skills.value, t.query).map((c) => ({ label: '/' + c.name, detail: c.description + (c.terminal ? ' (opens in the terminal)' : ''), insert: '/' + c.name + ' ', more: false }))
  return files.value.map((f) => ({ label: f, detail: f.endsWith('/') ? 'folder' : '', insert: (/\s/.test(f) ? `@"${f}"` : '@' + f) + (f.endsWith('/') ? '' : ' '), more: f.endsWith('/') }))
})
const sugIx = ref(0)
watch(sugs, () => (sugIx.value = 0))
function accept(s: Sug | undefined) {
  const t = trigger.value
  if (!s || !t) return
  const end = caret.value
  draft.value = draft.value.slice(0, t.start) + s.insert + draft.value.slice(end)
  const at = t.start + s.insert.length
  void nextTick(() => {
    box.value?.focus()
    box.value?.setSelectionRange(at, at)
    caret.value = at
  })
}
const bash = computed(() => draft.value.startsWith('!'))
const interrupt = () => jockey.attempt('Could not interrupt Claude', () => api.InterruptStep(props.step.id))
const allow = () => jockey.attempt('Could not allow it', () => api.AllowOnce(props.step.id))
const trusting = ref(false)
async function trustFolder() {
  trusting.value = true
  if (await jockey.attempt('Could not trust the folder', () => api.TrustFolder(props.step.id).then(() => true))) trust.value = ''
  trusting.value = false
}
// Shells and agents Claude left running in the background, while its session lives.
const bg = computed(() => (props.step.live ? backgroundTasks(items.value) : []))
const bgOpen = ref(false)
const now = ref(Date.now())
const tick = setInterval(() => bg.value.length && (now.value = Date.now()), 1000)
onBeforeUnmount(() => clearInterval(tick))
function elapsed(at: string) {
  const s = at ? Math.max(0, Math.round((now.value - Date.parse(at)) / 1000)) : 0
  return s >= 60 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`
}
// Messages waiting for Claude's turn to end: each can be edited or cancelled.
const queued = computed(() => jockey.queues[props.step.id] ?? [])
const editing = ref(0)
const vFocus = { mounted: (el: HTMLElement) => el.focus() }
const editText = ref('')
function editQueued(q: { id: number; text: string }) {
  editing.value = q.id
  editText.value = q.text
}
function saveQueued(q: { id: number; text: string }) {
  const text = editText.value.trim()
  if (text) q.text = text
  else jockey.unqueue(props.step.id, q.id)
  editing.value = 0
}
const placeholder = computed(() =>
  props.step.live ? (running.value ? 'Queue a message for Claude…' : 'Message Claude… / for commands, @ for files, ! for bash (Enter to send, Shift+Enter for a new line)') : task.value?.archived ? 'Send to restore the task and resume this session…' : 'Send a message to resume this session…',
)
// Claude Code's suggestion for the next message, while it waits and nothing is typed: shown as the editor's ghost text, Tab puts it in.
const suggested = computed(() => (draft.value || blocked.value || running.value || approval.value || asking.value ? '' : suggestion.value))
function useSuggestion() {
  draft.value = suggested.value
  box.value?.focus()
}
const agentName = computed(() => jockey.settings?.agents.find((a) => a.id === props.step.agent)?.name ?? props.step.agent)
const model = computed(() => (props.step.model ? props.step.model[0].toUpperCase() + props.step.model.slice(1) : ''))
// ---- each turn's controls, as Zed's: copy its answer, back to its message ----
const copyTurn = (turn: number) => jockey.copy(response(items.value, turn), 'the agent response')
const toUser = (turn: number) => thread.value?.querySelector<HTMLElement>(`[data-turn="${turn}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
const title = (t: ToolCall) => renderInline(view(t).title)
// The tool call waiting for approval is a card with its content and the permission buttons.
const confirming = (t: ToolCall) => (approval.value || asking.value) && pending.value === t

// Claude's question form, answered in the chat: the options picked (from 1)
// and the typed answers, by question. Each new form starts with the
// recommended option picked (else the first), for you to confirm or change.
const picks = ref<Record<number, number[]>>({})
const typed = ref<Record<number, string>>({})
const answering = ref(false)
function recommended(t: ToolCall | undefined) {
  const out: Record<number, number[]> = {}
  if (t?.call.tool !== 'AskUserQuestion') return out
  questions(t.call).forEach((q, i) => {
    if (q.options.length) out[i] = [1 + Math.max(0, q.options.findIndex((o) => /\(recommended\)/i.test(o.label)))]
  })
  return out
}
watch(
  () => pending.value?.call.id,
  () => {
    picks.value = recommended(pending.value ?? undefined)
    typed.value = {}
  },
  { immediate: true },
)
const picked = (q: number, k: number) => (picks.value[q] ?? []).includes(k)
function pickOption(q: number, k: number, multi: boolean) {
  const cur = picks.value[q] ?? []
  picks.value[q] = multi ? (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k].sort()) : [k]
  if (!multi) typed.value[q] = ''
}
const answered = (t: ToolCall) => questions(t.call).every((q, i) => (picks.value[i]?.length ?? 0) > 0 || (!q.multi && !!typed.value[i]?.trim()))
async function submitAnswers(t: ToolCall) {
  const answers = questions(t.call).map((q, i) => ({ multi: q.multi, count: q.options.length, picks: typed.value[i]?.trim() ? [] : picks.value[i] ?? [], other: q.multi ? '' : typed.value[i] ?? '' }))
  answering.value = true
  await jockey.attempt('Could not answer', () => api.AnswerQuestions(props.step.id, answers))
  answering.value = false
}

// ---- the editor's toolbar: attach files, context, plan usage, model, effort ----
async function attach() {
  const files = await jockey.attempt('Could not open the file picker', () => api.ChooseFiles('Attach files to your message'))
  if (!files?.length) return
  const paths = await jockey.attempt('Could not attach the files', () => api.AttachToStep(props.step.id, files))
  if (!paths?.length) return
  const refs = paths.map((p) => (/\s/.test(p) ? `@"${p}"` : '@' + p)).join(' ')
  draft.value = (draft.value.trimEnd() ? draft.value.trimEnd() + ' ' : '') + refs + ' '
  box.value?.focus()
}
const k = (n: number) => (n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(n))
const context = computed(() => {
  const s = status.value
  if (!s?.contextUsed) return null
  const size = s.contextSize || 200000
  const ratio = Math.min(s.contextUsed / size, 1)
  return { ratio, warn: ratio >= 0.85, tip: `Context ${k(s.contextUsed)} / ${k(size)} (${Math.round(ratio * 100)}%)` }
})
const resetAt = (t: number) => (t ? new Date(t * 1000).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '')
// When the 5-hour session ends, as 14h50 ("5h" while it is unknown).
const endsAt = (t: number) => {
  if (!t) return '5h'
  const d = new Date(t * 1000)
  return `${d.getHours()}h${String(d.getMinutes()).padStart(2, '0')}`
}
// The plan's 5-hour and weekly limits and the context window, each a ring
// with its name before it: the 5-hour one named by when it ends.
const rings = computed(() => {
  const p = status.value?.plan
  const out: { label: string; ratio: number; warn: boolean; tip: string }[] = []
  if (p?.at && p.fiveHour >= 0) out.push({ label: endsAt(p.fiveHourReset), ratio: Math.min(p.fiveHour / 100, 1), warn: p.fiveHour >= 80, tip: `5h limit ${Math.round(p.fiveHour)}% · resets ${resetAt(p.fiveHourReset)}` })
  if (p?.at && p.week >= 0) out.push({ label: 'Week', ratio: Math.min(p.week / 100, 1), warn: p.week >= 80, tip: `Week limit ${Math.round(p.week)}% · resets ${resetAt(p.weekReset)}` })
  if (context.value) out.push({ label: 'Context', ...context.value })
  return out
})
const models: [string, string][] = [['fable', 'Fable'], ['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']]
const efforts = ['low', 'medium', 'high', 'xhigh', 'max']
const agentOf = computed(() => jockey.settings?.agents.find((a) => a.id === props.step.agent))
const modelId = computed(() => props.step.modelSet || models.find(([id]) => status.value?.model.includes(id))?.[0] || props.step.model)
const modelText = computed(() => (props.step.modelSet ? models.find(([id]) => id === props.step.modelSet)?.[1] : '') || status.value?.modelName || model.value)
const effort = computed(() => props.step.effortSet || status.value?.effort || agentOf.value?.effort || 'xhigh')
const menu = ref<'' | 'model' | 'effort'>('')
const working = computed(() => running.value || approval.value)
const pickTip = computed(() => (working.value ? 'locked while Claude works' : props.step.live ? 'restarts Claude, keeps the chat' : 'used on resume'))
async function pick(model: string, eff: string) {
  menu.value = ''
  await jockey.attempt('Could not change the model', () => api.SetStepModel(props.step.id, model, eff))
}

async function checkAgain() {
  const procs = await api.SessionElsewhere(props.step.id).catch(() => [])
  if (procs.length) jockey.elsewhere[props.step.id] = procs
  else delete jockey.elsewhere[props.step.id]
}
</script>

<template>
  <div class="chat" :style="{ '--code-blue': jockey.dark ? '#b1b9f9' : '#5769f7' }">
    <div class="pane">
      <div ref="thread" class="thread">
        <div class="inner">
          <p v-if="loaded && !found && !trust" class="empty">Claude Code has not saved this session's conversation yet. It shows here as soon as Claude starts.</p>

          <template v-for="e in rows" :key="e.id">
            <!-- a run of calls folded into one line: what Claude did -->
            <div v-if="e.kind === 'group'" class="tool grp">
              <button class="lrow" :aria-expanded="e.open" @click="toggleGroup(e)">
                <Icon :name="e.open ? 'chevron' : 'chevron-right'" :size="14" class="ico" />
                <span class="ttl">{{ e.summary }}</span>
                <Icon v-if="e.live" name="spinner" :size="13" class="spin" />
                <Icon v-else-if="e.failed" name="close" :size="13" class="bad" />
              </button>
            </div>

            <!-- a command: a quiet line, what it does and under it how it went; the command and its output unfold -->
            <MessageCard v-else-if="e.kind === 'tool' && messageOf(e.tool)" :task="step.taskId" :file="messageOf(e.tool)" :written="!!e.tool.result && !e.tool.result.isError" />
            <div v-else-if="e.kind === 'tool' && view(e.tool).body === 'command'" class="tool cmd" :class="{ gm: e.grouped }">
              <button class="lrow" :aria-expanded="isOpen(e.id) || confirming(e.tool)" @click="toggle(e.id)">
                <Icon name="run" :size="14" class="ico" />
                <span class="ttl" :title="String(e.tool.call.input?.command ?? '')">{{ commandLabel(e.tool.call.input) }}</span>
                <span v-if="confirming(e.tool)" class="ctag wait">waiting</span>
                <span v-else-if="e.tool.result?.isError" class="ctag bad">{{ commandFailure(e.tool.result.text) }}</span>
                <Icon v-if="busy(e.tool) && !confirming(e.tool)" name="spinner" :size="13" class="spin" />
              </button>
              <div v-if="isOpen(e.id) || confirming(e.tool)" class="cbox">
                <div class="chold">
                  <pre class="command">{{ e.tool.call.input?.command }}</pre>
                  <button class="copyc" title="Copy Command" aria-label="Copy Command" @click="jockey.copy(String(e.tool.call.input?.command ?? ''), 'the command')"><Icon name="copy" :size="12" /></button>
                </div>
                <pre v-if="e.tool.result" class="output">{{ e.tool.result.text || 'No output.' }}</pre>
                <div v-if="confirming(e.tool)" class="perm">
                  <button class="pb" @click="allow"><Icon name="check" :size="13" class="ok" />Allow</button>
                  <button class="pb" title="Decline (Esc)" @click="interrupt"><Icon name="close" :size="13" class="bad" />Reject</button>
                  <button class="pb" @click="jockey.setSessionView('terminal')"><Icon name="terminal" :size="13" class="ico" />Answer in the terminal</button>
                </div>
              </div>
            </div>

            <!-- an edit (or a tool waiting for approval): a card, its header the title -->
            <div v-else-if="e.kind === 'tool' && (view(e.tool).card || confirming(e.tool))" class="card" :class="{ failed: e.tool.result?.isError, quiet: !confirming(e.tool), gm: e.grouped }">
              <button class="chead" :aria-expanded="isOpen(e.id) || confirming(e.tool)" @click="toggle(e.id)">
                <Icon :name="view(e.tool).icon" :size="14" class="ico" />
                <span class="ttl" v-html="title(e.tool)"></span>
                <span v-if="e.tool.result?.diff" class="stat"><span class="add">+{{ diffStat(e.tool.result.diff).add }}</span><span class="del">−{{ diffStat(e.tool.result.diff).del }}</span></span>
                <Icon v-if="busy(e.tool) && !confirming(e.tool)" name="spinner" :size="13" class="spin" />
                <Icon v-else-if="e.tool.result?.isError" name="close" :size="13" class="bad" />
              </button>
              <template v-if="isOpen(e.id) || confirming(e.tool)">
                <template v-if="e.tool.result?.diff">
                  <div class="jhead"><span class="jt">{{ e.tool.call.input?.file_path }}</span><span class="stat"><span class="add">+{{ diffStat(e.tool.result.diff).add }}</span><span class="del">−{{ diffStat(e.tool.result.diff).del }}</span></span></div>
                  <div class="diffw"><Diff :diff="e.tool.result.diff" :path="String(e.tool.call.input?.file_path ?? '')" /></div>
                </template>
                <!-- Claude's question form, answered here: Jockey types the answers into Claude Code's form -->
                <div v-else-if="view(e.tool).body === 'question' && confirming(e.tool)" class="qs form">
                  <div v-for="(q, i) in questions(e.tool.call)" :key="i" class="qblock">
                    <div class="qq"><span v-if="q.header" class="qh">{{ q.header }}</span>{{ q.question }}<span v-if="q.multi" class="muted"> (pick any)</span></div>
                    <button v-for="(o, k) in q.options" :key="o.label" class="opt" :class="{ on: picked(i, k + 1) }" @click="pickOption(i, k + 1, q.multi)">
                      <span :class="q.multi ? 'box' : 'radio'"><Icon v-if="q.multi && picked(i, k + 1)" name="check" :size="10" :stroke="3" /></span>
                      <span class="ol"><b>{{ o.label }}</b><span v-if="o.description" class="muted">{{ o.description }}</span></span>
                    </button>
                    <input v-if="!q.multi" v-model="typed[i]" class="other" :class="{ on: !!typed[i]?.trim() }" placeholder="Or type your own answer" data-own-escape @focus="picks[i] = []" />
                  </div>
                </div>
                <div v-else-if="view(e.tool).body === 'question'" class="qs">
                  <div v-for="(q, i) in questions(e.tool.call)" :key="i">
                    <div class="qq">{{ q.question }}</div>
                    <div v-for="o in q.options" :key="o.label" class="qo"><b>{{ o.label }}</b> <span class="muted">{{ o.description }}</span></div>
                  </div>
                </div>
                <pre v-else class="output">{{ e.tool.result?.text || rawInput(e.tool.call) }}</pre>
              </template>
              <div v-if="confirming(e.tool)" class="perm">
                <template v-if="e.tool.call.tool !== 'AskUserQuestion'">
                  <button class="pb" @click="allow"><Icon name="check" :size="13" class="ok" />Allow</button>
                  <button class="pb" title="Decline (Esc)" @click="interrupt"><Icon name="close" :size="13" class="bad" />Reject</button>
                  <button class="pb" @click="jockey.setSessionView('terminal')"><Icon name="terminal" :size="13" class="ico" />Answer in the terminal</button>
                </template>
                <template v-else>
                  <button class="pb" :disabled="!answered(e.tool) || answering" @click="submitAnswers(e.tool)"><Icon name="check" :size="13" class="ok" />{{ answering ? 'Sending…' : 'Submit answers' }}</button>
                  <button class="pb" title="Skip the form (Esc)" @click="interrupt"><Icon name="close" :size="13" class="bad" />Skip</button>
                </template>
              </div>
            </div>

            <!-- any other tool: a muted line; unfolded, its raw input and output on a left rule -->
            <div v-else-if="e.kind === 'tool'" class="tool" :class="{ gm: e.grouped }">
              <button class="lrow" :aria-expanded="isOpen(e.id)" @click="toggle(e.id)">
                <Icon :name="view(e.tool).icon" :size="14" class="ico" />
                <span class="ttl" v-html="title(e.tool)"></span>
                <Icon v-if="busy(e.tool)" name="spinner" :size="13" class="spin" />
                <Icon v-else-if="e.tool.result?.isError" name="close" :size="13" class="bad" />
              </button>
              <div v-if="isOpen(e.id)" class="jbox">
                <ul v-if="view(e.tool).body === 'todos'" class="todos jzone solo">
                  <li v-for="(td, i) in todos(e.tool.call)" :key="i" :class="td.status"><span class="box"></span>{{ td.text }}</li>
                </ul>
                <template v-else>
                  <div class="jhead"><pre class="raw">{{ rawInput(e.tool.call) }}</pre></div>
                  <pre class="jzone raw">{{ e.tool.result?.text || (busy(e.tool) ? 'Running…' : 'No output.') }}</pre>
                </template>
              </div>
            </div>

            <!-- the user's message, or the /command Jockey ran -->
            <div v-else-if="e.kind === 'item' && e.item.kind === 'bash'" class="umsg" :data-turn="e.turn">
              <div class="ubox bashbox"><span class="bang">!</span> <code>{{ e.item.text }}</code></div>
            </div>
            <pre v-else-if="e.kind === 'item' && e.item.kind === 'bashout'" class="bashout">{{ e.item.text || 'No output.' }}</pre>
            <div v-else-if="e.kind === 'item' && (e.item.kind === 'user' || e.item.kind === 'command')" class="umsg" :data-turn="e.turn">
              <div class="ubox"><code v-if="e.item.kind === 'command'" class="slash">{{ e.item.tool }}</code> {{ fold(e.id, e.item.text)?.text ?? e.item.text }}<button v-if="fold(e.id, e.item.text)" class="more" :aria-expanded="isOpen(e.id)" @click="toggle(e.id)"><Icon :name="isOpen(e.id) ? 'chevron-up' : 'chevron'" :size="12" />{{ isOpen(e.id) ? 'Show less' : `${fold(e.id, e.item.text)!.more} more lines` }}</button></div>
            </div>

            <!-- Claude's answer -->
            <div v-else-if="e.kind === 'item' && e.item.kind === 'text'" class="amsg md" v-html="answer(e.item.text)"></div>
            <div v-else-if="e.kind === 'item' && e.item.kind === 'thinking'" class="amsg" :class="{ gm: e.grouped }">
              <button class="lrow" :aria-expanded="isOpen(e.id)" @click="toggle(e.id)">
                <Icon name="think" :size="14" class="ico" /><span class="ttl">Thinking</span>
              </button>
              <div v-if="isOpen(e.id)" class="thought jzone solo md" v-html="html(e.item.text)"></div>
            </div>
            <div v-else-if="e.kind === 'item' && e.item.kind === 'error'" class="callout"><Icon name="error" :size="14" />{{ e.item.text }}</div>
            <div v-else-if="e.kind === 'item'" class="note">{{ e.item.text }}</div>

            <!-- a turn's end: copy its answer -->
            <div v-else-if="e.kind === 'end' && !(e.bottom && (running || approval))" class="controls">
              <button class="ib" title="Copy response" aria-label="Copy response" @click="copyTurn(e.turn)"><Icon name="copy" :size="14" /></button>
            </div>
          </template>

          <!-- Claude waits on something that is not a tool call -->
          <div v-if="approval && !pending" class="card">
            <div class="chead static"><Icon name="approval" :size="14" class="ico" /><span class="ttl">Claude waits for your answer</span></div>
            <div class="perm">
              <button class="pb" @click="allow"><Icon name="check" :size="13" class="ok" />Allow</button>
              <button class="pb" @click="jockey.setSessionView('terminal')"><Icon name="terminal" :size="13" class="ico" />Answer in the terminal</button>
            </div>
          </div>
          <!-- Claude Code's folder trust dialog, shown before the session starts -->
          <div v-if="trust" class="card">
            <div class="chead static"><Icon name="folder" :size="14" class="ico" /><span class="ttl">Claude Code asks to trust this folder</span></div>
            <div class="trust">
              <code>{{ trust }}</code>
              <span>Claude has not worked in it before. Trusting it lets Claude read, edit and run files there.</span>
            </div>
            <div class="perm">
              <button class="pb" :disabled="trusting" @click="trustFolder"><Icon name="check" :size="13" class="ok" />Trust folder</button>
              <button class="pb" @click="jockey.setSessionView('terminal')"><Icon name="terminal" :size="13" class="ico" />Answer in the terminal</button>
            </div>
          </div>
          <div v-else-if="approval" class="generating"><span class="sand"></span><span class="lbl">Awaiting Confirmation</span></div>
          <div v-else-if="running" class="generating"><Working /></div>
          <!-- /btw: a side question and its answer, not part of the session -->
          <div v-for="b in btws" :key="b.id" class="umsg btw">
            <div class="ubox">
              <button class="ib" title="Dismiss" aria-label="Dismiss" @click="btws = btws.filter((x) => x !== b)"><Icon name="close" :size="13" /></button>
              <code class="slash">/btw</code> {{ b.q }}
            </div>
            <div class="answer">
              <Working v-if="b.loading" />
              <div v-else-if="b.error" class="btw-err">{{ b.a }}</div>
              <div v-else class="amsg md" v-html="answer(b.a)"></div>
            </div>
          </div>
        </div>
      </div>
      <MessagePicker :thread="thread" :marks="marks" @go="toUser" />
    </div>

    <!-- background tasks still running: plain text, the boxes are for messages -->
    <div v-if="bg.length" class="bgrow">
      <button class="bgh" :aria-expanded="bgOpen" @click="bgOpen = !bgOpen"><Icon name="spinner" :size="13" class="spin" />{{ bg.length }} background {{ bg.length === 1 ? 'task' : 'tasks' }} running</button>
      <div v-if="bgOpen" class="bgl">
        <div v-for="t in bg" :key="t.id" class="bt"><span class="bk">{{ t.kind }}</span><span class="bn">{{ t.name }}</span><span class="be">{{ elapsed(t.at) }}</span></div>
      </div>
    </div>

    <!-- messages waiting for Claude's turn to end -->
    <div v-for="q in queued" :key="q.id" class="queued">
      <textarea v-if="editing === q.id" v-model="editText" v-focus class="qedit" rows="2" data-own-escape @keydown.enter.exact.prevent="saveQueued(q)" @keydown.esc.stop.prevent="editing = 0"></textarea>
      <span v-else class="qtext">{{ q.text }}</span>
      <template v-if="editing === q.id">
        <button class="ib" title="Save" aria-label="Save" @click="saveQueued(q)"><Icon name="check" :size="14" /></button>
        <button class="ib" title="Cancel the edit" aria-label="Cancel the edit" @click="editing = 0"><Icon name="close" :size="14" /></button>
      </template>
      <template v-else>
        <button class="ib" title="Edit" aria-label="Edit" @click="editQueued(q)"><Icon name="pencil" :size="14" /></button>
        <button class="ib" title="Cancel this message" aria-label="Cancel this message" @click="jockey.unqueue(step.id, q.id)"><Icon name="close" :size="14" /></button>
      </template>
    </div>

    <!-- the message editor: across the bottom, its toolbar under the text -->
    <div class="foot">
      <div class="col">
        <div v-if="others" class="banner warn">
          <Icon name="warn" :size="14" />
          <span class="grow">Claude is still running this session elsewhere (pid {{ others[0].pid }}). Exit it there first, so only one Claude writes the conversation.</span>
          <button class="btn" @click="checkAgain">Check again</button>
          <button class="btn danger" @click="jockey.resumeAnyway(step)">Resume anyway</button>
        </div>
        <div v-else-if="paused" class="banner">
          <Icon name="stop" :size="14" />
          <span class="grow">Claude is stopped in Jockey: continue elsewhere with the resume command, or resume here.</span>
          <button class="btn" @click="jockey.copyResume(step)"><Icon name="copy" :size="13" />Copy claude --resume</button>
          <button class="btn primary" @click="jockey.resumeStep(step)"><Icon name="play" :size="13" />Resume here</button>
        </div>
        <div v-else-if="task?.archived && !canRestore" class="banner">
          <Icon name="archive" :size="14" />
          <span class="grow">This task is archived and can no longer run{{ task.worktreeRemoved ? ': its worktree was removed' : '' }}.</span>
          <button class="btn" @click="jockey.copyResume(step)"><Icon name="copy" :size="13" />Copy {{ resumeCommand(step).split(' ').slice(0, 2).join(' ') }}</button>
        </div>
        <div v-if="sugs.length" class="sugs" role="listbox">
          <button v-for="(s, i) in sugs" :key="s.label" role="option" :aria-selected="i === sugIx" :class="{ on: i === sugIx }" @mousedown.prevent="accept(s)" @mouseenter="sugIx = i">
            <span class="sl">{{ s.label }}</span><span class="sd">{{ s.detail }}</span>
          </button>
        </div>
        <div class="editor">
          <textarea ref="box" v-model="draft" rows="4" :class="{ bash }" :placeholder="suggested || placeholder" :disabled="blocked" data-own-escape @keydown="key" @paste="paste" @input="sync" @click="sync" @keyup="sync"></textarea>
          <kbd v-if="suggested" class="tabkey" title="Press Tab to use the suggestion">Tab</kbd>
        </div>
        <div class="tools">
          <button class="ib" title="Attach files" aria-label="Attach files" :disabled="blocked" @click="attach"><Icon name="plus" :size="14" /></button>
          <span v-if="bash" class="bashpill" title="Runs in the worktree's shell">! Bash mode</span>
          <span v-else class="sel who"><Icon name="agent" :size="13" />{{ agentName }}</span>
          <span class="grow"></span>
          <span v-for="r in rings" :key="r.label" class="ring" :class="{ warn: r.warn }" :title="r.tip">
            {{ r.label }}<svg width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="none" stroke-width="2" class="track" /><circle cx="8" cy="8" r="6" fill="none" stroke-width="2" class="fill" :stroke-dasharray="`${r.ratio * 37.7} 37.7`" transform="rotate(-90 8 8)" /></svg>
          </span>
          <span class="dd">
            <button class="sel pick" :disabled="working" :title="'Model · ' + pickTip" @click="menu = menu === 'model' ? '' : 'model'">{{ modelText }}<Icon name="chevron" :size="12" /></button>
            <div v-if="menu === 'model'" class="menu">
              <button v-for="[id, name] in models" :key="id" :class="{ on: id === modelId }" @click="pick(id, '')">{{ name }}<Icon v-if="id === modelId" name="check" :size="12" /></button>
            </div>
          </span>
          <span class="dd">
            <button class="sel pick" :disabled="working" :title="'Effort · ' + pickTip" @click="menu = menu === 'effort' ? '' : 'effort'">{{ effort }}<Icon name="chevron" :size="12" /></button>
            <div v-if="menu === 'effort'" class="menu">
              <button v-for="e in efforts" :key="e" :class="{ on: e === effort }" @click="pick('', e)">{{ e }}<Icon v-if="e === effort" name="check" :size="12" /></button>
            </div>
          </span>
          <button v-if="(running || approval) && !draft.trim()" class="send stop" title="Stop" aria-label="Stop" @click="interrupt"><Icon name="stop" :size="13" /></button>
          <button v-else class="send" :disabled="!draft.trim() || sending || blocked" :title="!draft.trim() ? 'Type a message' : running ? 'Queue' : step.live ? 'Send' : 'Resume with this message'" aria-label="Send" @click="send">
            <Icon :name="running && draft.trim() ? 'queue' : 'send-msg'" :size="14" />
          </button>
        </div>
        <div v-if="menu" class="scrim" @click="menu = ''"></div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* Zed's agent panel, in its units (one Zed unit is 4px): the thread on the
   panel background, user messages and cards on the editor background. */
.chat {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg);
  --card-border: color-mix(in srgb, var(--border) 80%, transparent);
  --zone: color-mix(in srgb, var(--surface) 45%, transparent);
  --card-head: var(--surface);
  --tool-size: var(--fs-13);
}
/* the thread, and the picker of the user's messages over its corner */
.pane {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.thread {
  flex: 1;
  min-height: 0;
  overflow: auto;
}
.inner,
.col {
  max-width: 1280px;
  margin: 0 auto;
}
.inner {
  padding: 8px 0 16px;
  display: flex;
  flex-direction: column;
}
.empty {
  margin: 24px 20px;
  color: var(--muted);
  text-align: center;
  font-size: var(--fs-12-5);
}
.grow {
  flex: 1;
}
.muted {
  color: var(--muted);
}
.ico {
  flex: none;
  color: var(--muted);
}
.bad {
  flex: none;
  color: var(--del);
}
.ok {
  flex: none;
  color: var(--done);
}
.spin {
  flex: none;
  color: var(--muted);
  animation: spin 2s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

/* user message: the selection colour of the side panels, no border or shadow */
.umsg {
  padding: 6px 20px 8px; /* as wide as the answers */
}
.ubox {
  padding: 10px 14px;
  border-radius: 10px;
  background: var(--sel);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: var(--fs-13);
  line-height: 1.5;
}
/* a question or command is blue, a ! command red, a /btw green */
.ubox .more {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 6px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--muted);
  font: inherit;
  font-size: var(--fs-12);
  cursor: pointer;
}
.ubox .more:hover {
  color: var(--text);
}
.slash {
  font-family: var(--mono);
  font-size: var(--fs-12-5);
  color: var(--accent);
}

/* assistant message: px-5 py-1.5 */
.amsg {
  padding: 6px 20px;
}
.md {
  font-size: var(--fs-13-5);
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.md :deep(p),
.md :deep(ul),
.md :deep(ol),
.md :deep(pre),
.md :deep(table),
.md :deep(blockquote) {
  margin: 0 0 12px;
}
.md > :deep(:last-child) {
  margin-bottom: 0;
}
.md :deep(ul),
.md :deep(ol) {
  padding-left: 22px;
}
/* the TLDR a touch larger, the ELI5 as the rest of the text; the bold label keeps its colour */
.md :deep(p.tldr) {
  font-size: 1.04em;
}
.md :deep(p.tldr > strong:first-child),
.md :deep(p.eli5 > strong:first-child) {
  margin-right: 8px;
  letter-spacing: 0.04em;
}
.md :deep(p.tldr > strong:first-child) {
  color: var(--accent);
}
.md :deep(p.eli5 > strong:first-child) {
  color: var(--done);
}
.md :deep(h1),
.md :deep(h2),
.md :deep(h3),
.md :deep(h4) {
  margin: 16px 0 8px;
  font-size: var(--fs-14);
  font-weight: 600;
}
/* inline code in Claude Code's blue (its theme's "permission" color, which its terminal gives code spans) */
.md :deep(code) {
  font-family: var(--mono);
  font-size: var(--fs-12);
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--surface);
  color: var(--code-blue);
}
.md :deep(pre code) {
  color: var(--text);
}
.md :deep(pre) {
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid var(--card-border);
  background: var(--elev);
  overflow: auto;
}
.md :deep(pre code) {
  padding: 0;
  background: transparent;
}
.md :deep(a) {
  color: var(--accent);
}
.md :deep(th),
.md :deep(td) {
  padding: 4px 8px;
  border: 1px solid var(--border);
  text-align: left;
}
.md :deep(table) {
  border-collapse: collapse;
  font-size: var(--fs-12-5);
}
.md :deep(blockquote) {
  padding-left: 10px;
  border-left: 2px solid var(--border);
  color: var(--muted);
}

/* a tool line (and Thinking's): icon, muted title */
.tool {
  margin: 5px 20px;
}
.lrow {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-width: 0;
  height: 20px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: var(--tool-size);
  text-align: left;
}
.ttl {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  /* Zed fades a long title out instead of cutting it with an ellipsis */
  mask-image: linear-gradient(to right, #000 calc(100% - 48px), transparent);
}
.ttl :deep(code) {
  font-family: var(--mono);
  font-size: var(--fs-12);
  padding: 0 3px;
  border-radius: 3px;
  background: var(--surface);
  color: var(--code-blue);
}
.lrow:hover .ttl {
  color: var(--text);
}
/* unfolded: a grey title bar and a lighter zone joined under it, under the quiet line */
.jbox,
.cbox {
  margin: 6px 0 4px;
}
.jhead,
.chold {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 10px 10px 0 0;
  background: var(--surface);
  color: var(--text);
  font-family: var(--mono);
  font-size: var(--fs-12-5);
}
.jhead .jt {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.jhead:last-child,
.chold:last-child {
  border-radius: 10px;
}
.jzone {
  padding: 8px 12px 10px;
  border-radius: 0 0 10px 10px;
  background: var(--zone);
}
.jzone.solo {
  border-radius: 10px;
}
.raw {
  margin: 0;
  max-height: 240px;
  overflow: auto;
  font-family: var(--mono);
  font-size: var(--fs-12);
  line-height: 1.45;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.thought {
  max-height: 256px;
  overflow: auto;
  color: var(--muted);
  font-size: var(--fs-13);
  font-style: italic;
}

/* cards: a title bar and a lighter zone joined under it */
.card {
  margin: 6px 20px;
}
.card.failed {
  --zone: color-mix(in srgb, var(--approval-bg) 45%, transparent);
}
.chead {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;
  padding: 8px 12px;
  border: 0;
  border-radius: 10px 10px 0 0;
  background: var(--card-head);
  color: var(--text);
  font-size: var(--tool-size);
  text-align: left;
}
.chead.static {
  cursor: default;
}
.chead:last-child {
  border-radius: 10px;
}
.stat {
  flex: none;
  display: flex;
  gap: 6px;
  font-family: var(--mono);
  font-size: var(--fs-11-5);
}
.stat .add {
  color: var(--add);
}
.stat .del {
  color: var(--del);
}
.diffw {
  max-height: 360px;
  overflow: auto;
  border-radius: 0 0 10px 10px;
  background: var(--zone);
}
.output {
  margin: 0;
  max-height: 288px;
  overflow: auto;
  padding: 8px 12px 10px;
  border-radius: 0 0 10px 10px;
  background: var(--zone);
  font-family: var(--mono);
  font-size: var(--fs-12);
  line-height: 1.45;
  color: var(--muted);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
/* a command: a quiet line, a short tag at its right when it failed; unfolded,
   the command and its output in a box */
.ctag {
  flex: none;
  font-family: var(--mono);
  font-size: var(--fs-11-5);
}
.ctag.bad {
  color: var(--del);
}
.ctag.wait {
  color: var(--waiting);
}
.chold {
  position: relative;
}
.command {
  flex: 1;
  min-width: 0;
  margin: 0;
  padding: 0 30px 0 0;
  font-family: var(--mono);
  font-size: var(--fs-12-5);
  line-height: 1.5;
  color: var(--text);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.copyc {
  position: absolute;
  right: 6px;
  top: 6px;
  width: 22px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--muted);
  opacity: 0;
}
.chold:hover .copyc {
  opacity: 1;
}
.copyc:hover {
  background: var(--hover);
}
/* an edit, quiet like the other tool lines: no box until its diff unfolds */
.card.quiet {
  margin: 5px 20px;
  border: 0;
  border-radius: 0;
  background: transparent;
  overflow: visible;
}
.card.quiet .chead {
  height: 20px;
  padding: 0;
  background: transparent;
  color: var(--muted);
}
.card.quiet .chead:hover .ttl {
  color: var(--text);
}
.card.quiet .jhead {
  margin-top: 6px;
}
.card.quiet .output:nth-child(2) {
  margin-top: 6px;
  border-radius: 10px;
}
.qs {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 12px 10px;
  border-radius: 0 0 10px 10px;
  background: var(--zone);
  font-size: var(--fs-12-5);
}
.qq {
  font-weight: 600;
  margin-bottom: 2px;
}
.qo {
  padding-left: 10px;
}
/* the question form */
.form {
  gap: 14px;
}
.qblock {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.qh {
  margin-right: 8px;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--surface);
  color: var(--muted);
  font-size: var(--fs-11);
  font-weight: 500;
}
.opt {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 6px 8px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--text);
  text-align: left;
  font-size: var(--fs-12-5);
}
.opt:hover {
  background: var(--hover);
}
.opt.on {
  background: var(--sel);
}
.opt .ol {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.opt .radio,
.opt .box {
  flex: none;
  display: grid;
  place-items: center;
  width: 13px;
  height: 13px;
  margin-top: 2px;
  border: 1px solid var(--muted);
  border-radius: 50%;
  color: var(--button-text);
}
.opt .box {
  border-radius: 3px;
}
.opt.on .radio {
  border-color: var(--accent);
  background: var(--accent);
  box-shadow: inset 0 0 0 2px var(--sel);
}
.opt.on .box {
  border-color: var(--button);
  background: var(--button);
}
/* the typed answer: a filled chip, a ring when it has text or the focus */
.other {
  height: 28px;
  margin: 2px 0 0 23px;
  padding: 0 10px;
  border: 0;
  border-radius: 6px;
  background: var(--chip);
  color: var(--text);
  font-size: var(--fs-12-5);
  outline: 0;
}
.other::placeholder {
  color: var(--faint);
}
.other.on,
.other:focus {
  box-shadow: inset 0 0 0 1px var(--accent);
}
/* a folded run of calls: its rows unfold under it on a thin left rule */
.tool.gm,
.card.gm,
.amsg.gm {
  margin: 0 20px 0 26px;
  padding: 3px 0 3px 12px;
  border-left: 1px solid var(--border);
}
.trust {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 12px 10px;
  border-radius: 0 0 10px 10px;
  background: var(--zone);
  font-size: var(--fs-12);
  color: var(--muted);
}
.trust code {
  font-family: var(--mono);
  color: var(--text);
  overflow-wrap: anywhere;
}
/* /btw: the question as a message, its answer in a zone joined under it */
.btw .ubox {
  border-radius: 10px 10px 0 0;
  background: var(--done-bg);
}
.btw .slash {
  color: var(--done);
}
.btw .ib {
  float: right;
  margin: -4px -8px 0 8px;
}
.btw .answer {
  padding: 6px 14px 8px;
  border-radius: 0 0 10px 10px;
  background: color-mix(in srgb, var(--done-bg) 45%, transparent);
}
.btw .answer .amsg {
  margin: 0;
  padding: 4px 0;
}
.btw-err {
  color: var(--approval);
  font-size: var(--tool-size);
}
/* permission buttons: p-1 under a rule, small labels with Zed's check and cross */
.perm {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  padding: 4px 8px 6px;
  border-radius: 0 0 10px 10px;
  background: var(--zone);
}
.diffw:not(:last-child),
.output:not(:last-child),
.qs:not(:last-child),
.trust:not(:last-child) {
  border-radius: 0;
}
.diffw + .perm,
.output + .perm,
.qs + .perm,
.trust + .perm {
  border-top: 1px solid var(--card-border);
}
.pb {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 24px;
  padding: 0 8px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--text);
  font-size: var(--fs-12);
}
.pb:hover:not(:disabled) {
  background: var(--hover);
}
.todos {
  list-style: none;
  margin: 0;
  padding: 2px 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: var(--fs-12-5);
}
.todos li {
  display: flex;
  align-items: center;
  gap: 8px;
}
.todos .box {
  flex: none;
  width: 11px;
  height: 11px;
  border: 1px solid var(--muted);
  border-radius: 3px;
}
.todos .completed {
  color: var(--muted);
  text-decoration: line-through;
}
.todos .completed .box {
  background: var(--done);
  border-color: var(--done);
}
.todos .in_progress .box {
  border-color: var(--accent);
  box-shadow: inset 0 0 0 2px var(--bg), inset 0 0 0 6px var(--accent);
}
.note {
  align-self: center;
  margin: 4px 20px;
  font-size: var(--fs-11-5);
  color: var(--faint);
}
.callout {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 6px 20px;
  padding: 8px 12px;
  border-radius: 10px;
  background: var(--approval-bg);
  color: var(--text);
  font-size: var(--fs-12-5);
}
.callout :deep(svg) {
  color: var(--approval);
}

/* a turn's controls: right-aligned, faint until hovered (py-1.5 px-4, opacity 0.4) */
.controls {
  display: flex;
  justify-content: flex-end;
  padding: 0 16px;
  margin-bottom: -4px; /* the next message starts close under the turn's buttons */
  opacity: 0.4;
}
.controls:hover {
  opacity: 1;
}
.ib {
  width: 24px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--muted);
}
.ib:hover:not(:disabled) {
  background: var(--hover);
  color: var(--text);
}
/* generating: py-2 px-22px, a dots spinner; awaiting confirmation, a breathing dot and its label */
.generating {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 22px;
  font-size: var(--fs-12);
  color: var(--muted);
}
.dots::before {
  display: inline-block;
  width: 8px;
  font-family: var(--mono);
  color: var(--muted);
  content: '⠋';
  animation: dots 0.8s steps(1) infinite;
}
.sand {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--muted);
  animation: sand 1.6s ease-in-out infinite; /* transform and opacity only: runs on the compositor, no steps */
}
@keyframes dots {
  0% { content: '⠋'; }
  10% { content: '⠙'; }
  20% { content: '⠹'; }
  30% { content: '⠸'; }
  40% { content: '⠼'; }
  50% { content: '⠴'; }
  60% { content: '⠦'; }
  70% { content: '⠧'; }
  80% { content: '⠇'; }
  90% { content: '⠏'; }
}
@keyframes sand {
  0%, 100% { transform: scale(0.6); opacity: 0.35; }
  50% { transform: scale(1); opacity: 1; }
}

/* the message editor: py-2, top border, on the chat's own background; its toolbar under the text */
/* background tasks: a muted line above the editor, its list unfolds on a left rule */
.bgrow {
  flex: none;
  padding: 4px 20px 6px;
  background: var(--bg);
}
.bgh {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 20px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: var(--tool-size);
}
.bgh:hover {
  color: var(--text);
}
.bgl {
  margin: 4px 0 0 6px;
  padding-left: 14px;
  border-left: 2px solid var(--border);
}
.bt {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 1px 0;
  font-size: var(--tool-size);
  color: var(--muted);
}
.bk {
  width: 42px;
  font-family: var(--mono);
  font-size: var(--fs-11);
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--faint);
}
.bn {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text);
}
.be {
  margin-left: auto;
  font-family: var(--mono);
  font-size: var(--fs-12);
}
.queued {
  flex: none;
  display: flex;
  align-items: flex-start;
  gap: 4px;
  padding: 8px 8px 8px 20px;
  border-top: 1px solid var(--border);
  background: var(--bg);
}
.qtext {
  flex: 1;
  min-width: 0;
  max-height: 4.5em;
  overflow: hidden;
  padding-top: 3px;
  font-size: var(--fs-13);
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.qedit {
  flex: 1;
  min-height: 40px;
  padding: 3px 0 0;
}
.foot {
  flex: none;
  min-height: var(--dock-h); /* its natural height, with 4 lines of text and the toolbar: Next step's box matches it */
  box-sizing: border-box;
  padding: 8px 0;
  border-top: 1px solid var(--border);
  background: var(--bg);
}
.col {
  padding: 0 8px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
  font-size: var(--fs-12-5);
  color: var(--muted);
}
.banner.warn :deep(svg) {
  color: var(--waiting);
}
.banner .grow {
  min-width: 180px;
}
/* Claude Code's suggested next message: the editor's ghost text, Tab uses it */
.editor {
  position: relative;
}
.editor textarea {
  display: block; /* inline, it adds a line's descender under the text and grows the editor */
}
.tabkey {
  position: absolute;
  top: 5px;
  right: 6px;
  padding: 0 6px;
  border: 1px solid var(--border);
  border-radius: 4px;
  font-family: var(--mono);
  font-size: var(--fs-11);
  line-height: 16px;
  color: var(--faint);
  pointer-events: none;
}
textarea {
  width: 100%;
  min-height: 81px; /* Zed's message editor: 4 lines at least */
  max-height: 300px;
  resize: none;
  padding: 4px 10px 0 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font-family: var(--ui-font);
  font-size: var(--fs-13-5);
  line-height: 1.5;
}
textarea::placeholder {
  color: var(--faint);
}
textarea:disabled {
  opacity: 0.55;
}
.tools {
  display: flex;
  align-items: center;
  gap: 4px;
}
.sel {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 22px;
  padding: 0 6px;
  font-size: var(--fs-12);
  color: var(--muted);
  white-space: nowrap;
}
/* plan usage and the context window, as Zed's context ring: 16px, 2px stroke,
   warning past 80% (85% for the context) */
.ring {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 0 4px;
  font-size: var(--fs-11-5);
  color: var(--muted);
  white-space: nowrap;
}
.ring.warn {
  color: var(--waiting);
}
.ring .track {
  stroke: var(--border);
}
.ring .fill {
  stroke: var(--muted);
}
.ring.warn .fill {
  stroke: var(--waiting);
}
.dd {
  position: relative;
}
/* model and effort: filled chips, as the other dropdowns of the app */
.pick {
  height: 26px;
  padding: 0 6px 0 9px;
  gap: 5px;
  border: 0;
  border-radius: 7px;
  background: var(--chip);
  color: var(--text);
  font-size: var(--fs-12-5);
}
.pick:hover:not(:disabled) {
  background: var(--chip-hover);
  color: var(--text);
}
.menu {
  position: absolute;
  right: 0;
  bottom: calc(100% + 6px);
  z-index: 20;
  min-width: 130px;
  padding: 6px;
  border: 0;
  border-radius: 12px;
  background: var(--elev);
  box-shadow: var(--shadow);
  display: flex;
  flex-direction: column;
}
.menu button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  height: 28px;
  padding: 0 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text);
  font-size: var(--fs-12-5);
  text-align: left;
}
.menu button:hover {
  background: var(--hover);
}
.menu button.on {
  background: var(--sel);
  color: var(--text);
}
.scrim {
  position: fixed;
  inset: 0;
  z-index: 10;
}
/* "/" and "@" suggestions, above the editor */
.col {
  position: relative;
}
.sugs {
  position: absolute;
  left: 8px;
  right: 8px;
  bottom: calc(100% + 4px);
  z-index: 20;
  max-height: 280px;
  overflow: auto;
  padding: 4px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--elev);
  box-shadow: var(--shadow);
  display: flex;
  flex-direction: column;
}
.sugs button {
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-height: 26px;
  padding: 4px 8px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--text);
  text-align: left;
}
.sugs button.on {
  background: var(--hover);
}
.sl {
  flex: none;
  font-family: var(--mono);
  font-size: var(--fs-12);
  color: var(--code-blue);
}
.sd {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--fs-12);
  color: var(--muted);
}
/* bash mode: Claude Code's pink */
textarea.bash {
  font-family: var(--mono);
  font-size: var(--fs-12-5);
}
.bashpill {
  display: flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border-radius: 4px;
  background: var(--approval-bg);
  color: var(--approval);
  font-family: var(--mono);
  font-size: var(--fs-11-5);
}
.bashbox {
  background: var(--approval-bg);
  font-family: var(--mono);
  font-size: var(--fs-12-5);
}
.bang {
  color: var(--approval);
  font-weight: 600;
}
/* a ! command's output: a zone joined under its box, like a /btw answer */
.umsg:has(+ .bashout) {
  padding-bottom: 0;
}
.umsg:has(+ .bashout) .ubox {
  border-radius: 10px 10px 0 0;
}
.bashout {
  margin: 0 20px 12px;
  max-height: 240px;
  overflow: auto;
  padding: 8px 14px 10px;
  border-radius: 0 0 10px 10px;
  background: color-mix(in srgb, var(--approval-bg) 45%, transparent);
  font-family: var(--mono);
  font-size: var(--fs-12);
  line-height: 1.45;
  color: var(--muted);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
/* send: a filled button with an accent icon; muted while empty; stop: tinted red */
.send {
  flex: none;
  width: 26px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 4px;
  background: var(--surface);
  color: var(--accent);
}
.send:hover:not(:disabled) {
  background: var(--hover);
}
.send.stop {
  background: var(--del-bg);
  color: var(--del);
}
</style>
