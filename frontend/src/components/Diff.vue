<script setup lang="ts">
// A diff, unified (hunks with old and new line numbers) or split (the old
// file on the left, the new on the right, as Zed's split view). With
// selectable, text is selected as anywhere else, across lines if need be, and
// a card opens under it to explain it or to comment on it (the cards and the
// marks on the text are jockey's own: see review.ts). With a path in a
// language jockey has a grammar for, the code is highlighted.
import { computed, nextTick, onBeforeUnmount, onMounted, onUpdated, ref, watch } from 'vue'
import { highlight, type Seg } from '../lib/highlight'
import { pickSelection } from '../lib/freeselect'
import { clearMarks, setMarks, type MarkClass, type MarkItem } from '../lib/marks'
import type { ThreadItem } from '../lib/review'
import { jockey } from '../lib/state'
import ThreadStack from './review/ThreadStack.vue'

// notePath names the file in comments (a sister's file is told by its repository).
const props = defineProps<{ diff: string; path?: string; notePath?: string; sources?: { old: string; new: string }; selectable?: boolean; split?: boolean }>()

interface Row {
  kind: 'hunk' | 'add' | 'del' | 'ctx' | 'note'
  old: number | null
  new: number | null
  text: string
  gap?: number // a separator: the gap it stands for
  nf?: number // a hunk header: its first new line, line count, first old line, old count and the gap's offset
  nc?: number
  of?: number
  oc?: number
  delta?: number
  above?: boolean // it can show lines above the next hunk
  below?: boolean // it can show lines under the previous hunk
}

const base = computed(() => {
  const out: Row[] = []
  let o = 0
  let n = 0
  let inHunk = false
  for (const line of props.diff.split('\n')) {
    const m = /^@@ -(\d+)(,(\d+))? \+(\d+)(,(\d+))? @@(.*)$/.exec(line)
    if (m) {
      o = Number(m[1])
      n = Number(m[4])
      inHunk = true
      const oc = m[3] === undefined ? 1 : Number(m[3])
      const nc = m[6] === undefined ? 1 : Number(m[6])
      const of = oc === 0 ? o + 1 : o // a count of 0 names the line before
      const nf = nc === 0 ? n + 1 : n
      out.push({ kind: 'hunk', old: null, new: null, text: m[7].trim(), nf, nc, of, oc, delta: nf - of })
      continue
    }
    if (!inHunk) continue // diff --git, index, ---, +++ headers
    if (line.startsWith('+')) out.push({ kind: 'add', old: null, new: n++, text: line.slice(1) })
    else if (line.startsWith('-')) out.push({ kind: 'del', old: o++, new: null, text: line.slice(1) })
    else if (line.startsWith('\\')) out.push({ kind: 'note', old: null, new: null, text: line.slice(2) })
    else if (line.startsWith('diff --git')) inHunk = false
    else out.push({ kind: 'ctx', old: o++, new: n++, text: line.slice(1) })
  }
  return out
})

// With the files' text, the lines a diff leaves out (between its hunks, before
// the first, after the last) can be shown, a few at a time, from the arrows of
// their separator, as in Zed.
const STEP = 20
const grown = ref<Record<number, { up: number; down: number }>>({})
const newLines = computed(() => {
  const t = props.sources?.new
  if (t === undefined) return null
  const l = t.split('\n')
  if (l.at(-1) === '') l.pop()
  return l
})
watch(() => props.diff, () => (grown.value = {}))
function grow(gap: number, dir: 'up' | 'down') {
  const g = grown.value[gap] ?? { up: 0, down: 0 }
  grown.value = { ...grown.value, [gap]: { ...g, [dir]: g[dir] + STEP } }
}
const rows = computed(() => {
  const b = base.value
  const lines = newLines.value
  if (!lines) return b
  const out: Row[] = []
  let next = 1 // the first new line not placed yet
  let delta = 0 // new line number minus old, in the gap
  let gap = 0
  const fill = (until: number, last: boolean, text: string) => {
    const hidden = until - next
    const g = grown.value[gap] ?? { up: 0, down: 0 }
    const down = gap === 0 ? 0 : Math.min(g.down, hidden)
    const up = last ? 0 : Math.min(g.up, hidden - down)
    const show = (from: number, to: number) => {
      for (let n = from; n <= to; n++) out.push({ kind: 'ctx', old: n - delta, new: n, text: lines[n - 1] ?? '' })
    }
    if (hidden > 0) {
      show(next, next + down - 1)
      if (hidden - down - up > 0) out.push({ kind: 'hunk', old: null, new: null, text, gap, above: !last, below: gap > 0 })
      show(until - up, until - 1)
    }
    gap++
  }
  for (const r of b) {
    if (r.kind !== 'hunk') {
      out.push(r)
      continue
    }
    delta = r.delta ?? 0
    fill(r.nf ?? next, false, r.text)
    next = (r.nf ?? next) + (r.nc ?? 0)
    delta = 0
  }
  const lastHunk = [...b].reverse().find((r) => r.kind === 'hunk')
  delta = lastHunk ? (lastHunk.nf ?? 0) + (lastHunk.nc ?? 0) - ((lastHunk.of ?? 0) + (lastHunk.oc ?? 0)) : 0
  fill(lines.length + 1, true, '')
  return out
})

