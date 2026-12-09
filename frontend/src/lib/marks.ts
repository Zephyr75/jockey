// Marks on the text itself, with the CSS Custom Highlight API: the selection
// a card is open on, the parts that were explained (violet underline), the
// parts commented (blue underline). They need no change to the DOM, so a
// diff that redraws keeps them once they are set again. Without the API
// there are no marks and everything else works.
import { blockText, textNodes } from './freeselect'
import { findQuote } from './review'

export type MarkClass = 'pq-sel' | 'pq-ask' | 'pq-note'
export interface MarkItem {
  els: HTMLElement[] // the blocks, in order
  quote: string
  cls: MarkClass
}

interface Reg {
  set(name: string, h: unknown): void
  delete(name: string): void
}
const reg: Reg | undefined = (CSS as unknown as { highlights?: Reg }).highlights
const Highlight = (window as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight
const owners = new Map<object, Map<MarkClass, Range[]>>()

function pointAt(el: HTMLElement, off: number): [Node, number] {
  let at = 0
  const nodes = textNodes(el)
  for (const n of nodes) {
    if (off <= at + n.data.length) return [n, off - at]
    at += n.data.length
  }
  const last = nodes[nodes.length - 1]
  return last ? [last, last.data.length] : [el, 0]
}

function rangeOf(it: MarkItem): Range | null {
  const f = findQuote(it.els.map(blockText), it.quote)
  if (!f) return null
  const r = document.createRange()
  r.setStart(...pointAt(it.els[f.from.i], f.from.off))
  r.setEnd(...pointAt(it.els[f.to.i], f.to.off))
  return r
}

function rebuild() {
  if (!reg || !Highlight) return
  for (const cls of ['pq-sel', 'pq-ask', 'pq-note'] as MarkClass[]) {
    const all = [...owners.values()].flatMap((m) => m.get(cls) ?? [])
    if (all.length) reg.set(cls, new Highlight(...all))
    else reg.delete(cls)
  }
}

/** Where the selected text ends on screen (the last line of the selection), for the toolbar under it; null when it is not drawn. */
export function selectionRect(): DOMRect | null {
  const all = [...owners.values()].flatMap((m) => m.get('pq-sel') ?? [])
  const r = all[all.length - 1]
  if (!r) return null
  const rects = r.getClientRects()
  return rects.length ? rects[rects.length - 1] : null
}

/** Sets the marks of one owner (a diff, a report): what it had before is replaced. */
export function setMarks(owner: object, items: MarkItem[]) {
  if (!reg || !Highlight) return
  const m = new Map<MarkClass, Range[]>()
  for (const it of items) {
    const r = it.els.length ? rangeOf(it) : null
    if (r) m.set(it.cls, [...(m.get(it.cls) ?? []), r])
  }
  owners.set(owner, m)
  rebuild()
}
export function clearMarks(owner: object) {
  if (owners.delete(owner)) rebuild()
}
