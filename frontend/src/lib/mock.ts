// Browser-only stand-in for the Go service, using the UI preview's data as
// fixtures. It mirrors internal/app/views.go closely enough to click through
// every screen; it never touches git, gh or Claude Code.

import type { Api } from './api'
import { afterOf, unsuccessful, type Message, type CICheck, type Agent, type Artifact, type Context, type Next, type Project, type Settings, type Step, type Task, type StatusKind, type Note, type Todo, type ChatItem, type Feedback } from './types'

type Handler = (data: any) => void
const listeners = new Map<string, Set<Handler>>()
export function on(event: string, fn: Handler) {
  if (!listeners.has(event)) listeners.set(event, new Set())
  listeners.get(event)!.add(fn)
  return () => listeners.get(event)!.delete(fn)
}
function emit(event: string, data: unknown) {
  listeners.get(event)?.forEach((fn) => fn(data))
}

const projects: Project[] = [
  { id: 'core', name: 'pony-core', path: '~/code/pony/pony-core', repo: 'pony-org/pony-core', baseBranch: 'main', worktreesDir: '.worktrees', commonIssues: false },
  { id: 'rider', name: 'pony-rider-app', path: '~/code/pony/rider-app', repo: 'pony-org/rider-app', baseBranch: 'develop', worktreesDir: '.worktrees', commonIssues: false },
  { id: 'infra', name: 'pony-infra', path: '~/code/pony/infra', repo: 'pony-org/infra', baseBranch: 'main', worktreesDir: '.worktrees', commonIssues: false },
]
// The names an agent gave the tasks (the others show their titles).
const NAMES: Record<string, string> = { 'core:4361': 'Ceil ride prices to the minute', 'core:4356': 'BLE unlock retry', 'infra:214': 'Telemetry node pool', 'infra:219': 'Ingestion lag alert', 'core:4390': 'Region config cache' }
// The steps whose Claude Code asks to trust its folder: add one from the console to see the card.
export const mockTrusting = new Set<string>()
const ISSUE_TITLES: Record<string, string> = { '1190': 'Pause rides when the battery drops under 5%', '4356': 'Retry BLE unlock on flaky connections' }

const agents: Agent[] = [
  { id: 'plan', name: 'Plan', command: '/jockey:plan {task} -- {guidance}', model: 'sonnet', trigger: 'manual', writes: 'PLAN.md', revert: false, rerun: false, choose: true, builtin: false, ignoreRules: false, showDiff: false, fullDiff: false, sisters: true, allow: [], next: ['impl', 'discuss'], effort: 'xhigh', onFail: ['plan'],
    instructions: 'Read the task source: the GitHub issue, the description, or both.\nExplore the repo and decide an approach.\nWrite PLAN.md with Goal, Approach (a mermaid flowchart), Files and Out of scope.\nDo not edit code. End with front matter status: done.' },
  { id: 'impl', name: 'Implement', command: '/jockey:implement {task} -- {guidance}', model: 'opus', trigger: 'manual', writes: 'IMPLEMENT-{n}.md', revert: true, rerun: false, choose: false, builtin: false, ignoreRules: false, showDiff: true, fullDiff: false, sisters: true, allow: [], next: [], effort: 'xhigh', onFail: ['impl', 'discuss', 'plan'],
    instructions: 'Read PLAN.md, and the newest REVIEW-n.md, TEST-n.md and FEEDBACK-n.md when they exist.\nImplement the plan in this worktree and run the relevant tests.\nDo not commit: Jockey commits your changes when the Review step ends.\nWrite IMPLEMENT-{n}.md with Changes, Tests and Notes for the reviewer. End with status: done.' },
  { id: 'discuss', name: 'Discuss', command: '/jockey:discuss {task} -- {guidance}', model: 'opus', trigger: 'manual', writes: 'DISCUSS-{n}.md', revert: true, rerun: false, choose: false, builtin: false, ignoreRules: false, showDiff: true, fullDiff: false, sisters: true, allow: [], next: ['review', 'impl'], effort: 'xhigh', onFail: ['discuss', 'impl'],
    instructions: 'This step is a conversation: implement the plan together with the user.\nOnly when the user says the work is done, write DISCUSS-{n}.md: What changed, Files, Notes for the reviewer.\nEnd with status: done.' },
  { id: 'review', name: 'Review', command: '/jockey:review {task}', model: 'opus', trigger: 'after:impl', writes: 'REVIEW-{n}.md', revert: false, rerun: true, choose: false, builtin: false, ignoreRules: false, showDiff: false, fullDiff: false, sisters: false, allow: [], next: ['test', 'impl', 'discuss'], effort: 'xhigh', onFail: ['impl', 'discuss'],
    instructions: 'Review the uncommitted changes in this worktree (git status, git diff HEAD) against PLAN.md.\nWrite REVIEW-{n}.md with the findings, most important first. End with status: done if the changes are ready, or status: failed if they need changes.\nNever edit code, and do not commit: Commit and push commits once the tests pass.' },
  { id: 'test', name: 'Test', command: '/jockey:test {task} -- {guidance}', model: 'sonnet', trigger: 'manual', writes: 'TEST-{n}.md', revert: false, rerun: false, choose: false, builtin: false, ignoreRules: false, showDiff: false, fullDiff: false, sisters: false, allow: [], next: ['push', 'impl', 'discuss'], effort: 'xhigh', onFail: ['impl', 'discuss'],
    instructions: 'Read PLAN.md, the IMPLEMENT files and the REVIEW files.\nWrite tests for the reviewed changes, following the repo\'s test conventions.\nRun them. Change only tests, never the code under test.\nWrite TEST-{n}.md with Tests added, How to run and Results. End with status: done.' },
  { id: 'push', name: 'Push', command: '/jockey:push {task}', model: 'haiku', trigger: 'manual', writes: 'PUSH.md', revert: false, rerun: false, choose: false, builtin: false, ignoreRules: true, showDiff: false, fullDiff: false, sisters: false, allow: [], next: ['impl', 'discuss'], effort: 'xhigh', onFail: [],
    instructions: 'First rebase on origin/{base} when it has new commits (git rebase --autostash); on a conflict, abort and end with status: failed.\nWrite PUSH.md: a title line, then a body summarising PLAN.md and the IMPLEMENT files.\nAdd Closes #{issue} when the task has an issue.\nDo not push: Jockey pushes, opens the PR and collects the Copilot review.' },
]

const context: Record<string, Context> = {
  general: { id: 'general', text: '# General context\n- Match the style already in the repo; no new dependencies without asking.\n- Never commit or push: Jockey does it.\n- Artifacts go to $JOCKEY_RUN_DIR and start with YAML front matter.\n- Prefer small diffs; explain trade-offs in the artifact, not in code comments.\n', claudeMd: false, knowledge: '' },
  core: { id: 'core', text: '# pony-core\n- Go services live in internal/<domain>.\n- Run go test ./internal/<domain>/... before writing IMPLEMENT.\n- Rider-facing errors go through internal/errs.\n', claudeMd: true, knowledge: '' },
  rider: { id: 'rider', text: '# pony-rider-app\n- React Native, TypeScript strict.\n- UI copy lives in src/i18n; never hardcode strings.\n- Run pnpm test <area> before writing IMPLEMENT.\n', claudeMd: true, knowledge: '' },
  infra: { id: 'infra', text: '# pony-infra\n- Terraform 1.9, azurerm provider.\n- Never run terraform apply; validate and plan only.\n- Tag every resource with team = mobility.\n', claudeMd: false, knowledge: '' },
}

let mockSynced = false
let others: Todo[] = [{ id: 'o1', text: 'Update the Slack profile picture', done: false }]

const settings: Settings = {
  config: {
    appearance: { theme: 'fleet', mode: 'dark', uiFont: 'Geist', uiFontSize: 13, termFont: 'Geist Mono', termFontSize: 12.5, sessionView: 'terminal' },
    zedCommand: 'zed', claudeCommand: 'claude', maxLiveSessions: 6, notifications: true, maxTabs: 5, branchPrefix: 'ar-', issuesRepo: '', foldWords: ['package-lock.json', 'go.sum', '.min.', 'node_modules', 'generated'],
    rules: 'Never edit generated files under gen/.\nRun the tests you touched before writing the artifact.', projects,
  },
  agents, context,
  defaults: agents.map((a) => ({ ...a, model: a.id === 'impl' ? 'sonnet' : a.model })),
  keymap: { toggleLeft: ['Alt+E'], toggleRight: ['Alt+A'], messages: ['Alt+S'], close: ['Escape'] },
  prompts: [
    { id: 'step', name: 'How a step works', where: "Every agent's system prompt, after the Jockey step block", vars: '', skill: '', default: '# How a step works\n- Work from the guidance, then the step this one follows.', text: '# How a step works\n- Work from the guidance, then the step this one follows.' },
    { id: 'diffNotes', name: 'Comments', where: 'The guidance of the step that Implement or Discuss starts from your comments', vars: '{comments}', skill: '', default: 'Address my comments, one by one.\n\n{comments}', text: 'Address my comments, one by one.\n\n{comments}' },
    { id: 'explain', name: 'Explain a selection', where: 'The side question Explain asks', vars: '{where} {quote} {question} {earlier}', skill: '', default: 'Explain this to me.\n\n{where}\n{quote}\n\n{question}{earlier}', text: 'Explain this to me.\n\n{where}\n{quote}\n\n{question}{earlier}' },
    { id: 'regressionTests', name: 'regtests', where: "Run pony-core's regression tests on the local stack, an offline copy of QA in Docker, and report each suite's result. Never against QA or prod.", vars: '', skill: 'regtests', default: '# Regression tests\nRun make regtest-local.', text: '# Regression tests\nRun make regtest-local.' },
  ],
  dir: '~/.jockey',
}

interface Fx {
  goal?: string; files?: string[]; grep?: string; test?: string; testOut?: string; flow?: string[]
  diff?: [string, string][]; changes?: string[]; findings?: string[]; copilot?: string[]; options?: boolean // the plan lists options
}
interface MockStep { starred?: boolean; key: string; agent: string; n: number; state: Step['state']; guide?: string; session: string; sha?: string; verdict?: string; manual?: boolean }
interface MockTask { starred?: boolean; inactive?: boolean; hidden?: boolean; step?: number; feedback?: Feedback[]; rejected?: Task['rejected']; sisterOf?: string[]; sister?: boolean; part?: string; notes?: Note[]; todos?: Todo[]; labels?: string[]; draft?: boolean; checks?: CICheck[]; id: string; project: string; issue: string; slug: string; title: string; description: string; branch?: string; archived?: boolean; pr?: number; prState?: string; release?: string; archivedOn?: string; steps: MockStep[]; fx: Fx; removed?: boolean }

const RUNS = 'https://github.com/pony-org/pony-infra/actions/runs'
function fb(id: string, author: string, path: string, line: number, body: string, more: Partial<Feedback> = {}): Feedback {
  return { id, author, path, line, body, outdated: false, resolvedBy: '', url: `https://github.com/pony-org/pony-infra/pull/71#discussion_r${id.slice(1)}00`, replies: [], ...more }
}