// Highlighting: with sources, the whole files before and after are parsed
// and each row takes its line's runs by number (a removed line the old
// file's, the others the new one's), as a hunk can start or end inside a
// comment or a string. Without, each hunk's sides are parsed on their own.
const segs = ref(new Map<number, Seg[]>())
let gen = 0
watch(
  () => [rows.value, props.path, props.sources] as const,
  async ([rs, path, src]) => {
    const g = ++gen
    const m = new Map<number, Seg[]>()
    if (path && src) {
      const [old, cur] = await Promise.all([highlight(path, src.old), highlight(path, src.new)])
      rs.forEach((r, i) => {
        const line = r.kind === 'del' ? r.old !== null && old?.[r.old - 1] : r.kind !== 'hunk' && r.kind !== 'note' && r.new !== null && cur?.[r.new - 1]
        // Only when the file's line is the row's (not a file changed since).
        if (line && line.map((s) => s.t).join('') === r.text) m.set(i, line)
      })
    } else if (path) {
      const hunks: number[][] = []
      rs.forEach((r, i) => (r.kind === 'hunk' ? hunks.push([]) : hunks.at(-1)?.push(i)))
      for (const h of hunks) {
        for (const k of ['del', 'add'] as const) {
          const ix = h.filter((i) => rs[i].kind === k || rs[i].kind === 'ctx')
          const done = await highlight(path, ix.map((i) => rs[i].text).join('\n'))
          if (done && k === 'del') ix.forEach((i, n) => rs[i].kind === 'del' && m.set(i, done[n]))
          if (done && k === 'add') ix.forEach((i, n) => m.set(i, done[n]))
        }
      }
    }
    if (g === gen) segs.value = m
  },
  { immediate: true },
)

// What the table shows: one row per diff line, or, split, a removed line
// beside the added line it became (-1: nothing on that side). idx: the
// diff lines of a table row, the comments under it follow.
interface Unit {
  hunk: boolean
  left: number
  right: number
  idx: number[]
}
const units = computed<Unit[]>(() => {
  const rs = rows.value
  if (!props.split) return rs.map((r, i) => ({ hunk: r.kind === 'hunk', left: i, right: i, idx: [i] }))
  const out: Unit[] = []
  let i = 0
  while (i < rs.length) {
    const r = rs[i]
    if (r.kind !== 'del' && r.kind !== 'add') {
      out.push({ hunk: r.kind === 'hunk', left: i, right: r.kind === 'note' ? -1 : i, idx: [i] })
      i++
      continue
    }
    const dels: number[] = []
    const adds: number[] = []
    while (i < rs.length && rs[i].kind === 'del') dels.push(i++)
    while (i < rs.length && rs[i].kind === 'add') adds.push(i++)
    for (let k = 0; k < Math.max(dels.length, adds.length); k++) {
      const l = dels[k] ?? -1
      const rt = adds[k] ?? -1
      out.push({ hunk: false, left: l, right: rt, idx: [l, rt].filter((x) => x >= 0) })
    }
  }
  return out
})
const cols = computed(() => (props.split ? 4 : 2))
const sides = (u: Unit) => [
  { side: 'l', i: u.left },
  { side: 'r', i: u.right },
]

// The blocks selection is made of: a code line, told by its side and number
// (n:15 the new line, o:12 the old one). A split table has both sides.
const bkey = (i: number, side: 'l' | 'r' | '' = '') => {
  const r = rows.value[i]
  return (side === 'l' || (side === '' && r.kind === 'del') ? `o:${r.old}` : `n:${r.new}`)
}
const lineRow = (r: Row) => r.kind === 'add' || r.kind === 'del' || r.kind === 'ctx'
const rowByKey = computed(() => {
  const m = new Map<string, Row>()
  for (const r of rows.value) {
    if (!lineRow(r)) continue
    if (r.new !== null) m.set(`n:${r.new}`, r)
    if (r.old !== null) m.set(`o:${r.old}`, r)
  }
  return m
})

