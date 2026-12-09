// Free text selection, in a diff as in a report: which blocks (a code line, a
// paragraph) the mouse selection covers, and where in them it starts and ends.
// The cards of comments and explanations (.pq-slot, .pq-row) are not part of a block's text.

export interface Picked {
  blocks: HTMLElement[] // the blocks the selection touches, in order
  start: number // where it starts in the first one
  end: number // where it ends in the last one
  text: string // what is selected, a line or paragraph per block
}

export function textNodes(el: HTMLElement): Text[] {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement?.closest('.pq-slot, .pq-row') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) })
  const out: Text[] = []
  while (w.nextNode()) out.push(w.currentNode as Text)
  return out
}
export const blockText = (el: HTMLElement) => textNodes(el).map((t) => t.data).join('')

function offsetIn(el: HTMLElement, node: Node, off: number): number {
  const r = document.createRange()
  r.selectNodeContents(el)
  r.setEnd(node, off)
  return r.toString().length
}

/** The selection made inside root, over the blocks matching blockSelector; null when there is none worth a card (collapsed, or under two characters). */
export function pickSelection(root: HTMLElement, blockSelector: string): Picked | null {
  const s = window.getSelection()
  if (!s || s.isCollapsed || !s.rangeCount) return null
  const range = s.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return null
  const blocks = [...root.querySelectorAll<HTMLElement>(blockSelector)].filter((b) => range.intersectsNode(b))
  if (!blocks.length) return null
  const first = blocks[0]
  const last = blocks[blocks.length - 1]
  const start = first.contains(range.startContainer) ? offsetIn(first, range.startContainer, range.startOffset) : 0
  const end = last.contains(range.endContainer) ? offsetIn(last, range.endContainer, range.endOffset) : blockText(last).length
  const parts = blocks.map((b, i) => {
    const t = blockText(b)
    return t.slice(i === 0 ? start : 0, i === blocks.length - 1 ? end : t.length)
  })
  // a block only touched at its edge (a triple click ends at the next block's start) is not part of it
  while (blocks.length > 1 && !parts[parts.length - 1].trim()) (parts.pop(), blocks.pop())
  const text = parts.filter((p) => p.trim()).join('\n').trim()
  if (text.length < 2) return null
  return { blocks, start, end: blocks.length === 1 ? Math.max(end, start) : end, text }
}
