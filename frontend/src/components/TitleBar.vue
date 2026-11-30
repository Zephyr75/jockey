<script setup lang="ts">
// jockey's top bar is the window's titlebar: drag it to move the window,
// double-click to maximise. On Linux and Windows the window is frameless and
// the controls are drawn here; macOS keeps its traffic lights.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { jockey } from '../lib/state'
import { label } from '../lib/keymap'
import { isFullscreen, isMaximised, minimise, quit, toggleMaximise } from '../lib/window'
import Icon from './ui/Icon.vue'

const t = computed(() => jockey.selTask)
const scopeOpen = (m: string) => jockey.overlay === 'scope' && jockey.scope === m
const controls = computed(() => jockey.os !== 'darwin')
const todosKey = computed(() => label(jockey.settings?.keymap.todos?.[0]))

const maximised = ref(false)
const fullscreen = ref(false)
const sync = async () => {
  maximised.value = await isMaximised()
  fullscreen.value = await isFullscreen()
}
onMounted(() => {
  void sync()
  window.addEventListener('resize', sync)
})
onBeforeUnmount(() => window.removeEventListener('resize', sync))

// Double-click on the bar itself (not on a button) maximises, like a native titlebar.
function dblclick(e: MouseEvent) {
  if (!controls.value) return
  if ((e.target as HTMLElement).closest('button, input')) return
  toggleMaximise()
}
</script>

<template>
  <header :class="{ mac: jockey.os === 'darwin', full: fullscreen }" @dblclick="dblclick">
    <button class="menu" :class="{ on: jockey.view === 'settings' }" aria-label="Settings" title="Settings" @click="jockey.command('settings')">
      <Icon name="menu" :size="15" />
    </button>
    <template v-if="jockey.view === 'board' && t">
      <button class="crumb project" title="Open a project in Zed" :class="{ on: scopeOpen('project') }" @click="jockey.openOverlay('scope', 'project')">
        {{ t.projectName }}<Icon name="chevron" :size="12" />
      </button>
      <span class="sep" aria-hidden="true">/</span>
      <button class="crumb" title="Open a worktree in Zed" :class="{ on: scopeOpen('worktree') }" @click="jockey.openOverlay('scope', 'worktree')">
        <Icon name="worktree" :size="12" /><span class="ct">{{ t.worktreeRel }}</span>
      </button>
      <span class="sep" aria-hidden="true">/</span>
      <button class="crumb" title="Open a branch in Zed" :class="{ on: scopeOpen('branch') }" @click="jockey.openOverlay('scope', 'branch')">
        <Icon name="branch" :size="12" /><span class="ct">{{ t.branch }}</span>
      </button>
    </template>
    <span v-else-if="jockey.view === 'settings'" class="muted label">Settings</span>
    <span class="grow"></span>
    <button class="act" :class="{ on: jockey.overlay === 'todos' }" :title="`Todos${todosKey ? ' (' + todosKey + ')' : ''}`" @click="jockey.command('todos')">
      <Icon name="todo" :size="14" />Todos
    </button>
    <button class="act" title="Search tasks" @click="jockey.openOverlay('palette')">
      <Icon name="search" :size="14" />Search
    </button>
    <button class="act" title="New task" @click="jockey.openOverlay('new')">
      <Icon name="plus" :size="14" />New
    </button>
    <div v-if="controls" class="win" aria-label="Window">
      <!-- Zed's Linux window controls (an 8px glyph in a 16px icon, in a 20px round button),
           scaled by Zed's 16px UI font to jockey's 13px: they look as big as Zed's -->
      <button class="wc" aria-label="Minimise" title="Minimise" @click="minimise()">
        <svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M4 8h8" /></svg>
      </button>
      <button class="wc" :aria-label="maximised ? 'Restore' : 'Maximise'" :title="maximised ? 'Restore' : 'Maximise'" @click="toggleMaximise()">
        <svg v-if="maximised" width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M3.5 6.5h6v6h-6z M7.5 6V3.5h5v5H10" /></svg>
        <svg v-else width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M4.5 4.5h7v7h-7z" /></svg>
      </button>
      <button class="wc close" aria-label="Close" title="Close" @click="quit()">
        <svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="square"><path d="M11.5 4.5l-7 7M4.5 4.5l7 7" /></svg>
      </button>
    </div>
  </header>
</template>

<style scoped>
header {
  --wails-draggable: drag;
  display: flex;
  align-items: center;
  gap: 2px;
  flex: none;
  height: 34px;
  padding: 0 6px;
  background: var(--chrome);
  border-bottom: 1px solid var(--border);
  user-select: none;
}
header.mac:not(.full) {
  padding-left: 78px; /* the traffic lights */
}
header:not(.mac) {
  padding-right: 4px;
}
button {
  --wails-draggable: no-drag;
}
.crumb {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 24px;
  padding: 0 8px;
  border-radius: 6px;
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: var(--fs-12); /* Zed's titlebar: LabelSize::Small, XSmall icons */
  white-space: nowrap;
  min-width: 0; /* long worktree and branch names shrink first */
  overflow: hidden;
  text-overflow: ellipsis;
}
.crumb > :deep(svg) {
  flex: none;
}
.ct {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.crumb.project {
  flex: none;
  color: var(--text);
  font-weight: 500;
}
.crumb:hover,
.crumb.on {
  background: var(--hover);
  color: var(--text);
}
.sep {
  /* Zed: a small muted slash at a quarter of its opacity */
  color: var(--muted);
  opacity: 0.25;
  font-size: var(--fs-12);
}
.label {
  padding: 0 6px;
}
.grow {
  flex: 1;
}
/* Todos, Search and New: the same ghost button, an icon and its word */
.act {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 24px;
  padding: 0 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text);
  white-space: nowrap;
}
.act:hover,
.act.on {
  background: var(--hover);
}
.menu {
  width: 28px;
  height: 24px;
  margin-right: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  border: 0;
  background: transparent;
  color: var(--muted);
}
.menu.on,
.menu:hover {
  color: var(--text);
  background: var(--hover);
}
.win {
  flex: none;
  display: flex;
  align-items: center;
  gap: 12px; /* Zed: gap-3 px-3 */
  padding: 0 8px 0 12px;
  height: 24px;
}
.wc {
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--text);
}
.wc:hover {
  background: var(--hover);
  color: var(--text);
}
.wc.close:hover {
  background: var(--approval-bg);
  color: var(--approval);
}
</style>