const root = ref<HTMLDivElement>()
// A selection ends with the mouse: a card opens under its last line.
function onUp(e: MouseEvent) {
  if (!props.selectable || !root.value) return
  if ((e.target as HTMLElement).closest('.pq-row, button, input, textarea')) return
  const p = pickSelection(root.value, 'td.code[data-b]')
  if (!p) return
  const rs = [...new Set(p.blocks.map((b) => rowByKey.value.get(b.dataset.b ?? '')).filter((r): r is Row => !!r))]
  if (!rs.length) return
  // New line numbers unless every line is a removed one.
  const side: 'new' | 'old' = rs.some((r) => r.new !== null) ? 'new' : 'old'
  const nums = rs.map((r) => (side === 'new' ? r.new : r.old)).filter((x): x is number => x !== null)
  const code = rs.map((r) => (r.kind === 'add' ? '+' : r.kind === 'del' ? '-' : ' ') + r.text).join('\n')
  window.getSelection()?.removeAllRanges()
  jockey.select({ kind: 'diff', path: props.notePath ?? props.path ?? '', side, from: Math.min(...nums), to: Math.max(...nums), code, quote: p.text })
}

// What sits under the lines: the open card, the explanations, the queued comments, under the row of their last line.
const threads = computed(() => jockey.threadsOf('diff', props.notePath ?? props.path ?? ''))
const rowOf = (a: { side: 'new' | 'old'; to: number }, last = true) => {
  const at = rows.value.flatMap((r, i) => ((a.side === 'new' ? r.new : r.old) === a.to && (a.side === 'new' ? r.kind !== 'del' : r.kind === 'del') ? [i] : []))
  return last ? at[at.length - 1] ?? -1 : at[0] ?? -1
}
const placed = computed(() => {
  const at = new Map<number, ThreadItem[]>()
  const put = (a: { side: 'new' | 'old'; to: number }, it: ThreadItem) => {
    const i = rowOf(a)
    if (i >= 0) at.set(i, [...(at.get(i) ?? []), it])
  }
  threads.value.asks.forEach((a) => put(a, { type: 'ask', ask: a }))
  threads.value.notes.forEach((n) => put(n, { type: 'note', note: n }))
  if (threads.value.comp) put(threads.value.comp, { type: 'comp' })
  return at
})

// The marks on the text: what is selected, explained, commented.
function cellsOf(a: { side: 'new' | 'old'; from: number; to: number }): HTMLElement[] {
  const el = root.value
  if (!el) return []
  const from = rowOf({ side: a.side, to: a.from }, false)
  const to = rowOf(a)
  if (from < 0 || to < 0) return []
  const pre = a.side === 'new' ? 'n:' : 'o:'
  return [...el.querySelectorAll<HTMLElement>('td.code[data-b]')].filter((c) => {
    const i = Number(c.dataset.i)
    return i >= from && i <= to && (!props.split || c.dataset.b!.startsWith(pre))
  })
}
const owner = {}
function mark() {
  const items: MarkItem[] = []
  const add = (a: { side: 'new' | 'old'; from: number; to: number; quote?: string }, cls: MarkClass) => {
    const els = a.quote ? cellsOf(a) : []
    if (els.length) items.push({ els, quote: a.quote!, cls })
  }
  threads.value.asks.forEach((a) => add(a, 'pq-ask'))
  threads.value.notes.forEach((n) => add(n, 'pq-note'))
  if (threads.value.comp ?? threads.value.pending) add((threads.value.comp ?? threads.value.pending)!, 'pq-sel')
  setMarks(owner, items)
}
onMounted(mark)
onUpdated(mark)
watch([threads, rows, () => props.split], () => void nextTick(mark), { flush: 'post' })
onBeforeUnmount(() => clearMarks(owner))
</script>

