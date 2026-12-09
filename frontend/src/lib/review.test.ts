// Run with `npm test` (Node's own test runner: no extra dependency).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { commentsText, earlierText, findQuote, whereLong, whereShort } from './review.ts'
import type { Note } from './types.ts'

const diffNote = { id: '1', path: 'internal/unlock/ble.go', side: 'new', from: 15, to: 16, code: '+a()\n+b()', text: 'Why?' } as Note
const reportNote = { id: '2', kind: 'report', path: 'IMPLEMENT-1.md', side: 'new', from: 4, to: 4, code: '', quote: 'Added withRetry\nwith backoff', text: 'Say how long.' } as Note

test('comments are put to a step by their file and lines, or the report passage', () => {
  assert.equal(commentsText([diffNote]), '### internal/unlock/ble.go, lines 15–16\n```diff\n+a()\n+b()\n```\nWhy?')
  assert.equal(commentsText([reportNote]), '### IMPLEMENT-1.md (report)\n> Added withRetry\n> with backoff\nSay how long.')
  assert.equal(commentsText([{ ...diffNote, from: 15, to: 15, side: 'old' } as Note]).split('\n')[0], '### internal/unlock/ble.go, line 15 (removed lines)')
})

test('a selection is named for a person and for Claude', () => {
  const a = { kind: 'diff', path: 'a/b/ble.go', side: 'new', from: 15, to: 17, quote: '' } as const
  assert.equal(whereShort(a), 'ble.go:15–17')
  assert.equal(whereShort({ ...a, from: 3, to: 3, side: 'old' }), 'ble.go:−3')
  assert.equal(whereShort({ kind: 'report', path: 'R.md', side: 'new', from: 0, to: 0, quote: 'Added withRetry helper with exponential backoff and more' }), '“Added withRetry helper with exp…”')
  assert.equal(whereLong(a), 'From the diff of a/b/ble.go, lines 15–17:')
  assert.equal(whereLong({ ...a, kind: 'report', path: 'R.md' }), 'From the report R.md:')
})

test('the thread so far goes before a follow-up', () => {
  assert.equal(earlierText([]), '')
  assert.equal(
    earlierText([
      { role: 'user', text: 'why?', state: 'done' },
      { role: 'ai', text: 'because', state: 'done' },
      { role: 'ai', text: '', state: 'busy' },
    ]),
    '\n\nEarlier in this thread:\nMe: why?\nYou: because',
  )
})

test('a quote is found across blocks, even when whitespace was collapsed', () => {
  const blocks = ['return withRetry(ctx, c.cfg.RetryBudget, func() error {', '\treturn c.send(ctx, cmdUnlock)', '})']
  assert.deepEqual(findQuote(blocks, 'RetryBudget, func() error {\n\treturn c.send'), { from: { i: 0, off: 28 }, to: { i: 1, off: 14 } })
  assert.deepEqual(findQuote(blocks, 'func() error { return c.send'), { from: { i: 0, off: 41 }, to: { i: 1, off: 14 } })
  assert.deepEqual(findQuote(['one', 'two'], 'two'), { from: { i: 1, off: 0 }, to: { i: 1, off: 3 } })
  assert.equal(findQuote(blocks, 'not there'), null)
  assert.equal(findQuote(blocks, '  '), null)
})
