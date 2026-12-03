// Run with `npm test` (Node's own test runner: no extra dependency).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { backgroundTasks, commandFailure, commandLabel, leadIn, runLabel } from './chat.ts'
import type { ChatItem } from './types.ts'

test('a command is labelled by its description, else by a sentence made from it', () => {
  assert.equal(commandLabel({ description: 'Run the tests', command: 'go test ./...' }), 'Run the tests')
  assert.equal(commandLabel({ command: 'go test ./internal/unlock/...' }), 'Run the Go tests')
  assert.equal(commandLabel({ command: 'cd /code/pony-core && ENV=test make test-path TEST_PATH=tests/x.py 2>&1 | tail -40' }), 'Run make test-path')
  assert.equal(commandLabel({ command: 'git diff origin/dev...HEAD --stat | sort | head -20' }), 'Show the diff')
  assert.equal(commandLabel({ command: "cat > /tmp/repro.py <<'EOF'\nimport os\nEOF" }), 'Write repro.py')
  assert.equal(commandLabel({ command: 'sed -n 1,40p internal/app/app.go' }), 'Read app.go')
  assert.equal(commandLabel({ command: 'S=/tmp/x; ls -la $S' }), 'List files')
  assert.equal(commandLabel({ command: 'terraform plan -out=x' }), 'Run terraform plan')
  assert.equal(commandLabel({}), 'Run a command')
})

test('a failed command is tagged with how many things failed', () => {
  assert.equal(commandFailure('FAILED tests/x.py::test_a - assert 0 == 3\n=== 1 failed, 11 passed in 4.82s ==='), '1 failed')
  assert.equal(commandFailure('--- FAIL: TestA (0.00s)\n--- FAIL: TestB (0.00s)\nFAIL'), '2 failed')
  assert.equal(commandFailure('npm ERR! missing script'), 'failed')
  assert.equal(commandFailure(''), 'failed')
})

test('a background task is running until its notification or a stop', () => {
  const it = (o: Partial<ChatItem>): ChatItem => ({ kind: 'text', id: '', text: '', tool: '', input: null, diff: '', isError: false, ...o })
  const items = [
    it({ kind: 'tool', id: 't1', tool: 'Bash', input: { command: 'npm run dev', run_in_background: true }, at: '2026-11-20T10:00:00Z' }),
    it({ kind: 'result', id: 't1', text: 'Command running in background with ID: bg1. Output is being written to: /tmp/x' }),
    it({ kind: 'tool', id: 't2', tool: 'Agent', input: { description: 'Explore the BLE layer', run_in_background: true } }),
    it({ kind: 'result', id: 't2', text: 'Async agent launched successfully.\nagentId: ag1 (internal ID)' }),
    it({ kind: 'tool', id: 't3', tool: 'Bash', input: { command: 'sleep 1' } }),
  ]
  assert.deepEqual(backgroundTasks(items).map((t) => [t.kind, t.name]), [['shell', 'npm run dev'], ['agent', 'Explore the BLE layer']])
  assert.deepEqual(backgroundTasks([...items, it({ kind: 'task', id: 'bg1', tool: 'completed' })]).map((t) => t.name), ['Explore the BLE layer'])
  assert.deepEqual(backgroundTasks([...items, it({ kind: 'tool', tool: 'TaskStop', input: { task_id: 'ag1' } })]).map((t) => t.name), ['npm run dev'])
})

test('a folded run is titled by the sentence before it, else by its first actions', () => {
  assert.equal(leadIn('Find where the unlock retry is triggered'), 'Find where the unlock retry is triggered')
  assert.equal(leadIn('Find the `retry` code.\n'), 'Find the retry code')
  assert.equal(leadIn('Which option do you prefer?'), '')
  assert.equal(leadIn('Base is up to date. Now ask for the title.'), '')
  assert.equal(leadIn('- one\n- two'), '')
  assert.equal(leadIn('x'.repeat(120)), '')
  assert.equal(runLabel(['Read a.kt', 'Edit b.kt']), 'Read a.kt, Edit b.kt')
  assert.equal(runLabel(['Read a', 'Read b', 'Read c', 'Edit d', 'Run the tests']), 'Read a, Read b, Read c, +2 more')
  assert.equal(runLabel([]), 'Thinking')
})