<template>
  <div ref="root" class="diff" :class="{ selectable, split }" @mouseup="onUp">
    <table>
      <colgroup v-if="split">
        <col class="c-ln" /><col /><col class="c-ln" /><col />
      </colgroup>
      <tbody>
        <template v-for="(u, j) in units" :key="j">
          <tr v-if="u.hunk" class="hunk">
            <td class="ln exp" :colspan="split ? 1 : 1">
              <template v-if="rows[u.left].gap !== undefined">
                <button v-if="rows[u.left].above" class="expand" aria-label="Show more lines above" title="Show more lines above" @click="grow(rows[u.left].gap!, 'up')"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3.5 10 8 5.5l4.5 4.5" /></svg></button>
                <button v-if="rows[u.left].below" class="expand" aria-label="Show more lines below" title="Show more lines below" @click="grow(rows[u.left].gap!, 'down')"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3.5 6 8 10.5 12.5 6" /></svg></button>
              </template>
              <template v-else>⋯</template>
            </td>
            <td class="code" :colspan="split ? 3 : 1">{{ rows[u.left].text }}</td>
          </tr>
          <!-- unified: the line number (none for a removed line), then the line -->
          <tr v-else-if="!split" :class="rows[u.left].kind">
            <td class="ln">{{ rows[u.left].new ?? '' }}</td>
            <td class="code" :data-b="lineRow(rows[u.left]) ? bkey(u.left) : undefined" :data-i="u.left"><template v-if="segs.get(u.left)"><span v-for="(s, k) in segs.get(u.left)" :key="k" :class="s.c">{{ s.t }}</span></template><template v-else>{{ rows[u.left].text }}</template></td>
          </tr>
          <!-- split: the old file on the left, the new on the right -->
          <tr v-else class="srow">
            <template v-for="c in sides(u)" :key="c.side">
              <template v-if="c.i >= 0">
                <td class="ln" :class="[c.side, rows[c.i].kind]">{{ (c.side === 'l' ? (rows[c.i].kind === 'del' ? null : rows[c.i].old) : rows[c.i].new) ?? '' }}</td>
                <td class="code" :class="rows[c.i].kind" :data-b="lineRow(rows[c.i]) ? bkey(c.i, c.side as 'l' | 'r') : undefined" :data-i="c.i"><template v-if="segs.get(c.i)"><span v-for="(s, k) in segs.get(c.i)" :key="k" :class="s.c">{{ s.t }}</span></template><template v-else>{{ rows[c.i].text }}</template></td>
              </template>
              <td v-else class="blank" :class="c.side" colspan="2"></td>
            </template>
          </tr>
          <template v-for="i in u.idx" :key="'n' + i">
            <tr v-if="placed.get(i)" class="pq-row">
              <td :colspan="cols"><ThreadStack :items="placed.get(i)!" /></td>
            </tr>
          </template>
        </template>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.diff {
  width: max-content; /* the scrolling parent scrolls long lines sideways */
  min-width: 100%;
  font-family: var(--mono);
  font-size: var(--fs-12);
  line-height: 1.55;
  tab-size: 4;
}
table {
  border-collapse: collapse;
  min-width: 100%;
}
td {
  padding: 0;
  vertical-align: top;
}
.ln {
  width: 1px;
  padding: 0 6px;
  text-align: right;
  color: var(--faint);
  user-select: none;
  white-space: nowrap;
}
.code {
  padding: 0 12px 0 4px;
  white-space: pre;
}
.add {
  background: var(--add-bg);
}
.del {
  background: var(--del-bg);
}
.expand {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
}
.expand:hover {
  background: var(--hover);
  color: var(--text);
}
.exp {
  white-space: nowrap;
}
.hunk td {
  padding-top: 4px;
  padding-bottom: 4px;
  color: var(--muted);
}
tr.note .code {
  color: var(--muted);
  font-style: italic;
}
/* the cards under a selection */
/* the card stays in view while a long line scrolls the table sideways, as wide as the pop-up allows */
.pq-row > td {
  padding: 4px 0 8px;
}
.pq-row :deep(.stack) {
  position: sticky;
  left: 52px;
  width: min(720px, calc(100cqw - 72px));
}
/* split: two halves of the width, long lines wrapped, a rule between them */
.diff.split {
  width: 100%;
}
.split table {
  width: 100%;
  table-layout: fixed;
}
.split .c-ln {
  width: 44px;
}
.split .code {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.split td.ln.r,
.split td.blank.r {
  border-left: 1px solid var(--border);
}
/* Zed's diff strip: a bar at the left edge of each changed line, 0.275 of
   the line height wide, in the full version-control colour */
.diff tr.add > td:first-child,
.diff tr.del > td:first-child,
.split td.ln.add,
.split td.ln.del {
  position: relative;
}
.diff tr.add > td:first-child::after,
.diff tr.del > td:first-child::after,
.split td.ln.add::after,
.split td.ln.del::after {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 5px;
  background: var(--vc-add);
}
.diff tr.del > td:first-child::after,
.split td.ln.del::after {
  background: var(--vc-del);
}
</style>