const T: MockTask[] = [
  { id: 'core:4356', project: 'core', issue: '4356', slug: '4356', title: 'Retry BLE unlock on flaky connections', description: '',
    fx: { goal: 'Unlock requests fail on scooters with older BLE firmware when the first connection attempt drops. Add bounded retries with backoff before surfacing an error to the rider.',
      files: ['internal/unlock/ble.go', 'internal/unlock/retry.go', 'internal/unlock/ble_test.go'], grep: 'UnlockVehicle', test: 'go test ./internal/unlock/...', testOut: 'ok   pony-core/internal/unlock   1.84s',
      flow: ['Unlock request', 'Connect over BLE', 'Connected?', 'Retry with backoff, max N', 'Return unlock result'],
      diff: [['+', 'func withRetry(ctx context.Context, budget int, fn func() error) error {'], ['+', '\tbackoff := 200 * time.Millisecond'], ['-', '\treturn conn.Unlock(ctx)'], ['+', '\treturn withRetry(ctx, cfg.RetryBudget, func() error { return conn.Unlock(ctx) })']],
      changes: ['Added withRetry helper with exponential backoff', 'Unlock path wraps the BLE call in withRetry', 'Tests for success after one drop'],
      findings: ['Retry budget is hardcoded to 3, should come from config', 'Backoff ignores context cancellation', 'No test for the exhausted-budget path'] },
    steps: [
      { key: 'plan-1', agent: 'plan', n: 1, state: 'done', guide: 'focus on scooters with old firmware', session: '1a9e42c0' },
      { key: 'impl-1', agent: 'impl', n: 1, state: 'done', session: '5d02ab17' },
      { key: 'review-1', agent: 'review', n: 1, state: 'done', sha: 'b7c41d9', verdict: 'failed', session: 'c83f0e55' },
      { key: 'impl-2', agent: 'impl', n: 2, state: 'running', guide: 'keep the retry budget configurable, default 3', session: '7f3c91d4' },
    ] },
  { sisterOf: ['infra:221', 'rider:1188'], step: 1, starred: true,
    todos: [{ id: 'r1', text: 'Deploy pony-core 4361, then check the rounding on the pricing dashboard', done: false, auto: true, num: '1' }, { id: 'r2', text: 'Release pony-rider-app 1188 once core is live', done: false, auto: true, num: '2' }, { id: 'r3', text: 'Ask support to retest the per-minute invoices', done: false, urgent: true }],
    notes: [
      { id: 'm-infra-1', kind: 'message', sender: 'infra:221', senderName: 'pony-infra', urgent: true, path: '', side: 'new', from: 0, to: 0, code: '', text: 'The tariff module has no per-region override yet. Should the rounding default to ceil for every region, or must each region set it?' },
      { id: 'n-core-1', kind: 'diff', path: 'internal/unlock/ble.go', side: 'new', from: 46, to: 46, code: '+\tc.cfg = defaultConfig()', quote: 'c.cfg = defaultConfig()', text: 'Load the config once per process, not on every dial.' },
    ],
    part: 'makes per-minute ceiling rounding the single rule', id: 'core:4361', project: 'core', issue: '4361', slug: '4361', title: 'Per-minute pricing rounding', description: 'Keep the per-minute rule identical to the B2B tariff.',
    fx: { goal: 'Ride prices are rounded per second in one code path and per minute in another. Make per-minute ceiling rounding the single rule.',
      files: ['internal/pricing/minute.go', 'internal/pricing/minute_test.go'], grep: 'RoundDuration', test: 'go test ./internal/pricing/...', testOut: 'ok   pony-core/internal/pricing   0.62s',
      flow: ['Ride ends', 'Compute duration', 'Ceil to minute', 'Apply tariff'], diff: [['-', '\tsecs := d.Seconds()'], ['+', '\tmins := decimal.NewFromFloat(d.Minutes()).Ceil()']],
      changes: ['Single RoundDuration helper', 'Removed per-second path', 'Table tests for 0s, 59s, 60s, 61s'], findings: ['Rounding uses decimal.Ceil consistently', 'Zero-length ride is covered', 'Nothing blocking'] },
    steps: [
      { key: 'plan-1', agent: 'plan', n: 1, state: 'done', session: '2b77e010' },
      { key: 'impl-1', agent: 'impl', n: 1, state: 'done', session: '44e1c9b2', starred: true },
      { key: 'review-1', agent: 'review', n: 1, state: 'done', sha: '91aa0f3', verdict: '', session: 'e0c5d7a8' },
      { key: 'explain-1', agent: 'explain', n: 1, state: 'done', session: 'f1e2d3c4' },
    ] },
  { sisterOf: ['infra:212'], sister: true, part: 'batches the telemetry rows per vehicle', id: 'core:4370', project: 'core', issue: '4370', slug: '4370', title: 'Batch battery telemetry ingestion', description: '',
    fx: { goal: 'Telemetry rows are inserted one by one. Batch them per vehicle every 5 seconds to cut database writes.', files: ['internal/telemetry/ingest.go', 'internal/telemetry/batch.go'],
      grep: 'InsertTelemetry', test: 'go test -race ./internal/telemetry/...', flow: ['Telemetry message', 'Buffer per vehicle', 'Flush on 5s or 500 rows', 'Bulk insert'],
      diff: [['+', 'type batcher struct {'], ['+', '\tbuf map[string][]Row'], ['-', '\tdb.InsertTelemetry(ctx, row)']], changes: ['New batcher with time and size flush'] },
    steps: [
      { key: 'plan-1', agent: 'plan', n: 1, state: 'done', session: '9c1d3e66' },
      { key: 'impl-1', agent: 'impl', n: 1, state: 'approval', session: 'aa20f4b1' },
    ] },
  { id: 'core:local-heatmap', project: 'core', issue: '', slug: 'local-heatmap', title: 'Fleet rebalancing heatmap endpoint',
    description: 'Add GET /fleet/heatmap returning vehicle density per H3 cell for the ops dashboard.', fx: {}, steps: [] },
  { hidden: true, sisterOf: ['core:4361', 'infra:221'], sister: true, step: 2, part: 'shows the price per minute in the ride summary', id: 'rider:1188', project: 'rider', issue: '4361', slug: '4361', title: 'Show the per-minute price in the ride summary', description: '',
    fx: { goal: 'Show the price per minute in the ride summary, from price_per_minute_cents.', files: ['src/ride/Summary.tsx', 'src/ride/usePrice.ts'],
      grep: 'useUnlock', test: 'pnpm test unlock', testOut: 'Tests  12 passed', flow: ['Tap unlock', 'Show progress sheet', 'Retry event from API', 'Update attempt count', 'Success or error state'] },
    steps: [] },
  { sisterOf: ['core:4361', 'rider:1188'], sister: true, inactive: true, step: 1, part: 'adds the rounding rule to the tariff config', id: 'infra:221', project: 'infra', issue: '4361', slug: '4361', title: 'Tariff rounding setting per region', description: '', pr: 74, prState: 'merged', release: 'main',
    fx: { goal: 'The tariff module rounds per second. Add a rounding setting, ceil to the minute by default.', files: ['modules/pricing/tariffs.tf', 'modules/pricing/variables.tf'], test: 'terraform validate', testOut: 'Success! The configuration is valid.',
      diff: [['+', 'variable "rounding" {'], ['+', '  default = "ceil_minute"']] },
    steps: [
      { key: 'plan-1', agent: 'plan', n: 1, state: 'done', session: '0a7c3e19' },
      { key: 'impl-1', agent: 'impl', n: 1, state: 'done', sha: '3e9b0c4', session: '1b8d4f2a' },
    ] },
  { id: 'rider:local-map-sdk', project: 'rider', issue: '', slug: 'local-map-sdk', title: 'Remove deprecated map SDK calls',
    description: 'Replace MapView.setCamera calls deprecated in map SDK 11 with the new camera API. No visual change.',
    fx: { goal: 'Map SDK 11 deprecates MapView.setCamera. Move every call to the camera API without changing what riders see.', files: ['src/map/RideMap.tsx', 'src/map/camera.ts'], grep: 'setCamera',
      test: 'pnpm test map', testOut: 'Tests  8 passed', flow: ['Find setCamera calls', 'Swap to camera API', 'Snapshot tests'], options: true },
    steps: [{ key: 'plan-1', agent: 'plan', n: 1, state: 'done', session: '3c72aa05' }] },
  { id: 'infra:214', project: 'infra', issue: '214', slug: '214', title: 'AKS node pool for telemetry ingestion', description: 'Use spot instances where possible.',
    fx: { goal: 'Telemetry ingestion shares the default node pool. Give it a dedicated autoscaling pool, on spot instances where possible.', files: ['modules/aks/nodepool.tf', 'envs/prod/aks.tf'],
      grep: 'azurerm_kubernetes_cluster_node_pool', test: 'terraform validate', testOut: 'Success! The configuration is valid.', flow: ['Ingestion pods', 'Taint and toleration', 'Spot pool, 1 to 6 nodes', 'Fallback to regular pool?'],
      diff: [['+', 'resource "azurerm_kubernetes_cluster_node_pool" "ingest" {'], ['+', '  priority        = "Spot"'], ['+', '  eviction_policy = "Delete"']],
      changes: ['New ingest node pool module call', 'Taint ingest=true:NoSchedule'], findings: ['Spot eviction needs a PodDisruptionBudget'] },
    steps: [
      { key: 'plan-1', agent: 'plan', n: 1, state: 'done', session: '81fe2a3c' },
      { key: 'impl-1', agent: 'impl', n: 1, state: 'done', session: 'b5c0d9e1' },
      { key: 'review-1', agent: 'review', n: 1, state: 'running', session: '0d9c3b74' },
    ] },
  { id: 'core:4390', project: 'core', issue: '4390', slug: '4390', title: 'Cache region config lookups', description: '', pr: 902, prState: 'open', draft: true, fx: { copilot: [] },
    steps: [
      { key: 'plan-1', agent: 'plan', n: 1, state: 'done', session: '6c7d8e9f' },
      { key: 'impl-1', agent: 'impl', n: 1, state: 'done', session: '7d8e9fa0' },
      { key: 'review-1', agent: 'review', n: 1, state: 'done', session: '8e9fa0b1' },
      { key: 'push-1', agent: 'push', n: 1, state: 'done', session: '9fa0b1c2' },
      { key: 'copilot-1', agent: 'copilot', n: 1, state: 'done', session: '' },
    ],
    checks: [{ name: 'pytest', workflow: 'Tests', bucket: 'pass', link: '' }, { name: 'ruff', workflow: 'Lint code', bucket: 'pass', link: '' }] },
  { id: 'infra:219', project: 'infra', issue: '219', slug: '219', title: 'Alert on ingestion lag', description: '', pr: 71, prState: 'open', fx: {},
    steps: [
      { key: 'plan-1', agent: 'plan', n: 1, state: 'done', session: '2e3f4a5b' },
      { key: 'impl-1', agent: 'impl', n: 1, state: 'done', session: '3f4a5b6c' },
      { key: 'review-1', agent: 'review', n: 1, state: 'done', session: '4a5b6c7d' },
      { key: 'push-1', agent: 'push', n: 1, state: 'done', session: '5b6c7d8e' },
      { key: 'copilot-1', agent: 'copilot', n: 1, state: 'running', session: '' },
    ],
    checks: [
      { name: 'pytest', workflow: 'Tests', bucket: 'pass', link: `${RUNS}/9101/job/1` }, { name: 'ruff', workflow: 'Lint code', bucket: 'pass', link: `${RUNS}/9102/job/1` },
      { name: 'Regtests 1/4', workflow: 'Regtests (local stack)', bucket: 'pass', link: `${RUNS}/9103/job/1` }, { name: 'Regtests 2/4', workflow: 'Regtests (local stack)', bucket: 'pending', link: `${RUNS}/9103/job/2` },
      { name: 'Regtests 3/4', workflow: 'Regtests (local stack)', bucket: 'fail', link: `${RUNS}/9103/job/3` }, { name: 'Regtests 4/4', workflow: 'Regtests (local stack)', bucket: 'pass', link: `${RUNS}/9103/job/4` },
    ],
    feedback: [
      fb('r1', 'Copilot', 'modules/monitor/alerts.tf', 42, 'The 300s lag threshold is hard-coded. Consider a variable so staging can alert earlier than production.'),
      fb('r2', 'Copilot', 'modules/monitor/alerts.tf', 57, '`window_size` (PT5M) is shorter than the ingestion batch interval, so a single slow batch fires the alert. Use PT15M or average over the window.', { replies: [{ author: 'lea-k', body: 'Agreed, batches land every 10 minutes.' }] }),
      fb('r3', 'Copilot', 'functions/lag/handler.py', 18, 'Catching `Exception` here hides throttling errors from the queue client; catch `ServiceBusError` instead.'),
      fb('r4', 'Copilot', 'modules/monitor/variables.tf', 9, 'Add a description to `action_group_id`.', { outdated: true }),
      fb('r5', 'lea-k', '', 0, 'Can staging page the team channel instead of on-call?'),
      fb('r6', 'Copilot', 'functions/lag/handler.py', 31, 'Log the partition id with the lag value.', { resolvedBy: 'antoinepony' }),
    ],
    rejected: { r3: { step: 'infra:219/impl-1', name: 'Implement 1' } } },
  { id: 'core:4349', project: 'core', issue: '4349', slug: '4349', title: 'Geofence import from city GeoJSON', description: '', archived: true, pr: 812, prState: 'merged', release: 'qa', archivedOn: '2026-10-28',
    fx: { goal: 'Import parking and no-ride zones from the city open-data GeoJSON instead of the manual CSV.', files: ['internal/zones/geojson.go', 'internal/zones/import.go'], test: 'go test ./internal/zones/...',
      testOut: 'ok   pony-core/internal/zones   1.12s', flow: ['Fetch GeoJSON', 'Validate polygons', 'Upsert zones'], diff: [['+', 'func ParseGeoJSON(r io.Reader) ([]Zone, error) {']],
      changes: ['GeoJSON parser', 'Import command uses the parser'], findings: ['Polygon winding order validated'],
      copilot: ['Consider closing the response body with defer in fetch', 'ParseGeoJSON could return a typed error for invalid rings'] },
    steps: [
      { key: 'plan-1', agent: 'plan', n: 1, state: 'done', session: '0f4b8a21' },
      { key: 'impl-1', agent: 'impl', n: 1, state: 'done', session: '3e9a77c0' },
      { key: 'review-1', agent: 'review', n: 1, state: 'done', sha: '6d3e20b', verdict: '', session: '71bc04de' },
      { key: 'push-1', agent: 'push', n: 1, state: 'done', session: 'd2a6f5e9' },
    ] },
  { sisterOf: ['core:4370'], part: 'adds the queue the telemetry batches go through', id: 'infra:212', project: 'infra', issue: '212', slug: '212', title: 'Queue for battery telemetry ingestion', description: '', archived: true, pr: 66, prState: 'merged', release: 'main', archivedOn: '2026-11-12', fx: {},
    steps: [
      { key: 'plan-1', agent: 'plan', n: 1, state: 'done', session: '1d2e3f40' },
      { key: 'impl-1', agent: 'impl', n: 1, state: 'done', session: '2e3f4051' },
      { key: 'review-1', agent: 'review', n: 1, state: 'done', sha: '5e1a9c3', verdict: '', session: '3f405162' },
      { key: 'push-1', agent: 'push', n: 1, state: 'done', session: '40516273' },
    ] },
  { id: 'infra:207', project: 'infra', issue: '207', slug: '207', title: 'Rotate SP certificates through Horizon', description: '', archived: true, pr: 64, prState: 'merged', archivedOn: '2026-10-21', fx: {},
    steps: [
      { key: 'plan-1', agent: 'plan', n: 1, state: 'done', session: '5a1b2c3d' },
      { key: 'impl-1', agent: 'impl', n: 1, state: 'done', session: '6b2c3d4e' },
      { key: 'review-1', agent: 'review', n: 1, state: 'done', sha: '2c8e7f1', verdict: '', session: '7c3d4e5f' },
      { key: 'push-1', agent: 'push', n: 1, state: 'done', session: '8d4e5f60' },
    ] },
  { id: 'rider:1170', project: 'rider', issue: '1170', slug: '1170', title: 'Dark mode for ride summary', description: '', archived: true, pr: 301, prState: 'closed', archivedOn: '2026-10-17', fx: {},
    steps: [
      { key: 'plan-1', agent: 'plan', n: 1, state: 'done', session: '9e5f6071' },
      { key: 'impl-1', agent: 'impl', n: 1, state: 'done', session: 'af607182' },
      { key: 'review-1', agent: 'review', n: 1, state: 'done', sha: 'a4f0b12', verdict: '', session: 'b0718293' },
      { key: 'push-1', agent: 'push', n: 1, state: 'done', session: 'c1829304' },
    ] },
]

