// What a comment or an explanation is about (text selected in a diff or in a
// report) and how it is put to Claude. No DOM here: see freeselect.ts and marks.ts.
import type { Note } from './types'

export type Kind = 'diff' | 'report'

/** Text selected in a diff (a file's lines) or in a report (a passage, by the index of its paragraph). */
export interface Anchor {
  kind: Kind
  path: string // the file, or the report's file
  side: 'new' | 'old' // which line numbers from and to are
  from: number
  to: number
  code: string // a diff's lines, with their +, - or space; a report's passage
  quote: string // the text selected
}

export interface Msg {
  role: 'user' | 'ai'
  text: string
  state: 'busy' | 'done' | 'error'
}

/** An explanation: a thread of questions and answers. Claude only reads, nothing is saved. */
export interface Ask extends Anchor {
  id: string
  step: string // the step whose session answers
  thread: Msg[]
  open?: boolean // set by a click; else the newest is open
}

/** The card open under a selection, to explain it or to comment on it. */
export interface Composer {
  sel: Anchor
  mode: 'explain' | 'comment'
  text: string
}

let seq = 0
export const newId = () => Date.now().toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 5)

const span = (a: Pick<Anchor, 'from' | 'to' | 'side'>) => (a.from === a.to ? `line ${a.to}` : `lines ${a.from}–${a.to}`) + (a.side === 'old' ? ' (removed lines)' : '')
const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

/** Where a selection is, for a person: "ble.go:15–17", "IMPLEMENT-1.md". */
export function whereShort(a: Pick<Anchor, 'kind' | 'path' | 'from' | 'to' | 'side' | 'quote'>): string {
  if (a.kind === 'report') return `“${short(a.quote.replace(/\s+/g, ' '), 32)}”`
  const name = a.path.slice(a.path.lastIndexOf('/') + 1)
  return `${name}:${a.side === 'old' ? '−' : ''}${a.from === a.to ? a.to : `${a.from}–${a.to}`}`
}

/** Where a selection is, for Claude. */
export function whereLong(a: Pick<Anchor, 'kind' | 'path' | 'from' | 'to' | 'side'>): string {
  return a.kind === 'report' ? `From the report ${a.path}:` : `From the diff of ${a.path}, ${span(a)}:`
}

/** The user's comments, as the guidance of the step they are sent to. */
export function commentsText(notes: Note[]): string {
  return notes
    .map((n) =>
      n.kind === 'report'
        ? `### ${n.path} (report)\n${(n.quote || n.code).split('\n').map((l) => '> ' + l).join('\n')}\n${n.text}`
        : `### ${n.path}, ${span(n)}\n\`\`\`diff\n${n.code}\n\`\`\`\n${n.text}`,
    )
    .join('\n\n')
}

/** The questions and answers of a thread so far, to put before a follow-up (the side question keeps nothing). */
export function earlierText(thread: Msg[]): string {
  const done = thread.filter((m) => m.state === 'done')
  if (!done.length) return ''
  return '\n\nEarlier in this thread:\n' + done.map((m) => (m.role === 'user' ? 'Me: ' : 'You: ') + m.text).join('\n')
}

/** Where a quote starts and ends in a list of blocks of text (a block per line or paragraph, read as joined by newlines). */
export interface Spot {
  i: number // the block
  off: number // the offset in it
}
export function findQuote(blocks: string[], quote: string): { from: Spot; to: Spot } | null {
  if (!quote.trim()) return null
  const text = blocks.join('\n')
  let start = text.indexOf(quote)
  let len = quote.length
  if (start < 0) {
    // the selection may have collapsed a run of spaces: compare with runs of whitespace as one
    const idx: number[] = []
    let flat = ''
    for (let k = 0; k < text.length; k++) {
      if (/\s/.test(text[k])) {
        if (flat.endsWith(' ')) continue
        flat += ' '
      } else flat += text[k]
      idx.push(k)
    }
    const q = quote.replace(/\s+/g, ' ').trim()
    const at = flat.indexOf(q)
    if (at < 0) return null
    start = idx[at]
    len = idx[at + q.length - 1] + 1 - start
  }
  const spot = (pos: number, atEnd: boolean): Spot => {
    let base = 0
    for (let i = 0; i < blocks.length; i++) {
      const end = base + blocks[i].length
      if (pos < end || (atEnd && pos === end)) return { i, off: pos - base }
      base = end + 1
    }
    return { i: blocks.length - 1, off: blocks[blocks.length - 1].length }
  }
  return { from: spot(start, false), to: spot(start + len, true) }
}

/** What the cards under a line or a paragraph are: the open card, an explanation, a queued comment. */
export type ThreadItem = { type: 'comp' } | { type: 'ask'; ask: Ask } | { type: 'note'; note: Note }
