<script setup lang="ts">
// The little toolbar under text just selected in a diff or a report: Explain
// or Comment. Nothing opens until one is chosen. It goes with a click
// elsewhere, Esc, or a new selection, and follows the text when it scrolls.
// While it shows, ⌘C copies the text selected.
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { selectionRect } from '../../lib/marks'
import { jockey } from '../../lib/state'
import Icon from '../ui/Icon.vue'

const bar = ref<HTMLDivElement>()
const at = ref<{ left: number; top: number } | null>(null)

function place() {
  const r = selectionRect()
  const w = bar.value?.offsetWidth ?? 0
  const h = bar.value?.offsetHeight ?? 0
  // hidden when the text scrolled out of the popups
  const inside = r && r.bottom > 56 && r.top < innerHeight - 48
  if (!r || !inside) return void (at.value = null)
  let top = r.bottom + 6
  if (top + h > innerHeight - 52) top = r.top - h - 6
  at.value = { left: Math.max(8, Math.min(r.right - w, innerWidth - w - 8)), top }
}
watch(
  () => jockey.selection,
  async (s) => {
    at.value = null
    if (!s) return
    await nextTick() // the marks are set after the render
    await nextTick()
    place()
  },
)
const away = (e: MouseEvent) => {
  if (jockey.selection && !bar.value?.contains(e.target as Node)) jockey.selection = null
}
// Esc drops the selection; ⌘C (Ctrl+C) copies its text, as it would the browser's.
const onKey = (e: KeyboardEvent) => {
  if (!jockey.selection) return
  if (e.key === 'Escape') {
    e.stopPropagation()
    jockey.selection = null
  } else if (e.key.toLowerCase() === 'c' && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
    e.preventDefault()
    e.stopPropagation()
    void jockey.copy(jockey.selectionText)
  }
}
// The Edit menu's Copy (or ⌘C, when the menu takes it) copies it too.
const onCopy = (e: ClipboardEvent) => {
  if (!jockey.selection || !e.clipboardData || !window.getSelection()?.isCollapsed) return
  e.clipboardData.setData('text/plain', jockey.selectionText)
  e.preventDefault()
}
onMounted(() => {
  window.addEventListener('mousedown', away, true)
  window.addEventListener('keydown', onKey, true)
  document.addEventListener('copy', onCopy)
  window.addEventListener('scroll', place, true)
  window.addEventListener('resize', place)
})
onBeforeUnmount(() => {
  window.removeEventListener('mousedown', away, true)
  window.removeEventListener('keydown', onKey, true)
  document.removeEventListener('copy', onCopy)
  window.removeEventListener('scroll', place, true)
  window.removeEventListener('resize', place)
})
</script>

<template>
  <div v-if="jockey.selection" ref="bar" class="bar popup" :style="at ? { left: at.left + 'px', top: at.top + 'px' } : { visibility: 'hidden' }" role="toolbar" aria-label="What to do with the selected text">
    <button class="e" title="Ask Claude to explain it. Claude only reads." @click="jockey.compose('explain')"><Icon name="explain" :size="14" />Explain</button>
    <span class="sep"></span>
    <button class="c" title="Queue a comment for the next step" @click="jockey.compose('comment')"><Icon name="comment" :size="14" />Comment</button>
  </div>
</template>

<style scoped>
/* the popups' surface, raised a step above them so it stands out of the code
   behind it, and a tighter, darker shadow: no outline */
.bar {
  position: fixed;
  z-index: 22;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--elev) 100%, var(--text) 11%);
  box-shadow:
    0 2px 6px light-dark(rgba(0, 0, 0, 0.14), rgba(0, 0, 0, 0.5)),
    0 10px 28px light-dark(rgba(0, 0, 0, 0.2), rgba(0, 0, 0, 0.6));
}
button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 9px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--text);
  font-size: var(--fs-12-5);
  font-weight: 500;
}
button:hover {
  background: color-mix(in srgb, var(--elev) 100%, var(--text) 20%);
}
.c {
  color: var(--accent);
}
.sep {
  width: 1px;
  height: 16px;
  background: var(--border);
}
</style>