const proj = (id: string) => projects.find((p) => p.id === id) ?? projects[0]
// jockey's own step after a push: it waits for Copilot's review.
const explainA: Agent = { id: 'explain', name: 'Explain', command: '/jockey:explain {task}', model: 'opus', trigger: 'manual', writes: 'EXPLAIN-{n}.md', revert: false, rerun: false, choose: false, builtin: false, ignoreRules: false, showDiff: false, fullDiff: true, sisters: false, allow: [], next: [], effort: 'xhigh', onFail: [], instructions: 'Explain the whole change, every repository, file by file.' }
const copilotA: Agent = { id: 'copilot', name: 'Copilot', command: '', model: '', trigger: 'manual', writes: 'FEEDBACK-{n}.md', revert: false, rerun: false, choose: false, builtin: true, ignoreRules: false, showDiff: false, fullDiff: true, sisters: false, allow: [], next: ['explain', 'discuss', 'impl'], effort: '', onFail: ['impl', 'discuss'], instructions: '' }
agents.push(copilotA) // the built-in step is one of the agents, as in the app
const agent = (id: string) => (id === 'copilot' ? copilotA : id === 'explain' ? explainA : agents.find((a) => a.id === id) ?? agents[0])
const displayName = (a: Agent, n: number) => (a.writes.includes('{n}') ? `${a.name} ${n}` : a.name)
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

function stepView(t: MockTask, s: MockStep, i: number): Step {
  const a = agent(s.agent)
  const open = s.state !== 'done' && s.state !== 'failed'
  const paused = new URLSearchParams(location.search).get('paused') === `${t.id}/${s.key}`  // ?paused=<step id>
  return {
    id: `${t.id}/${s.key}`, taskId: t.id, key: s.key, agent: s.agent, n: s.n, seq: i + 1, state: s.state, guidance: s.guide ?? '',
    session: s.session, sha: s.sha ?? '', verdict: s.verdict ?? '', model: a.model, completed: s.state === 'done', startedAt: '', endedAt: '',
    name: displayName(a, s.n), live: s.state !== 'done' && !paused && s.agent !== 'copilot', auto: !!a.trigger.startsWith('after:'),
    artifact: a.writes.replace('{n}', String(s.n)), diff: !!s.sha, revert: false,
    paused,
    rerun: i === t.steps.length - 1 && a.rerun && !open,
    skip: i === t.steps.length - 1 || s.state !== 'done',
    starred: !!s.starred,
    external: s.agent === 'copilot', full: s.agent === 'copilot', commit: s.sha ?? '',
  }
}

function derive(t: MockTask): Task {
  const p = proj(t.project)
  const steps = t.steps.map((s, i) => stepView(t, s, i))
  const last = steps[steps.length - 1]
  let status: Task['status']
  const day = t.archivedOn ? fmtDay(t.archivedOn) : ''
  const st = (kind: StatusKind, label: string, short: string) => ({ kind, label, short })
  if (t.archived) status = t.prState === 'merged' ? st('done', `Archived · ${day}`, 'merged') : st('idle', `Archived · ${day}`, 'archived')
  else if (!steps.length) status = st('idle', 'Not started', 'not started')
  else {
    const of = (kind: StatusKind, word: string, s: Step) => st(kind, `${s.name} · ${word}`, word.toLowerCase())
    const live = steps.find((s) => s.state === 'approval' || s.state === 'running' || (s.paused && s.state !== 'done' && s.state !== 'failed'))
    if (live) status = live.state === 'running' && !live.paused ? of('running', 'Running', live) : of(live.state === 'approval' ? 'approval' : 'waiting', 'Waiting', live)
    else if (last.state === 'idle') status = of('waiting', 'Waiting', last)
    else if (last.state === 'failed' || unsuccessful(last)) status = of('failed', 'Failure', last)
    else status = last.external || t.prState === 'merged' || t.prState === 'closed' ? of('done', 'Success', last) : of('waiting', 'Next', last)
  }
  const next: Next = { options: [], text: '', warning: '', elsewhere: [], ghost: null as Next['ghost'] }
  const count = (id: string) => Math.max(0, ...steps.filter((s) => s.agent === id).map((s) => s.n))
  const opt = (a: Agent, n: number, prefix = '') => ({ agent: a.id, n, label: prefix + displayName(a, n) })
  if (t.archived) {
    next.text = (t.pr ? `Archived ${day}. PR #${t.pr} was ${t.prState}.` : `Archived ${day}.`) + (t.removed ? ' The worktree and branch were removed.' : ' The worktree is kept until you delete the task.')
  } else if (!last) next.options.push(opt(agents[0], 1))
  else {
    const la = agent(last.agent)
    const autoNext = agents.find((a) => afterOf(a.trigger) === last.agent && !unsuccessful(last))
    if (autoNext && last.state !== 'done') next.ghost = { name: displayName(autoNext, count(autoNext.id) + 1), after: last.name }
    const appr = steps.find((s) => s.state === 'approval')
    const run = steps.find((s) => s.state === 'running')
    const idx = agents.indexOf(la)
    const fixA = agents.slice(0, Math.max(0, idx)).reverse().find((a) => !afterOf(a.trigger) && a.id !== 'push')
    const fix = fixA ? opt(fixA, count(fixA.id) + 1) : undefined
    const pushFixA = [...agents].reverse().find((a) => !afterOf(a.trigger) && a.id !== 'push')
    const pushFix = pushFixA ? opt(pushFixA, count(pushFixA.id) + 1) : undefined
    if (appr) next.text = 'Claude Code wants to run a command. Answer in the terminal.'
    else if (run?.external) { next.text = `Waiting for Copilot's review and the CI checks of PR #${t.pr} (checked every minute). Start a fix any time, or mark the step done in the step list to stop waiting.`; if (pushFix) next.options.push(pushFix) }
    else if (t.prState === 'merged' || t.prState === 'closed') next.text = `PR #${t.pr} was ${t.prState}. Archive the task when you are done.`
    else if (last.external) {
      next.text = unsuccessful(last) ? `PR #${t.pr} needs fixes: ${last.artifact} lists Copilot's comments and the failing CI checks.` : `Copilot found nothing to fix and CI passed on PR #${t.pr}. The PR is waiting to be merged.`
      if (pushFix) { next.text += ` Start ${pushFix.label} for fixes (Copilot comments, failing CI), then push again.`; next.options.push(pushFix) }
    }
    else if (run) next.text = `${run.name} is running. ` + (autoNext && run.id === last.id ? `${displayName(autoNext, count(autoNext.id) + 1)} starts automatically if it succeeds.` : 'You will be asked for the next step when it finishes.')
    else if (last.state === 'idle') { next.text = `Claude is waiting for you in the ${last.name} terminal. Mark it done in the step list if ${last.artifact} is complete.`}
    else if (last.state === 'failed') { next.text = `${last.name} ended before ${last.artifact} was done.`; next.options.push(opt(la, last.n, 'Retry '))}
    else if (unsuccessful(last)) {
      next.text = `${last.name} failed: ${last.artifact} says why.`
      const again = opt(la, count(la.id) + 1)
      next.options = !fix ? [again] : afterOf(la.trigger) ? [fix, again] : [again, fix]
    } else if (la.id === 'push') {
      next.text = `PR #${t.pr} is open. The PR is waiting to be merged.`
      if (fix) { next.text += ` If Copilot or the CI checks ask for changes, start ${fix.label}, then push again.`; next.options.push(fix) }
    } else {
      const nextA = agents.slice(idx + 1).find((a) => !a.trigger.startsWith('after:'))
      next.options = nextA ? [opt(nextA, count(nextA.id) + 1)] : []
      if (fix && afterOf(la.trigger)) next.options.push(fix)
    }
  }
  if (t.fx.options && last?.agent === 'plan' && last.state === 'done' && next.options.length)
    next.warning = `${last.artifact} lists several options. Read them, then name the one to take in the guidance before starting ${next.options[0].label}.`
  return {
    id: t.id, project: t.project, slug: t.slug, issue: t.issue, title: t.title, name: NAMES[t.id] ?? '', description: t.description, createdAt: '',
    archived: !!t.archived, archivedAt: t.archivedOn ?? '', pr: t.pr ?? 0, prUrl: t.pr ? `https://github.com/pony-org/${t.project}/pull/${t.pr}` : '', prState: t.prState ?? '', release: t.release ?? '', stages: t.prState === 'merged' ? ['qa', 'main'] : [], worktreeRemoved: !!t.removed,
    projectName: p.name, repo: p.repo, issueRepo: '', sister: !!t.sister, inactive: !!t.inactive, starred: !!t.starred, sisters: (t.sisterOf ?? []).filter((id) => !find(id).hidden).map((id) => ({ id, project: proj(find(id).project).name, part: find(id).part ?? '', step: find(id).step ?? 1 })).sort((a, b) => a.step - b.step), part: t.part ?? '', step: t.sisterOf?.length && [t, ...t.sisterOf.map(find)].some((x) => (x.step ?? 1) !== (t.step ?? 1)) ? (t.step ?? 1) : 0, baseBranch: p.baseBranch, worktree: `${p.path}/.worktrees/${t.slug}`, worktreeRel: `.worktrees/${t.slug}`,
    branch: t.branch ?? 'ar-' + t.slug, runDir: `~/.jockey/runs/${p.name}/${t.slug}`,
    source: t.issue && t.description ? `GitHub issue #${t.issue} + description · ${p.repo}` : t.issue ? `GitHub issue #${t.issue} · ${p.repo}` : 'LOCAL · description only, no GitHub issue',
    status, steps, next, projectGone: !projects.some((x) => x.id === t.project), checks: t.checks ?? [], labels: t.labels ?? [], draft: t.draft ?? false, conflicting: false, feedback: t.feedback ?? [], rejected: t.rejected ?? {}, behind: 0, notes: t.notes ?? [], todos: t.todos ?? T.find((y) => y.todos?.length && (y.sisterOf?.includes(t.id) || t.sisterOf?.includes(y.id)))?.todos ?? [],
  }
}

