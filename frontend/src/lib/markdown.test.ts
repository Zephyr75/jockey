// Run with `npm test` (Node's own test runner: no extra dependency).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compactTables, render, summary } from './markdown.ts'

test('a report summary names its first section TLDR', () => {
  assert.deepEqual(summary('## TL;DR\n\nIt retries.\n\n## Files\n\n- a.go'), [{ label: 'TLDR', md: 'It retries.' }])
  assert.deepEqual(summary('**TLDR**: It retries.\n\nMore.'), [{ label: 'TLDR', md: 'It retries.' }])
})

test('a plan summary has its Options as small blocks, not a table', () => {
  const table = [
    '| Option | Pros | Cons | Size |',
    '|---|---|---|---|',
    '| A. In the client | One place | Each platform repeats it | +40 / -5 |',
    '| B. In the gateway | Old apps benefit | Hides failures | +120 / -10 |',
  ].join('\n')
  const plan = [
    '**TLDR**: Retry the handshake.',
    '## Options',
    table,
    'A is recommended.',
    '## Files',
    '- a.go',
  ].join('\n\n')
  const opts = summary(plan).find((p) => p.label === 'Options')!.md
  assert.ok(!opts.includes('|'), opts)
  assert.match(opts, /\*\*A\. In the client\*\* · \+40 \/ -5\n\n- \*\*Pros:\*\* One place\n- \*\*Cons:\*\* Each platform repeats it/)
  assert.match(opts, /\*\*B\. In the gateway\*\* · \+120 \/ -10/)
  assert.match(opts, /A is recommended\./)
})

test('compactTables leaves everything else as it is', () => {
  const md = 'Before\n\n- a | b\n- c\n\nAfter'
  assert.equal(compactTables(md), md)
})

test('in the chat, a paragraph led by a bold TLDR or ELI5 is set apart', () => {
  const md = 'Done.\n\n**ELI5**: Two knocks.\n\n**TLDR:** Fixed.\n\nA **TLDR** inside a sentence.'
  const out = render(md, { lead: true })
  assert.match(out, /<p class="eli5"><strong>ELI5<\/strong>/)
  assert.match(out, /<p class="tldr"><strong>TLDR:<\/strong>/)
  assert.equal(out.match(/class="/g)?.length, 2)
  assert.doesNotMatch(render(md), /class="(tldr|eli5)"/)
})

test('a picture\'s two images show one per theme, and in the dark theme only the dark one', () => {
  const md = '![d](/gh-file?u=x#gh-dark-mode-only)![l](/gh-file?u=x#gh-light-mode-only)'
  assert.match(render(md, { dark: true }), /<img src="\/gh-file\?u=x" alt="d"/)
  assert.doesNotMatch(render(md, { dark: true }), /alt="l"/)
  assert.match(render(md, { dark: false }), /alt="l"/)
  assert.doesNotMatch(render(md, { dark: false }), /alt="d"/)
})
