// The Go App service, bound by Wails at window.go.app.App, and its events
// at window.runtime. In a plain browser (npm run dev) a mock built from the
// UI preview's fixtures stands in, so the UI can be worked on without Go.

import type { FileDiff, Issue, SystemMemory, Agent, Artifact, Bootstrap, Changes, Chat, Check, Context, Proc, Project, Settings, Step, Task, Appearance, Note, ContextPart, Todo, TaskIssue, Worktree, Branch, Message } from './types'

export interface Api {
  Bootstrap(): Promise<Bootstrap>
  SaveTabs(json: string): Promise<void>
  WarmTasks(): Promise<void>
  ListTasks(): Promise<Task[]>
  IssueTitle(project: string, issue: string): Promise<string>
  MyIssues(project: string): Promise<Issue[]>
  OpenIssues(project: string): Promise<Issue[]>
  IssuePreview(project: string, issue: string): Promise<Artifact>
  GetTaskIssue(task: string): Promise<TaskIssue>
  Message(task: string, file: string): Promise<Message>
  SendMessage(task: string, file: string, text: string, urgent: boolean): Promise<string>
  DismissMessage(task: string, file: string, dismiss: boolean): Promise<void>
  CreateTask(project: string, issue: string, description: string, branch: string, runPlan: boolean, files: string[]): Promise<Task>
  StartStep(task: string, agent: string, guidance: string, n: number): Promise<Step>
  AllowOnce(step: string): Promise<void>
  MarkDone(step: string): Promise<void>
  SkipStep(step: string, ok: boolean): Promise<void>
  StopStep(step: string): Promise<void>
  SetIssuesRepo(repo: string): Promise<void>
  SetBranchPrefix(prefix: string): Promise<void>
  RerunStep(step: string): Promise<void>
  ArchiveTask(task: string): Promise<void>
  SetInactive(task: string, inactive: boolean): Promise<void>
  StarTask(task: string, on: boolean): Promise<void>
  StarStep(step: string, on: boolean): Promise<void>
  RestoreTask(task: string): Promise<void>
  DeleteTask(task: string): Promise<string[]>
  OpenInZed(task: string, step: string): Promise<string[]>
  OpenRunDir(task: string): Promise<void>
  OpenURL(link: string): Promise<void>
  MarkPRReady(task: string): Promise<void>
  OpenProjectInZed(project: string): Promise<void>
  ProjectWorktrees(project: string): Promise<Worktree[]>
  ProjectBranches(project: string): Promise<Branch[]>
  OpenWorktreeInZed(project: string, path: string): Promise<void>
  OpenBranchInZed(project: string, branch: string): Promise<void>
  ReadArtifact(step: string): Promise<Artifact>
  TerminalURL(step: string): Promise<string>
  ResumeStep(step: string): Promise<string>
  ResumeStepAnyway(step: string): Promise<string>
  SessionElsewhere(step: string): Promise<Proc[]>
  StepChanges(step: string): Promise<Changes>
  FileDiff(step: string, path: string): Promise<FileDiff>
  RevertStep(step: string): Promise<void>
  RefreshPR(task: string): Promise<void>
  PRDescription(task: string): Promise<string>
  RerunChecks(task: string, link: string): Promise<void>
  ResolveThread(task: string, thread: string): Promise<void>
  RequestCopilotReview(task: string): Promise<void>
  SetFocused(focused: boolean): Promise<void>
  SetNotifications(on: boolean): Promise<void>
  SetMaxTabs(n: number): Promise<void>
  SetFoldWords(words: string[]): Promise<void>
  SisterFileDiff(step: string, task: string, path: string): Promise<FileDiff>
  SetRules(rules: string): Promise<void>
  SystemClaudeMd(): Promise<SystemMemory>
  OverrideSystemClaudeMd(): Promise<string>
  ChooseFolder(title: string): Promise<string>
  ChooseFiles(title: string): Promise<string[] | null>
  GetSettings(): Promise<Settings>
  SaveAgents(agents: Agent[]): Promise<void>
  SaveContext(c: Context): Promise<void>
  SetPrompt(id: string, text: string): Promise<void>
  SetNotes(task: string, notes: Note[]): Promise<void>
  SetTodos(task: string, todos: Todo[]): Promise<void>
  ReloadRollout(task: string): Promise<void>
  AgentContext(a: Agent, project: string): Promise<ContextPart[]>
  SaveProject(p: Project): Promise<void>
  RemoveProject(id: string): Promise<void>
  AddProject(): Promise<Project | null>
  AddProjectPath(dir: string): Promise<Project | null>
  SetTheme(theme: string, mode: string): Promise<void>
  SetSessionView(view: string): Promise<void>
  StepChat(step: string, offset: number): Promise<Chat>
  StepTitle(step: string): Promise<string>
  SendToStep(step: string, text: string): Promise<void>
  SideQuestion(step: string, question: string): Promise<string>
  InterruptStep(step: string): Promise<void>
  SetStepModel(step: string, model: string, effort: string): Promise<void>
  AttachToStep(step: string, files: string[]): Promise<string[]>
  StepFiles(step: string, query: string): Promise<string[]>
  AnswerQuestions(step: string, answers: { multi: boolean; count: number; picks: number[]; other: string }[]): Promise<void>
  TrustFolder(step: string): Promise<void>
  SaveAppearance(a: Appearance, zedCommand: string): Promise<void>
  CheckPrerequisites(): Promise<Check[]>
}

type Handler = (data: any) => void

const w = window as any
export const isDesktop = !!w.go?.app?.App

let impl: Api
let subscribe: (event: string, fn: Handler) => () => void

if (isDesktop) {
  impl = new Proxy({} as Api, {
    get: (_t, name: string) => (...args: unknown[]) => w.go.app.App[name](...args),
  })
  subscribe = (event, fn) => w.runtime.EventsOn(event, fn)
} else {
  const mock = await import('./mock')
  impl = mock.api
  subscribe = mock.on
}

export const api: Api = impl

/** on subscribes to a Go event; it returns the unsubscribe function. */
export function on(event: string, fn: Handler): () => void {
  return subscribe(event, fn)
}

/** errorText turns a rejected binding call into a message. */
export function errorText(e: unknown): string {
  if (typeof e === 'string') return e
  if (e instanceof Error) return e.message
  return String(e)
}