const find = (id: string) => T.find((t) => t.id === id)!
const changed = (t: MockTask) => emit('task:changed', derive(t))
const later = (ms: number, fn: () => void) => setTimeout(fn, ms)

function prevSha(t: MockTask, key: string) {
  let sha = ''
  for (const s of t.steps) { if (s.key === key) break; if (s.sha) sha = s.sha }
  return sha
}

// ---- mock terminal and artifacts ----

const C = { reset: '\x1b[0m', bold: '\x1b[1m', dim: '\x1b[2m', red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m', cyan: '\x1b[36m', grey: '\x1b[90m', addBg: '\x1b[42;30m', delBg: '\x1b[41;30m' }

// The chat view's conversation for a mock step, like mockTerminal's.
const chatSent: Record<string, ChatItem[]> = {}
export function mockChat(stepId: string): ChatItem[] {
  const [tid, key] = [stepId.slice(0, stepId.lastIndexOf('/')), stepId.slice(stepId.lastIndexOf('/') + 1)]
  const t = find(tid), s = t.steps.find((x) => x.key === key)!
  const fx = t.fx, p = proj(t.project), run = `~/.jockey/runs/${p.name}/${t.slug}`
  const files = fx.files ?? ['README.md'], test = fx.test ?? 'make test'
  const it = (kind: ChatItem['kind'], o: Partial<ChatItem> = {}): ChatItem => ({ kind, id: '', text: '', tool: '', input: null, diff: '', isError: false, ...o })
  let n = 0
  const tool = (name: string, input: Record<string, unknown>, result?: string, diff = '', isError = false) => {
    const id = `${stepId}#${n++}`
    return result === undefined ? [it('tool', { id, tool: name, input })] : [it('tool', { id, tool: name, input }), it('result', { id, text: result, diff, isError })]
  }
  const cmd = s.agent === 'impl' ? 'implement' : s.agent
  const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString()
  // a message: a file Claude writes in its run folder's messages folder (the chat shows a card)
  const card = (name: string, to: string, text: string, step = 0) => {
    const file = `${run}/messages/${name}.md`
    mockMessages[file] = { task: t.id, to, step, text }
    return tool('Write', { file_path: file, content: `---\nto: ${to}${step ? `\nstep: ${step}` : ''}\n---\n\n${text}\n` }, `File created successfully at: ${file}`)
  }
  // The big sister's plan covers the whole work: a card per part, the one with no task yet creates it.
  if (stepId === 'core:4361/plan-1') {
    const queued = `~/.jockey/runs/pony-core/4361/messages/to-pony-infra.md`
    const plan = [
      it('command', { tool: '/jockey:plan', text: '4361', at: ago(50) }),
      it('text', { text: 'Read the issue and the three repositories' }),
      ...tool('Bash', { command: 'gh issue view 4361', description: 'Read the issue' }, '"Per-minute pricing rounding" · 2 comments'),
      ...tool('Grep', { pattern: 'RoundDuration', path: '.' }, 'internal/pricing/minute.go'),
      ...tool('Grep', { pattern: 'rounding', path: '~/code/pony/infra' }, 'modules/pricing/tariffs.tf'),
      it('text', { text: 'The work has three parts in two steps. **Step 1** ships pony-core and pony-infra together; **step 2**, pony-rider-app, waits until pony-core is in Dev. PLAN-1.md has the details. Here is what the other parts get:' }),
      ...card('to-pony-infra', 'pony-infra', 'Step 1. Add a rounding setting to the tariff module, "ceil_minute" by default, so pony-core and the B2B tariff agree.'),
      ...card('to-pony-rider-app', 'pony-rider-app', 'Step 2, once pony-core is in Dev. Show the price per minute in the ride summary, from price_per_minute_cents, without computing it again.', 2),
    ]
    Object.assign(mockMessages[queued], { state: 'queued', queuedTo: 'infra:221' })
    return [...plan, ...(chatSent[stepId] ?? [])]
  }
  const out: ChatItem[] = [it('command', { tool: `/jockey:${cmd}`, text: `${t.issue || '--local'}${s.guide ? ' -- ' + s.guide : ''}`, at: ago(s.state === 'done' ? 26 * 60 : 12) })]
  out.push(it('text', { text: `Read the task, the newest plan${s.n > 1 ? ' and the last review' : ''}` }))
  out.push(...tool('Read', { file_path: `${run}/PLAN-1.md` }, '---\nstatus: done\n---\n\n**TLDR**: …'))
  if (s.agent === 'plan') {
    out.push(...tool('Grep', { pattern: fx.grep ?? t.title.split(' ')[0], path: '.' }, files.join('\n')))
    files.slice(0, 2).forEach((f) => out.push(...tool('Read', { file_path: f }, '…')))
  } else {
    const diff = '@@ -40,6 +40,8 @@\n' + (fx.diff ?? [['+', 'return withRetry(ctx, budget, send)']]).map(([k, l]) => k + l).join('\n') + '\n'
    out.push(it('thinking', { text: 'The retry budget lives in the config; the plan wants it per region, so the call site reads it from there.' }))
    out.push(...tool('Edit', { file_path: files[0], old_string: '…', new_string: '…' }, `The file ${files[0]} has been updated.`, diff))
    out.push(...tool('Bash', { command: 'npm run dev', description: 'Start the dev server', run_in_background: true }, 'Command running in background with ID: bg1. Output is being written to: /tmp/bg1.output'))
    out[out.length - 2].at = ago(4)
    if (s.state === 'approval') out.push(...tool('Bash', { command: test, description: 'Run the tests' }))
    else out.push(...tool('Bash', { command: test, description: 'Run the tests' }, 'ok   ./internal/unlock   1.84s\nok   ./internal/config   0.41s'))
  }
  if (s.state === 'idle') out.push(...tool('AskUserQuestion', { questions: [
    { question: 'Where should the retry progress show?', header: 'Placement', multiSelect: false, options: [{ label: 'Unlock sheet', description: 'Under the unlock button, while it retries' }, { label: 'Toast', description: 'A short message at the bottom' }] },
    { question: 'Which states should it cover?', header: 'States', multiSelect: true, options: [{ label: 'Retrying', description: '' }, { label: 'Gave up', description: '' }, { label: 'Recovered', description: '' }] },
  ] }))
  if (s.state === 'running') out.push(it('text', { text: 'Writing the artifact now.' }))
  else if (s.state !== 'approval') out.push(it('text', { text: `Done. The artifact is written in \`${run}\`:\n\n- the change keeps the diff small\n- tests pass (\`${test}\`)\n\nNext: start the next step from the left panel.` }))
  if (s.state === 'done') out.push(
    it('user', { text: 'Why did you keep the old retry helper?', at: ago(41) }),
    it('text', { text: 'Two callers outside `internal/unlock` still use it; removing it belongs in its own change.' }),
    it('user', { text: 'Make the retry budget a per-region setting instead of a global one, with 3 as the default when a region leaves it out', at: ago(30) }),
    it('text', { text: 'Moved `RetryBudget` under each region in `config.yaml`; a region without it gets 3.' }),
    it('bash', { text: test, at: ago(22) }),
    it('bashout', { text: 'ok   ./internal/unlock   1.84s\nok   ./internal/config   0.41s' }),
    it('user', { text: 'Looks good. Write what changed for the PR description', at: ago(9) }),
    it('text', { text: '- retries the BLE handshake up to the region\'s `RetryBudget` (3 by default)\n- the unlock sheet shows the attempt while it retries' }),
  )
  // a sister writes to another; a task alone that needs another repository creates its first sister
  if (stepId === 'core:4361/review-1') out.push(
    it('text', { text: 'One thing pony-rider-app needs to know:' }),
    ...card('to-pony-rider-app-1', 'pony-rider-app', 'Do not compute the price again: show price_per_minute_cents from the ride API as it is, or the two will drift.', 2),
  )
  if (stepId === 'core:4356/impl-2') out.push(
    it('text', { text: 'The BLE gateway in pony-infra closes the session after 4 s, so three retries never fit, whatever this repository does.' }),
    ...card('to-pony-infra-1', 'pony-infra', 'Raise the BLE gateway session timeout from 4 s to 10 s, so three unlock retries fit.'),
  )
  return [...out, ...(chatSent[stepId] ?? [])]
}

// The messages agents wrote (by file), and what became of them: the Go side's messages.go, in short.
const mockMessages: Record<string, { task: string; to: string; step: number; text: string; state?: '' | 'queued' | 'dismissed'; queuedTo?: string }> = {}
const familyOf = (t: MockTask) => T.filter((y) => y !== t && !y.hidden && (t.sisterOf?.includes(y.id) || y.sisterOf?.includes(t.id)))
function mockMessage(file: string): Message {
  const m = mockMessages[file]
  if (!m) throw new Error('no such message')
  const t = find(m.task), fam = familyOf(t)
  const out: Message = { file, to: m.to, toName: m.to, toTask: '', create: false, project: '', step: m.step, steps: false, text: m.text, state: m.state ?? '', queuedTo: m.queuedTo ?? '', problem: '' }
  const p = projects.find((x) => x.name === m.to)
  const there = fam.filter((y) => p && y.project === p.id && (!m.step || (y.step ?? 1) === m.step)).sort((a, b) => (a.step ?? 1) - (b.step ?? 1))
  const steps = new Set([t, ...fam].map((y) => y.step ?? 1))
  if (there.length) Object.assign(out, { toTask: there[0].id, step: there[0].step ?? 1 })
  else if (!p) out.problem = `add ${m.to} in Settings > Projects first`
  else {
    if (!out.step) out.step = (t.step ?? 1) + (p.id === t.project ? 1 : 0)
    Object.assign(out, { create: true, project: p.id })
    steps.add(out.step)
  }
  out.steps = steps.size > 1
  return out
}
function mockSend(file: string, text: string, urgent: boolean): string {
  const m = mockMessages[file], msg = mockMessage(file), src = find(m.task)
  if (msg.state === 'queued') return msg.queuedTo
  let target: MockTask
  if (msg.create) {
    const fam = [src, ...familyOf(src)]
    target = T.find((x) => x.project === msg.project && x.hidden) ?? { id: `${msg.project}:${src.issue || src.slug}-${msg.step}`, sister: true, step: msg.step, project: msg.project, issue: src.issue, slug: `${src.issue || src.slug}-${msg.step}`, title: text.split('.')[0] || m.text, description: '', sisterOf: [], steps: [], fx: {}, notes: [] }
    if (!T.includes(target)) T.push(target)
    target.hidden = false
    target.sisterOf = [...new Set([...(target.sisterOf ?? []), ...fam.map((x) => x.id)])]
    for (const x of fam) x.sisterOf = [...new Set([...(x.sisterOf ?? []), target.id])]
  } else target = find(msg.toTask)
  target.notes = [...(target.notes ?? []), { id: 'm' + Math.random().toString(36).slice(2, 8), kind: 'message', sender: src.id, senderName: proj(src.project).name, urgent, path: '', side: 'new', from: 0, to: 0, code: '', text: text || m.text }]
  m.state = 'queued'
  m.queuedTo = target.id
  for (const x of [target, ...familyOf(target)]) changed(x)
  return target.id
}

export function mockTerminal(stepId: string): string {
  const [tid, key] = [stepId.slice(0, stepId.lastIndexOf('/')), stepId.slice(stepId.lastIndexOf('/') + 1)]
  const t = find(tid), s = t.steps.find((x) => x.key === key)!
  const fx = t.fx, p = proj(t.project), run = `~/.jockey/runs/${p.name}/${t.slug}`
  const files = fx.files ?? ['README.md'], test = fx.test ?? 'make test'
  const out: string[] = []
  const L = (x: string, c = '') => out.push(c + x + C.reset)
  const cmd = s.agent === 'impl' ? 'implement' : s.agent
  L(`> /jockey:${cmd} ${t.issue || '--local'}${s.guide ? ' -- ' + s.guide : ''}`, C.bold)
  L('')
  if (s.agent === 'plan') {
    if (t.issue) { L(`⏺ Bash(gh issue view ${t.issue} --repo ${p.repo})`); L(`  ⎿ "${t.title}" · 3 comments`, C.grey) }
    if (t.description) { L('⏺ Task description'); L('  ⎿ ' + t.description, C.grey) }
    L(`⏺ Search(pattern: "${fx.grep ?? t.title.split(' ')[0]}")`); L(`  ⎿ Found ${files.length + 4} files`, C.grey)
    files.slice(0, 2).forEach((f) => L(`⏺ Read(${f})`))
    if (s.state === 'running') { L(''); L('✻ Writing PLAN.md…  (esc to interrupt)', C.yellow) }
    else { L(`⏺ Write(${run}/PLAN.md)`); L('  ⎿ Wrote 58 lines · status: done', C.grey); L(''); L('● Step complete · waiting for you to start Implement 1', C.cyan) }
  } else if (s.agent === 'impl') {
    L(`⏺ Read(${run}/PLAN.md)`)
    if (s.n > 1) { L(`⏺ Read(${run}/REVIEW-${s.n - 1}.md)`); L(`  ⎿ ${(fx.findings ?? []).length} findings`, C.grey) }
    L(`⏺ Update(${files[0]})`); L('  ⎿ Added 18 lines, removed 4 lines', C.grey)
    ;(fx.diff ?? []).forEach(([k, line]) => L((k === '+' ? '+ ' : '- ') + line.replace(/\t/g, '    '), k === '+' ? C.green : C.red))
    if (s.state === 'approval') {
      L(''); L('╭─ Bash command ─────────────────────────────', C.red); L('│  ' + test, C.red); L('│  Do you want to proceed?', C.red)
      L('│  ❯ 1. Yes', C.red); L("│    2. Yes, and don't ask again for this command", C.red); L('│    3. No, and tell Claude what to do differently', C.red); L('╰────────────────────────────────────────────', C.red)
    } else {
      L(`⏺ Bash(${test})`); L('  ⎿ ' + (fx.testOut || 'ok'), C.grey)
      if (s.state === 'running') { L(''); L(`✻ Writing IMPLEMENT-${s.n}.md…  (esc to interrupt)`, C.yellow) }
      else { L(`⏺ Write(${run}/IMPLEMENT-${s.n}.md)`); L('  ⎿ status: done', C.grey); L(''); L(`● jockey: committed ${s.sha} "[${t.slug}] implement-${s.n}" · Review ${s.n} started automatically`, C.cyan) }
    }
  } else if (s.agent === 'review') {
    const sha = prevSha(t, s.key)
    L(`⏺ Bash(git show --stat ${sha})`); L(`  ⎿ ${files.length} files changed, +41 −9`, C.grey); L(`⏺ Read(${run}/PLAN.md)`)
    if (s.state === 'running') { L(''); L(`✻ Reviewing ${sha}…  (esc to interrupt)`, C.yellow) }
    else { (fx.findings ?? []).forEach((f) => L('  · ' + f, C.grey)); L(`⏺ Write(${run}/REVIEW-${s.n}.md)`); L('  ⎿ status: ' + (s.verdict === 'failed' ? 'failed' : 'done'), s.verdict === 'failed' ? C.yellow : C.cyan) }
  } else {
    L(`⏺ Write(${run}/PUSH.md)`); L(`● jockey: git push -u origin agent/${t.slug}`, C.cyan); L(`● jockey: gh pr create --body-file PUSH.md  →  #${t.pr}`, C.cyan)
    L(`● jockey: Copilot review, ${(fx.copilot ?? []).length} comments in FEEDBACK-${s.n}.md`, C.cyan)
  }
  return out.join('\r\n') + '\r\n'
}

function mockArtifact(stepId: string): Artifact {
  const [tid, key] = [stepId.slice(0, stepId.lastIndexOf('/')), stepId.slice(stepId.lastIndexOf('/') + 1)]
  const t = find(tid), s = t.steps.find((x) => x.key === key)!, a = agent(s.agent), fx = t.fx
  const file = a.writes.replace('{n}', String(s.n))
  const base = { path: `~/.jockey/runs/${proj(t.project).name}/${t.slug}/${file}`, file }
  if (s.state !== 'done') return { ...base, exists: false, front: null, body: '' }
  if (t.id === 'core:4361' && s.agent === 'plan') return { ...base, exists: true, front: [{ k: 'status', v: 'done' }],
    body: `**TLDR**: one rounding rule, ceil to the minute, in three repositories and two steps. pony-core and pony-infra ship together; pony-rider-app follows once pony-core is in Dev.\n\n**ELI5**: three shops sell the same thing at slightly different prices. This plan makes them all read the price from one label.\n\n## Parts overview\n\n- pony-core: one RoundDuration helper, price in cents in the API\n- pony-infra: a rounding setting in the tariff config\n- pony-rider-app: shows the price from the API, step 2\n\n## Steps\n\n1. pony-core and pony-infra, together\n2. pony-rider-app, once pony-core is in Dev\n` }
  const list = (x: string[]) => x.map((i) => '- ' + i).join('\n')
  if (s.agent === 'plan') {
    const flow = fx.flow?.length ? fx.flow : ['Read source', 'Change code', 'Test']
    const mer = flow.map((n, i) => `  n${i}${n.endsWith('?') ? `{"${n}"}` : `["${n}"]`}`).join('\n') + '\n' + flow.slice(1).map((_, i) => `  n${i} --> n${i + 1}`).join('\n')
    return { ...base, exists: true, front: [{ k: 'status', v: 'done' }, { k: 'source', v: t.issue ? (t.description ? 'issue+description' : 'issue') : 'local' }],
      body: `**TLDR**: ${t.title}. The plan touches ${(fx.files ?? ['README.md']).length} files and keeps the public behaviour as it is, so nothing outside them needs to change.\n\n**ELI5**: Before fixing a leaking pipe you trace where it runs. This is that tracing, written down so the next step can follow it.\n\n## Source\n\n${derive(t).source}\n\n## Goal\n\n${fx.goal ?? t.description ?? t.title}\n\n## Approach\n\n\`\`\`mermaid\nflowchart TD\n${mer}\n\`\`\`\n\n## Files\n\n${list(fx.files ?? ['README.md'])}\n` + (fx.options ? `\n## Options\n\n| Option | Pros | Cons | Size |\n|---|---|---|---|\n| A. Retry in the client | One place, easy to test | Every platform repeats it | +40 / -5 |\n| B. Retry in the gateway | Riders on old apps benefit too | Hides real failures from the app | +120 / -10 |\n\nA is recommended: it keeps the change in this repository.\n` : '') + (s.guide ? `\n## Guidance\n\n${s.guide}\n` : '') }
  }
  if (s.agent === 'impl') return { ...base, exists: true, front: [{ k: 'status', v: 'done' }, { k: 'commit', v: s.sha ?? '' }],
    body: `## TLDR\n\nImplemented the plan in one commit, \`${s.sha ?? 'HEAD'}\`. ${fx.test ? `\`${fx.test}\` passes.` : 'The tests pass.'}\n\n### ELI5\n\nThe recipe was written last step; this step cooked it and tasted the result.\n\n## Changes\n\n${list(fx.changes?.length ? fx.changes : ['Implemented the plan'])}\n\n## Tests\n\n\`\`\`console\n$ ${fx.test ?? 'make test'}\n${fx.testOut ?? 'ok'}\n\`\`\`\n\n## Notes for the reviewer\n\nBehaviour outside the files listed in PLAN.md is unchanged.\n` }
  if (s.agent === 'review') return { ...base, exists: true, front: [{ k: 'status', v: s.verdict === 'failed' ? 'failed' : 'done' }, { k: 'reviewed', v: prevSha(t, s.key) }],
    body: `**TLDR**\n\n${s.verdict === 'failed' ? 'Not ready: the findings below need another implement step.' : 'Ready to push. Nothing blocking, the diff matches the plan.'}\n\n## Findings\n\n${list(fx.findings?.length ? fx.findings : ['No blocking findings'])}\n\n## Verdict\n\n${s.verdict === 'failed' ? 'Address the findings above in the next implement step.' : 'Ready to push.'}\n` }
  if (s.agent === 'explain') {
    // key ideas, then file entries: Jockey folds each to its first two lines
    const entry = (path: string, i: number) => `### \`${path}\`\n\nModified · +${12 + i * 9} −${3 + i}\n\nIdeas ${(i % 2) + 1}: ${fx.changes?.[i] ?? 'supports the change'}.\n\n| Function | What it does here | Details |\n|---|---|---|\n| \`RoundDuration\` | The one rounding rule (idea 1) | 0 s stays 0; 59 s and 60 s are one minute |\n\n**Look closely at**: the zero-length ride.\n`
    return { ...base, exists: true, front: [{ k: 'status', v: 'done' }], body: `**TLDR**: ${t.title}, explained from the ground up.\n\n## Key ideas\n\n**1. One rounding rule**: every price goes through RoundDuration, which ceils to the minute; it lives in internal/pricing/minute.go. One helper rather than a fix in each path, so the two cannot drift again.\n\n**2. Cents in the API**: the price leaves pony-core in cents, so the apps never round it again.\n\n## ${t.project}\n\nThe rounding moves into one helper.\n\n${(fx.files ?? ['README.md']).map(entry).join('\n')}\n## Rollout\n\nNo order constraint.\n` }
  }
  return { ...base, exists: true, front: [{ k: 'pr', v: '#' + t.pr }], body: `# feat(${t.project}): ${t.title} #${t.issue}\n\nRiders on older phones saw "Unlock failed" when the link dropped mid-handshake. The app now retries the handshake before it shows the error.\n\nCloses #${t.issue}\n\n## Choices\n\nThe retry lives in the client, since the gateway cannot tell a real failure from a flaky link.\n\n## Flow\n\nBefore: connect, handshake, error. After: connect, handshake, retry twice, then error.\n` }
}

// ---- the mock service ----

const ok = <T>(v: T) => Promise.resolve(v)

export const api: Api = {
  Bootstrap: () => ok({
    settings, tasks: T.filter((t) => !t.hidden).map(derive), todos: others, os: navigator.platform.toLowerCase().includes('mac') ? 'darwin' : 'linux',
    tabs: { tabs: [{ task: 'core:4356', step: 'core:4356/impl-2' }, { task: 'infra:214', step: 'infra:214/review-1' }, { task: 'core:4370', step: 'core:4370/impl-1' }], active: 0 },
  }),
  SaveTabs: () => ok(undefined),
  WarmTasks: () => ok(undefined),
  ListTasks: () => ok(T.filter((t) => !t.hidden).map(derive)),
  MyIssues: (p) => (projects.find((x) => x.id === p)?.repo ? ok([
    { number: 1190, title: ISSUE_TITLES['1190'], repo: 'pony-org/pony-core', priority: 'Urgent' }, { number: 4356, title: ISSUE_TITLES['4356'], repo: 'pony-org/pony-core', priority: 'High' }, { number: 4388, title: 'Export ride receipts as PDF', repo: 'pony-org/rider-app', priority: '' },
  ]) : Promise.reject('the project has no GitHub repo')),
  OpenIssues: (p) => {
    const repo = projects.find((x) => x.id === p)?.repo
    if (!repo) return Promise.reject('the project has no GitHub repo')
    const ago = (d: number) => new Date(Date.now() - d * 86400000).toISOString()
    const is = (n: number, title: string, labels: string[], d: number, mine = false, priority = '', r = repo) => ({ number: n, title, repo: r, priority, labels, updated: ago(d), mine })
    const all: Record<string, ReturnType<typeof is>[]> = {
      core: [
        is(1190, ISSUE_TITLES['1190'], ['bug', 'battery'], 1, true, 'Urgent'),
        is(4356, ISSUE_TITLES['4356'], ['bug', 'ble'], 2, true, 'High'),
        is(4402, 'Handle expired promo codes at checkout', ['billing'], 3),
        is(4411, 'Fleet heatmap tiles are blank in Safari', ['bug'], 5),
        is(4418, 'Add retry metrics to the unlock dashboard', ['observability'], 8),
        is(4423, 'Rename the zones table to regions', ['chore'], 9),
        is(4430, 'Support CSV export in the trips report', ['feature'], 15),
        is(4388, 'Export ride receipts as PDF', ['feature'], 20, false, '', 'pony-org/rider-app'),
      ],
      rider: [is(1190, 'Unlock sheet jumps on small phones', ['bug'], 1, true), is(1196, 'Dark mode for the ride summary', ['feature'], 4), is(1203, 'Crash when the camera permission is denied', ['bug'], 6)],
      infra: [is(220, 'Alert when the ingestion lag exceeds 5 minutes', ['ops'], 2, true), is(226, 'Move the node pool to spot instances', ['chore'], 8)],
    }
    return ok(all[p] ?? [])
  },
  IssuePreview: (_p, issue) => (ISSUE_TITLES[issue] ? ok({ path: '', file: 'ISSUE.md', exists: true, front: [{ k: 'author', v: 'octocat' }, { k: 'created', v: '2026-11-03' }], body: `# ${ISSUE_TITLES[issue]}\n\nThe issue's description.\n\n## Comments\n\n### octocat · 2026-11-04 10:12\n\nA comment.\n` }) : Promise.reject('issue not found')),
  GetTaskIssue: (id) => {
    const t = find(id)
    return ok({
      number: Number(t.issue), repo: `pony-org/${proj(t.project).repo.split('/').pop()}`, title: t.title, url: `https://github.com/pony-org/${t.project}/issues/${t.issue}`, state: 'open', author: 'octocat', created: '2026-11-03', labels: ['bug', 'ble'],
      body: `Riders on older Android phones see **"Unlock failed"** about one time in twenty: the BLE link drops during the handshake and the app gives up.\n\n### Steps\n\n1. Open a scooter on a Pixel 4a\n2. Tap *Unlock* with the phone in a pocket\n3. The sheet shows the error after 3 s\n\n### Expected\n\nThe app retries the handshake twice before it shows the error, with \`UNLOCK_RETRIES\` in the config.`,
      comments: [
        { author: 'mlopez', created: '2026-11-04 10:12', body: 'Seen on iOS too, less often. The logs show \`GATT 133\` right before the drop.' },
        { author: 'octocat', created: '2026-11-05 08:40', body: 'Keep the total under 8 s, so the rider does not walk away.' },
      ],
      offline: '',
    })
  },
  IssueTitle: (_p, issue) => (ISSUE_TITLES[issue] ? ok(ISSUE_TITLES[issue]) : Promise.reject('issue not found')),
  CreateTask: (project, issue, description, branch, runPlan) => {
    if (!issue && !description) return Promise.reject('add a GitHub issue number, a description, or both')
    const prefix = settings.config.branchPrefix
    if (branch && (!branch.startsWith(prefix) || branch === prefix)) return Promise.reject(`the branch must start with "${prefix}" and name the task`)
    let slug = issue || 'local-' + description.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 3).join('-')
    if (T.some((t) => t.project === project && t.slug === slug)) { if (issue) return Promise.reject(`a task for #${issue} already exists`); slug += '-2' }
    const title = issue ? ISSUE_TITLES[issue] ?? 'Issue #' + issue : description.split('\n')[0].replace(/\.$/, '').slice(0, 80)
    const t: MockTask = { id: `${project}:${slug}`, project, issue, slug, title, description, branch: branch || prefix + slug, steps: [], fx: { goal: description || title } }
    T.push(t)
    changed(t)
    if (runPlan) api.StartStep(t.id, 'plan', '', 0)
    return ok(derive(t))
  },
  StartStep: (tid, agentId, guidance, n) => {
    const t = find(tid)
    if (!n) n = Math.max(0, ...t.steps.filter((s) => s.agent === agentId).map((s) => s.n)) + 1
    for (const x of t.steps) if (x.manual && x.state !== 'done') x.state = 'done'
    let key = `${agentId}-${n}`
    if (t.steps.some((s) => s.key === key)) key += '-' + (t.steps.length + 1)
    const s: MockStep = { key, agent: agentId, n, state: 'running', guide: guidance, session: Math.random().toString(16).slice(2, 10) }
    t.steps.push(s)
    changed(t)
    later(4000, () => {
      s.state = 'done'
      if (agentId === 'review') s.sha = Math.random().toString(16).slice(2, 9)
      if (agentId === 'push') { t.pr = 800 + Math.floor(Math.random() * 99); t.prState = 'open'; t.draft = true }
      changed(t)
      emit('artifact:changed', { taskId: t.id, file: '' })
      const auto = agents.find((a) => afterOf(a.trigger) === agentId)
      if (auto) api.StartStep(t.id, auto.id, '', 0)
    })
    return ok(derive(t).steps.find((x) => x.key === key)!)
  },
  SetIssuesRepo: (r) => { settings.config.issuesRepo = r; return ok(undefined) },
  SetBranchPrefix: (prefix) => { settings.config.branchPrefix = prefix; emit('settings:changed', settings); return ok(undefined) },
  RerunStep: (sid) => {
    const t = find(sid.slice(0, sid.lastIndexOf('/'))), s = t.steps.find((x) => `${t.id}/${x.key}` === sid)
    if (!s) return Promise.reject('no such step')
    s.state = 'running'
    changed(t)
    later(3000, () => { s.state = 'done'; s.sha = Math.random().toString(16).slice(2, 9); changed(t) })
    return ok(undefined)
  },
  AllowOnce: (sid) => { const t = find(sid.slice(0, sid.lastIndexOf('/'))); t.steps.forEach((s) => { if (s.state === 'approval') s.state = 'running' }); changed(t); return ok(undefined) },
  SkipStep: (sid, good) => { const t = find(sid.slice(0, sid.lastIndexOf('/'))); const s = t.steps.find((x) => `${t.id}/${x.key}` === sid); if (s) { s.state = 'done'; s.verdict = good ? '' : 'failed' } changed(t); return ok(undefined) },
  MarkDone: (sid) => { const t = find(sid.slice(0, sid.lastIndexOf('/'))); const s = t.steps.find((x) => `${t.id}/${x.key}` === sid); if (s) s.state = 'done'; changed(t); return ok(undefined) },
  StopStep: () => ok(undefined),
  ArchiveTask: (id) => {
    const t = find(id), at = new Date().toISOString()
    for (const x of [t, ...(t.sister ? [] : familyOf(t).filter((y) => !y.archived))]) { x.archived = true; x.archivedOn = at; changed(x) }
    return ok(undefined)
  },
  SetInactive: (id, inactive) => { const t = find(id); t.inactive = inactive; changed(t); return ok(undefined) },
  StarTask: (id, on) => { const t = find(id); t.starred = on; changed(t); return ok(undefined) },
  StarStep: (sid, on) => { const t = find(sid.slice(0, sid.lastIndexOf('/'))); const s = t.steps.find((x) => `${t.id}/${x.key}` === sid); if (s) s.starred = on; changed(t); return ok(undefined) },
  RestoreTask: (id) => { const t = find(id); if (t.removed) return Promise.reject('the worktree was removed'); t.archived = false; changed(t); return ok(undefined) },
  DeleteTask: (id) => { const i = T.findIndex((t) => t.id === id); if (i < 0 || !T[i].archived) return Promise.reject('archive the task before deleting it'); T.splice(i, 1); emit('task:removed', { id }); return ok(['removed the task']) },
  OpenRunDir: () => ok(undefined),
  RevertStep: () => Promise.reject('Revert needs the desktop app'),
  RefreshPR: () => ok(undefined),
  PRDescription: (task) => ok(find(task)?.pr ? `Retries the unlock when the BLE link drops, up to the region's budget.\n\n## Why\n\nRiders on flaky connections had to tap again: the retry was a single hard-coded attempt.\n\n## What changed\n\n- the retry budget is a per-region setting, 3 by default\n- the unlock sheet shows the attempt while it retries\n\n![Where it happens](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAABkAAAADICAIAAAA/Xbp/AAAE8ElEQVR42u3YoQ0AAAgEsd9/VgwKywR4RJNOcPJSPQAAAADwViQAAAAAwMACAAAAAAMLAAAAAAMLAAAAAAwsAAAAADCwAAAAADCwAAAAAMDAAgAAAMDAAgAAAAADCwAAAAAMLAAAAAAMLAAAAAAwsAAAAAAwsAAAAADAwAIAAAAAAwsAAAAAAwsAAAAADCwAAAAADCwAAAAAMLAAAAAAwMACAAAAwMACAAAAAAMLAAAAAANLBQAAAAAMLAAAAAAwsAAAAAAwsAAAAADAwAIAAAAAAwsAAAAAAwsAAAAADCwAAAAADCwAAAAAMLAAAAAAwMACAAAAwMACAAAAAAMLAAAAAAMLAAAAAAwsAAAAADCwAAAAADCwAAAAAMDAAgAAAMDAAgAAAAADCwAAAAAMLAAAAAAMLAAAAAAwsAAAAAAwsFQAAAAAwMACAAAAAAMLAAAAAAMLAAAAAAwsAAAAADCwAAAAADCwAAAAAMDAAgAAAMDAAgAAAAADCwAAAAAMLAAAAAAMLAAAAAAwsAAAAAAwsAAAAADAwAIAAAAAAwsAAAAAAwsAAAAADCwAAAAADCwAAAAAMLAAAAAAwMACAAAAwMACAAAAAAMLAAAAAAMLAAAAAAwsAAAAADCwAAAAADCwAAAAAMDAAgAAAAADCwAAAAADCwAAAAAMLAAAAAAMLAAAAAAwsAAAAADAwAIAAADAwAIAAAAAAwsAAAAAAwsAAAAADCwAAAAAMLAAAAAAMLAAAAAAwMACAAAAwMACAAAAAAMLAAAAAAwsAAAAAAwsAAAAADCwAAAAADCwAAAAAMDAAgAAAAADCwAAAAADCwAAAAAMLAAAAAAwsAAAAAAwsAAAAADAwAIAAADAwAIAAAAAAwsAAAAADCwAAAAADCwAAAAAMLAAAAAAMLAAAAAAwMACAAAAAAMLAAAAAAMLAAAAAAwsAAAAAAwsAAAAADCwAAAAAMDAAgAAAMDAAgAAAAADCwAAAAADCwAAAAAMLAAAAAAwsAAAAAAwsAAAAADAwAIAAAAAAwsAAAAAAwsAAAAADCwAAAAADCwAAAAAMLAAAAAAwMACAAAAwMACAAAAAAMLAAAAAAMLAAAAAAwsAAAAADCwAAAAADCwAAAAAMDAAgAAAMDAAgAAAAADCwAAAAAMLAAAAAAMLAAAAAAwsAAAAAAwsAAAAADAwAIAAAAAAwsAAAAAAwsAAAAADCwAAAAAMLAAAAAAMLAAAAAAwMACAAAAwMACAAAAAAMLAAAAAAwsAAAAAAwsAAAAADCwAAAAADCwAAAAAMDAAgAAAAADCwAAAAADCwAAAAAMLAAAAAAMLAAAAAAwsAAAAADAwAIAAADAwAIAAAAAAwsAAAAAAwsAAAAADCwAAAAAMLAAAAAAMLAAAAAAwMACAAAAAAMLAAAAAAMLAAAAAAwsAAAAAAwsAAAAADCwAAAAAMDAAgAAAMDAAgAAAAADCwAAAAADCwAAAAAMLAAAAAAwsAAAAAAwsAAAAADAwAIAAADAwAIAAAAAAwsAAAAADCwAAAAADCwAAAAAMLAAAAAAMLAAAAAAwMACAAAAAAMLAAAAAAMLAAAAAAwsAAAAADCwAAAAADCwAAAAAMDAAgAAAMDAAgAAAAADCwAAAAAMLAAAAAAMLAAAAAAwsAAAAAAwsAAAAADAwAIAAACAywJEovciCAzgEQAAAABJRU5ErkJggg==#gh-light-mode-only)![Where it happens](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAABkAAAADICAIAAAA/Xbp/AAAE8ElEQVR42u3YIREAAAgEwY+CQtM/HQnwiJ3ZBCcv1QMAAAAAb0UCAAAAAAwsAAAAADCwAAAAADCwAAAAAMDAAgAAAAADCwAAAAADCwAAAAAMLAAAAAAMLAAAAAAwsAAAAADAwAIAAADAwAIAAAAAAwsAAAAAAwsAAAAADCwAAAAAMLAAAAAAMLAAAAAAwMACAAAAwMACAAAAAAMLAAAAAAwsAAAAAAwsAAAAADCwAAAAADCwVAAAAADAwAIAAAAAAwsAAAAAAwsAAAAADCwAAAAAMLAAAAAAMLAAAAAAwMACAAAAwMACAAAAAAMLAAAAAAwsAAAAAAwsAAAAADCwAAAAADCwAAAAAMDAAgAAAAADCwAAAAADCwAAAAAMLAAAAAAMLAAAAAAwsAAAAADAwAIAAADAwAIAAAAAAwsAAAAAA0sFAAAAAAwsAAAAADCwAAAAADCwAAAAAMDAAgAAAAADCwAAAAADCwAAAAAMLAAAAAAMLAAAAAAwsAAAAADAwAIAAADAwAIAAAAAAwsAAAAAAwsAAAAADCwAAAAAMLAAAAAAMLAAAAAAwMACAAAAwMACAAAAAAMLAAAAAAwsAAAAAAwsAAAAADCwAAAAADCwAAAAAMDAAgAAAAADCwAAAAADCwAAAAAMLAAAAAAwsAAAAAAwsAAAAADAwAIAAADAwAIAAAAAAwsAAAAADCwAAAAADCwAAAAAMLAAAAAAMLAAAAAAwMACAAAAAAMLAAAAAAMLAAAAAAwsAAAAAAwsAAAAADCwAAAAAMDAAgAAAMDAAgAAAAADCwAAAAADCwAAAAAMLAAAAAAwsAAAAAAwsAAAAADAwAIAAAAAAwsAAAAAAwsAAAAADCwAAAAADCwAAAAAMLAAAAAAwMACAAAAwMACAAAAAAMLAAAAAAMLAAAAAAwsAAAAADCwAAAAADCwAAAAAMDAAgAAAMDAAgAAAAADCwAAAAAMLAAAAAAMLAAAAAAwsAAAAAAwsAAAAADAwAIAAAAAAwsAAAAAAwsAAAAADCwAAAAAMLAAAAAAMLAAAAAAwMACAAAAwMACAAAAAAMLAAAAAAwsAAAAAAwsAAAAADCwAAAAADCwAAAAAMDAAgAAAAADCwAAAAADCwAAAAAMLAAAAAAMLAAAAAAwsAAAAADAwAIAAADAwAIAAAAAAwsAAAAAAwsAAAAADCwAAAAAMLAAAAAAMLAAAAAAwMACAAAAAAMLAAAAAAMLAAAAAAwsAAAAAAwsAAAAADCwAAAAAMDAAgAAAMDAAgAAAAADCwAAAAADCwAAAAAMLAAAAAAwsAAAAAAwsAAAAADAwAIAAADAwAIAAAAAAwsAAAAADCwAAAAADCwAAAAAMLAAAAAAMLAAAAAAwMACAAAAAAMLAAAAAAMLAAAAAAwsAAAAADCwAAAAADCwAAAAAMDAAgAAAMDAAgAAAAADCwAAAAAMLAAAAAAMLAAAAAAwsAAAAAAwsAAAAADAwAIAAAAAAwsAAAAAAwsAAAAADCwAAAAADCwAAAAAMLAAAAAAwMACAAAAwMACAAAAAAMLAAAAAAMLAAAAAAwsAAAAADCwAAAAADCwAAAAAMDAAgAAAAADCwAAAAADCwAAAAAMLAAAAAAMLAAAAAAwsAAAAADAwAIAAADAwAIAAAAAAwsAAAAAAwsAAAAADCwAAAAAuCyDo03BYnr8nQAAAABJRU5ErkJggg==#gh-dark-mode-only)\n\nCloses #4356` : ''),
  RerunChecks: () => ok(undefined),
  ResolveThread: () => ok(undefined),
  RequestCopilotReview: () => ok(undefined),
  Message: (_task, file) => { try { return ok(mockMessage(file)) } catch (e) { return Promise.reject(String(e)) } },
  SendMessage: (_task, file, text, urgent) => ok(mockSend(file, text, urgent)),
  DismissMessage: (task, file, dismiss) => { const m = mockMessages[file]; if (m) m.state = dismiss ? 'dismissed' : ''; changed(find(task)); return ok(undefined) },
  OpenURL: () => ok(undefined),
  MarkPRReady: (id) => { const t = find(id); t.draft = false; t.labels = [...(t.labels ?? []), 'ready']; changed(t); return ok(undefined) },
  OpenInZed: (id, sid) => {
    const t = find(id), p = proj(t.project), s = t.steps.find((x) => `${t.id}/${x.key}` === sid)
    if (s?.sha) return ok([`$ zed zed://git/commit/${s.sha}?repo=${p.path}/.worktrees/${t.slug}`])
    return ok([`$ zed ${p.path}/.worktrees/${t.slug}`])
  },
  OpenProjectInZed: () => ok(undefined),
  ProjectWorktrees: (id) => {
    const p = proj(id)
    const open = T.filter((t) => t.project === p.id && !t.archived)
    return ok([{ path: p.path, branch: p.baseBranch, main: true }, ...open.map((t) => ({ path: `${p.path}/.worktrees/${t.slug}`, branch: t.branch ?? 'ar-' + t.slug, main: false }))])
  },
  ProjectBranches: (id) => {
    const p = proj(id)
    const own = T.filter((t) => t.project === p.id && !t.removed)
    return ok([...own.map((t) => ({ name: t.branch ?? 'ar-' + t.slug, path: t.archived ? '' : `${p.path}/.worktrees/${t.slug}` })), { name: p.baseBranch, path: p.path }])
  },
  OpenWorktreeInZed: () => ok(undefined),
  OpenBranchInZed: () => ok(undefined),
  ReadArtifact: (sid) => ok(mockArtifact(sid)),
  TerminalURL: (sid) => ok('mock:' + sid),
  ResumeStep: (sid) => (new URLSearchParams(location.search).get('elsewhere') ? Promise.reject('Claude Code is still running this session in another process') : ok('mock:' + sid)),
  ResumeStepAnyway: (sid) => ok('mock:' + sid),
  SessionElsewhere: (sid) => {
    if (!new URLSearchParams(location.search).get('elsewhere')) return ok([])
    const t = find(sid.slice(0, sid.lastIndexOf('/'))), s = t.steps.find((x) => `${t.id}/${x.key}` === sid)
    return ok([{ pid: 48213, cmd: `claude --resume ${s?.session ?? ''}` }])
  },
  StepChanges: (sid) => {
    const t = find(sid.slice(0, sid.lastIndexOf('/'))), s = t.steps.find((x) => `${t.id}/${x.key}` === sid)
    const i = s ? t.steps.indexOf(s) : -1, last = i === t.steps.length - 1
    const next = t.steps[i + 1], via = !s?.sha && next?.sha ? next : undefined
    const sha = s?.sha || via?.sha
    if (s?.agent === 'copilot') return ok({ source: 'branch', sha: '', base: 'main', via: '', files: [
      { path: 'internal/unlock/ble.go', status: 'M', added: 42, deleted: 9, binary: false, repo: 'core', task: t.id },
      { path: 'go.sum', status: 'M', added: 6, deleted: 2, binary: false, repo: 'core', task: t.id },
      { path: 'src/unlock/client.ts', status: 'M', added: 14, deleted: 3, binary: false, repo: 'app', task: 'sister-1' },
    ] })
    if (sha) return ok({ source: 'commit', sha, via: via ? displayName(agent(via.agent), via.n) : '', files: [
      { path: 'internal/unlock/ble.go', status: 'M', added: 42, deleted: 9, binary: false },
      { path: 'internal/unlock/retry.go', status: 'A', added: 61, deleted: 0, binary: false },
      { path: 'internal/unlock/retry_test.go', status: 'A', added: 88, deleted: 0, binary: false },
      { path: 'config/defaults.yaml', status: 'M', added: 2, deleted: 1, binary: false },
    ] })
    if (last && s) return ok({ source: 'worktree', sha: '', via: '', files: [
      { path: 'internal/unlock/ble.go', status: 'M', added: 18, deleted: 4, binary: false },
      { path: 'internal/unlock/budget.go', status: '?', added: 27, deleted: 0, binary: false },
    ] })
    return ok({ source: '', sha: '', via: '', files: [] })
  },
  FileDiff: (_sid, path) => ok({ path, binary: false, truncated: false, old: '', new: Array.from({ length: 80 }, (_, i) => `// line ${i + 1}`).join('\n') + '\n', sources: true, diff: /pricing|tariff/.test(path) ? PRICING_DIFF(path) : [
    `diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`,
    '@@ -12,7 +12,12 @@ func (c *Conn) Unlock(ctx context.Context) error {',
    ' \tif c.closed {', ' \t\treturn ErrClosed', ' \t}', '-\treturn c.send(ctx, cmdUnlock)',
    '+\treturn withRetry(ctx, c.cfg.RetryBudget, func() error {', '+\t\treturn c.send(ctx, cmdUnlock)', '+\t})',
    ' }', ' ', '@@ -40,3 +45,4 @@ func dial(addr string) (*Conn, error) {', ' \tc := &Conn{addr: addr}', '+\tc.cfg = defaultConfig()', ' \treturn c, nil',
  ].join('\n') }),
  SetFocused: () => ok(undefined),
  SetNotifications: (on) => { settings.config.notifications = on; return ok(undefined) },
  SetFoldWords: (w) => { settings.config.foldWords = w; emit('settings:changed', settings); return ok(undefined) },
  SisterFileDiff: (_sid, _task, path) => api.FileDiff(_sid, path),
  SetMaxTabs: (n) => { settings.config.maxTabs = n; emit('settings:changed', settings); return ok(undefined) },
  SetRules: (r) => { settings.config.rules = r; return ok(undefined) },
  SystemClaudeMd: () => ok({ path: '~/.claude/CLAUDE.md', exists: true, synced: mockSynced }),
  OverrideSystemClaudeMd: () => { mockSynced = true; return ok('~/.claude/CLAUDE.md.bak-20261102-101500') },
  ChooseFolder: () => ok('~/notes/pony-kb'),
  ChooseFiles: () => ok(['~/Pictures/ride-summary.png', '~/Downloads/crash.log']),
  GetSettings: () => ok(settings),
  SaveAgents: (a) => { settings.agents = a; agents.splice(0, agents.length, ...a); emit('settings:changed', settings); T.forEach(changed); return ok(undefined) },
  SetNotes: (id, notes) => { const t = find(id); t.notes = notes; changed(t); return ok(undefined) },
  SetTodos: (id, todos) => { if (!id) { others = todos; emit('todos:changed', others); return ok(undefined) } const t = find(id); for (const x of [t, ...T.filter((y) => y.sisterOf?.includes(t.id) || t.sisterOf?.includes(y.id))]) { x.todos = todos; changed(x) } return ok(undefined) },
  ReloadRollout: () => ok(undefined),
  SetPrompt: (id, text) => { const p = settings.prompts.find((x) => x.id === id); if (p) p.text = text || p.default; emit('settings:changed', settings); return ok(undefined) },
  AgentContext: (a) => ok([
    { title: 'System prompt', where: "Appended to Claude Code's own system prompt", text: '# Jockey step\n- task: core:1234 (Example task), project core\n\n# Writing\n- Mark each claim you have not verified.' },
    { title: 'Command /jockey:' + a.id, where: "The step's first message", text: `You are the Jockey **${a.name}** agent.\n\n${a.instructions}` },
  ]),
  SaveContext: (c) => { settings.context[c.id] = c; emit('settings:changed', settings); return ok(undefined) },
  SaveProject: (p) => { const i = projects.findIndex((x) => x.id === p.id); if (i >= 0) projects[i] = p; else projects.push(p); emit('settings:changed', settings); return ok(undefined) },
  RemoveProject: (id) => { const i = projects.findIndex((x) => x.id === id); if (i >= 0) projects.splice(i, 1); emit('settings:changed', settings); return ok(undefined) },
  AddProject: () => Promise.reject('The folder picker needs the desktop app'),
  AddProjectPath: () => Promise.reject('Adding projects needs the desktop app'),
  SetSessionView: (view) => { settings.config.appearance.sessionView = view as any; emit('settings:changed', settings); return ok(undefined) },
  StepChat: (step) => ok({ items: mockTrusting.has(step) ? [] : mockChat(step), offset: 1, reset: true, title: find(step.split('/')[0]).title, found: true, live: true, suggestion: 'run the unlock tests again with the retry budget at 5', trust: mockTrusting.has(step) ? '/Users/me/pony-core/.worktrees/4356' : '',
    skills: [{ name: 'jockey:implement', description: 'Jockey Implement agent' }, { name: 'jockey:review', description: 'Jockey Review agent' }, { name: 'archify', description: 'Create validated architecture diagrams as explorable HTML' }, { name: 'humanizer:humanizer', description: 'Rewrite AI-sounding text' }],
    status: { model: 'claude-opus-5-5', modelName: 'Opus 5.5', effort: 'xhigh', contextUsed: 61400, contextSize: 200000, plan: { fiveHour: 23, fiveHourReset: Math.floor(Date.now() / 1000) + 7200, week: 41, weekReset: Math.floor(Date.now() / 1000) + 3 * 86400, at: 1 } } }),
  StepTitle: (step) => ok(find(step.split('/')[0]).title),
  SetStepModel: () => ok(undefined),
  AnswerQuestions: () => ok(undefined),
  TrustFolder: (step) => { mockTrusting.delete(step); return ok(undefined) },
  StepFiles: (_s, q) => ok(['internal/', 'internal/unlock/', 'internal/unlock/ble.go', 'internal/unlock/budget.go', 'internal/config/config.go', 'README.md'].filter((f) => f.toLowerCase().includes(q.toLowerCase()))),
  AttachToStep: (_s, files) => ok(files.map((f) => '/home/me/.jockey/runs/core/4356/attachments/' + f.split('/').pop())),
  SendToStep: (step, text) => { (chatSent[step] ??= []).push({ kind: 'user', id: '', text, tool: '', input: null, diff: '', isError: false, at: new Date().toISOString() }); return ok(undefined) },
  SideQuestion: (_step, q) => new Promise((r) => setTimeout(() => r(mockAnswer(q)), 1100)),
  InterruptStep: () => ok(undefined),
  SetTheme: (theme, mode) => { Object.assign(settings.config.appearance, { theme, mode }); emit('settings:changed', settings); return ok(undefined) },
  SaveAppearance: (a, z) => { settings.config.appearance = a; settings.config.zedCommand = z; emit('settings:changed', settings); return ok(undefined) },
  CheckPrerequisites: () => ok([
    { project: '', ok: true, label: 'Zed CLI', detail: '"zed" on PATH' },
    { project: '', ok: true, label: 'GitHub CLI', detail: 'gh authenticated' },
    ...projects.map((p) => ({ project: p.id, ok: true, label: 'Worktrees excluded', detail: '.worktrees/ in .git/info/exclude' })),
  ]),
}

const PRICING_DIFF = (path: string) => (path.endsWith('.tf') ? [
  `diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`,
  '@@ -8,6 +8,12 @@ resource "pony_tariff" "minute" {', '   region   = each.key', '   currency = "EUR"', '-  rounding = "second"', '+  rounding = var.rounding', ' }', ' ',
  '+variable "rounding" {', '+  description = "How a ride\'s duration is rounded before pricing"', '+  type        = string', '+  default     = "ceil_minute"', '+}',
] : [
  `diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`,
  '@@ -14,9 +14,10 @@ package pricing', ' // RoundDuration is the one rounding rule for every price.', ' func RoundDuration(d time.Duration) decimal.Decimal {', '-\tsecs := d.Seconds()', '-\treturn decimal.NewFromFloat(secs / 60)', '+\tmins := decimal.NewFromFloat(d.Minutes()).Ceil()', '+\tif mins.IsZero() {', '+\t\treturn decimal.NewFromInt(1)', '+\t}', '+\treturn mins', ' }',
  ' ', '@@ -40,3 +41,4 @@ func Price(r Ride, t Tariff) Money {', ' \tmins := RoundDuration(r.Duration)', '+\tr.PricePerMinuteCents = t.PerMinute.Cents()', ' \treturn t.PerMinute.Mul(mins)',
]).join('\n')

// Explain in the browser mock: a canned answer by what the question quotes (no model is called).
function mockAnswer(q: string): string {
  const asked = /Earlier in this thread/.test(q)
  if (asked) return 'Good question. In this change the answer is **no**: nothing outside the unlock code depends on it, so the behaviour stays local. (Mock reply.)'
  if (/break|wrong|risk/i.test(q)) return '**What could go wrong:** the retry waits between attempts, so a rider who cancels during a pause only sees the unlock stop when the pause ends.\n\nWith a larger budget the total wait grows quickly: five attempts can take several seconds.'
  if (/withRetry|RetryBudget/.test(q)) return '**In short:** the unlock is no longer sent once. `withRetry` runs it up to `c.cfg.RetryBudget` times (3 by default), waiting longer between attempts, and returns the last error if every attempt fails.\n\nThe old line, `return c.send(ctx, cmdUnlock)`, is what the function now wraps.'
  if (/ErrClosed|closed/.test(q)) return '**In short:** an unchanged guard. If the connection is already closed there is nothing to retry, so it returns `ErrClosed` before the retry code is reached.'
  if (/defaultConfig|cfg|dial/.test(q)) return '**In short:** `dial` loads the default config on every new connection. That is where the default retry budget of 3 comes from.'
  if (/exponential|backoff/.test(q)) return '**In plain words:** when an attempt fails, the app waits before trying again, and the wait doubles each time, so a struggling connection is not hammered.'
  if (/go test|Tests|passes/.test(q)) return '**In plain words:** the tests were run and passed. The new test makes a fake Bluetooth link drop once and checks the unlock still succeeds on the second try.'
  return '**In short:** this part is about the unlock retry change.\n\nAsk a follow-up if you want the reason behind one detail. (Mock reply.)'
}
