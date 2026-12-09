<script setup lang="ts">
// Comments and explanations on a rendered report, which is HTML Jockey does not
// draw itself: this tags its paragraphs, items and code, takes the selection
// made over them, puts a card under the paragraph a selection ends in (teleported
// into a slot placed there), and marks the text. Renders nothing itself.
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { pickSelection, blockText } from '../../lib/freeselect'
import { clearMarks, setMarks, type MarkClass, type MarkItem } from '../../lib/marks'
import type { ThreadItem } from '../../lib/review'
import { jockey } from '../../lib/state'
import { setFold } from '../../lib/fold'
import ThreadStack from './ThreadStack.vue'

const props = defineProps<{ root: HTMLElement | null | undefined; path: string }>()

const BLOCKS = 'p, li, pre:not(.mermaid), h1, h2, h3, h4'
let blocks: HTMLElement[] = []
function tag() {
  const root = props.root
  blocks = []
  if (!root) return
  root.querySelectorAll<HTMLElement>(BLOCKS).forEach((el) => {
    if (el.closest('.pq-slot, .diagram-fig, .mermaid-fig, table') || el.querySelector('p, li, pre')) return
    el.dataset.b = String(blocks.length)
    blocks.push(el)
  })
}

// A selection ends with the mouse.
function onUp(e: MouseEvent) {
  const root = props.root
  if (!root || (e.target as HTMLElement).closest('.pq-slot, button, input, textarea')) return
  tag()
  const p = pickSelection(root, '[data-b]')
  if (!p) return
  const from = Number(p.blocks[0].dataset.b)
  const to = Number(p.blocks[p.blocks.length - 1].dataset.b)
  window.getSelection()?.removeAllRanges()
  jockey.select({ kind: 'report', path: props.path, side: 'new', from, to, code: p.text, quote: p.text })
}

// The block a selection ends in: the one that was, unless the report was rewritten; then where the quote is now.
function blockOf(a: { to: number; quote?: string }): number {
  const last = (a.quote ?? '').split('\n').filter((l) => l.trim()).pop()?.trim()
  if (!last) return Math.min(a.to, blocks.length - 1)
  if (blocks[a.to] && blockText(blocks[a.to]).includes(last)) return a.to
  const i = blocks.findIndex((b) => blockText(b).includes(last))
  return i >= 0 ? i : Math.min(a.to, blocks.length - 1)
}

interface Slot {
  idx: number
  el: HTMLElement
  items: ThreadItem[]
}
const slots = ref<Slot[]>([])
function sync() {
  const root = props.root
  tag()
  const t = jockey.threadsOf('report', props.path)
  const at = new Map<number, ThreadItem[]>()
  const put = (a: { to: number; quote?: string }, it: ThreadItem) => {
    if (!blocks.length) return
    const i = blockOf(a)
    at.set(i, [...(at.get(i) ?? []), it])
  }
  t.asks.forEach((a) => put(a, { type: 'ask', ask: a }))
  t.notes.forEach((n) => put(n, { type: 'note', note: n }))
  if (t.comp) put(t.comp, { type: 'comp' })
  const next: Slot[] = []
  for (const [idx, items] of at) {
    const blk = blocks[idx]
    if (!blk || !root) continue
    let el = root.querySelector<HTMLElement>(`.pq-slot[data-for="${idx}"]`)
    if (!el) {
      el = document.createElement('div')
      el.className = 'pq-slot'
      el.dataset.for = String(idx)
      const fold = blk.closest<HTMLElement>('.fold')
      if (fold) setFold(fold, true) // a folded file entry opens on a new card, so it is seen
    }
    // inside a list item, after its text; else after the block
    if (blk.tagName === 'LI') {
      if (el.parentElement !== blk) blk.append(el)
    } else if (el.previousElementSibling !== blk) blk.after(el)
    next.push({ idx, el, items })
  }
  root?.querySelectorAll<HTMLElement>('.pq-slot').forEach((e) => {
    if (!next.some((s) => s.el === e)) e.remove()
  })
  slots.value = next
  mark()
}

const owner = {}
function mark() {
  const t = jockey.threadsOf('report', props.path)
  const items: MarkItem[] = []
  const add = (a: { from: number; to: number; quote?: string }, cls: MarkClass) => {
    if (!a.quote || !blocks.length) return
    const i = blockOf(a)
    items.push({ els: blocks.slice(Math.max(0, i - Math.max(0, a.to - a.from)), i + 1), quote: a.quote, cls })
  }
  t.asks.forEach((a) => add(a, 'pq-ask'))
  t.notes.forEach((n) => add(n, 'pq-note'))
  const sel = t.comp ?? t.pending
  if (sel) add(sel, 'pq-sel')
  setMarks(owner, items)
}

let mo: MutationObserver | undefined
function watchRoot() {
  mo?.disconnect()
  const root = props.root
  if (!root) return
  root.addEventListener('mouseup', onUp)
  mo = new MutationObserver((muts) => {
    // the report drawn again (its text, the theme): the slots went with it
    if (muts.every((m) => [...m.addedNodes, ...m.removedNodes].every((n) => (n as HTMLElement).classList?.contains('pq-slot')))) return
    void nextTick(sync)
  })
  mo.observe(root, { childList: true })
  sync()
}
watch(() => props.root, (now, was) => {
  was?.removeEventListener('mouseup', onUp)
  watchRoot()
})
watch(() => [jockey.asks.length, jockey.composer, jockey.composer?.sel, jockey.selection, jockey.queued.length, jockey.viewTask?.notes], () => void nextTick(sync), { flush: 'post' })
onMounted(watchRoot)
onBeforeUnmount(() => {
  props.root?.removeEventListener('mouseup', onUp)
  mo?.disconnect()
  clearMarks(owner)
  props.root?.querySelectorAll('.pq-slot').forEach((e) => e.remove())
})
</script>

<template>
  <Teleport v-for="s in slots" :key="s.idx" :to="s.el"><ThreadStack :items="s.items" /></Teleport>
</template>
