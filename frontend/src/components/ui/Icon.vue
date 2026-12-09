<script setup lang="ts">
// jockey's icons, from Lucide (lucide.dev), by the names jockey uses.
import { computed, type Component } from 'vue'
import {
  Archive, Check, ChevronDown, ChevronRight, Copy, Diff, ExternalLink, Eye, File, FoldVertical, Folder, FolderOpen, GitBranch, GitMerge, GitPullRequestArrow, GitPullRequestClosed, GitPullRequestDraft, GripVertical, ListTodo, Maximize2, Menu, UnfoldVertical,
  PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Pencil, Play, Plus, RotateCw, Search, Settings, Split, Square, SquareTerminal, TriangleAlert, Undo2, X,
  ArrowDown, ArrowLeft, ArrowUp, Bot, Brain, Crown, UsersRound, ChevronUp, Lightbulb, ListPlus, SendHorizontal, CircleX, Globe, LoaderCircle, MessageSquare, ShieldAlert, Wrench,
  Monitor, Moon, Sun, CircleDot, Code, TextAlignStart, CircleCheck, CircleDashed, CircleMinus, CornerDownRight, MessageCircleMore, Puzzle, Workflow, MessageCircle, PencilLine, SquarePen, EyeOff, Inbox, Mail, Send, Star,
} from '@lucide/vue'

const props = withDefaults(defineProps<{ name: string; size?: number; stroke?: number }>(), { size: 14, stroke: 2 })

const icons: Record<string, Component> = {
  // the chat view
  send: ArrowUp,
  crown: Crown, // the big sister
  'crown-on': Crown, // filled: a highlighted big sister
  star: Star, // highlight a task or a step
  'star-on': Star, // filled: highlighted
  sisters: UsersRound,
  'send-msg': SendHorizontal,
  queue: ListPlus,
  think: Lightbulb,
  'chevron-up': ChevronUp,
  'arrow-up': ArrowUp,
  'arrow-down': ArrowDown,
  'arrow-left': ArrowLeft,
  agent: Bot,
  explain: MessageCircle, // Explain: a speech bubble
  comment: PencilLine, // Comment: a pencil
  inactive: EyeOff, // a done sister task set aside
  inbox: Inbox,
  mail: Mail,
  message: Send,
  thinking: Brain,
  error: CircleX,
  globe: Globe,
  spinner: LoaderCircle,
  chat: MessageSquare,
  approval: ShieldAlert,
  tool: Wrench,
  'edit-file': SquarePen, // an Edit or a Write in the chat: boxed, like a command
  run: SquareTerminal, // a command: boxed, so the chevron of a folded run of calls never looks like it
  extension: Puzzle,
  delegate: Workflow,
  ask: MessageCircleMore,
  play: Play,
  'play-outline': Play, // the play icon unfilled, beside outline icons
  stop: Square,
  chevron: ChevronDown,
  'chevron-right': ChevronRight,
  folder: Folder,
  'folder-open': FolderOpen,
  branch: GitBranch,
  rebase: GitMerge, // also a merged PR
  search: Search,
  plus: Plus,
  close: X,
  external: ExternalLink,
  file: File,
  terminal: SquareTerminal,
  archive: Archive,
  eye: Eye,
  diff: Diff,
  fold: FoldVertical,
  unfold: UnfoldVertical,
  revert: Undo2,
  issue: CircleDot, // GitHub's open-issue icon
  code: Code, // Zed
  description: TextAlignStart, // a task's own description, when it has no issue
  pr: GitPullRequestArrow,
  'pr-draft': GitPullRequestDraft,
  'pr-closed': GitPullRequestClosed,
  rerun: RotateCw,
  pencil: Pencil,
  check: Check,
  warn: TriangleAlert,
  copy: Copy,
  worktree: Split, // turned to point right, like Zed's worktree icon
  maximize: Maximize2,
  menu: Menu,
  gear: Settings,
  todo: ListTodo,
  // a PR's checks and comments
  pass: CircleCheck,
  pending: CircleDashed,
  skip: CircleMinus,
  reply: CornerDownRight,
  grip: GripVertical,
  // window controls
  // side panels: shown (click hides) or hidden (click shows)
  'panel-left': PanelLeftClose,
  'panel-left-off': PanelLeftOpen,
  'panel-right': PanelRightClose,
  'panel-right-off': PanelRightOpen,
  // a theme's modes (Settings > Appearance)
  dark: Moon,
  light: Sun,
  system: Monitor,
}
const filled = ['stop', 'star-on', 'crown-on'] // solid, like a media button or a mark
const turned = ['worktree']

const icon = computed(() => icons[props.name])
</script>

<template>
  <component :is="icon" v-if="icon" :size="size" :stroke-width="stroke" :fill="filled.includes(name) ? 'currentColor' : 'none'" :style="turned.includes(name) ? { transform: 'rotate(90deg)' } : undefined" aria-hidden="true" />
</template>
