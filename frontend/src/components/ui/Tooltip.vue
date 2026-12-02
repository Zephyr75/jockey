<script setup lang="ts">
// Hover tooltips for everything that has a title="…": the native ones take
// about a second to show and look like the system's. This one watches the page
// (so no component has to change), takes the title over while the pointer is on
// the element, shows it once the pointer has rested on it a moment (a quick
// pass or a normal click shows none; moving on from a tooltip shows the next
// one sooner) and puts the title back when it hides. A trailing
// shortcut in brackets, like "Hide tasks (⌥E)", is drawn as a key.
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'

const text = ref('')
const key = ref('')
const shown = ref(false)
const box = ref<HTMLElement>()
const pos = ref({ left: 0, top: 0 })
let cur: HTMLElement | null = null
let timer = 0
let lastHide = 0

const DELAY = 600 // ms the pointer rests on an element before its tooltip shows
const WARM = 200 // the same while one was showing a moment ago
const SHORTCUT = /^(.*?)\s*\(([^()]{1,16})\)$/
const isKeys = (s: string) => /[⌘⌥⇧⌃↵]/.test(s) || /^(Ctrl|Alt|Shift|Esc|Enter|Tab|Cmd)\b/.test(s)

function restore() {
  if (cur && cur.dataset.tip !== undefined) {
    // A re-render may have set a newer title meanwhile: keep that one.
    if (!cur.hasAttribute('title')) cur.setAttribute('title', cur.dataset.tip)
    delete cur.dataset.tip
  }
}
function hide() {
  window.clearTimeout(timer)
  if (shown.value) lastHide = Date.now()
  shown.value = false
  restore()
  cur = null
}
function place() {
  const el = cur
  const b = box.value
  if (!el || !b) return
  const r = el.getBoundingClientRect()
  const w = b.offsetWidth
  const h = b.offsetHeight
  const left = Math.min(window.innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2))
  let top = r.bottom + 8
  if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 8) // no room below: above
  pos.value = { left: Math.round(left), top: Math.round(top) }
}
function show() {
  const el = cur
  if (!el || !el.isConnected) return hide()
  const raw = el.dataset.tip ?? ''
  if (!raw.trim()) return
  const m = raw.match(SHORTCUT)
  if (m && isKeys(m[2])) [text.value, key.value] = [m[1], m[2]]
  else [text.value, key.value] = [raw, '']
  shown.value = true
  void nextTick(place)
}
function over(e: PointerEvent) {
  if (cur && !cur.isConnected) hide()
  const target = e.target as Element | null
  const el = target?.closest?.('[title], [data-tip]') as HTMLElement | null
  if (!el || !(el instanceof HTMLElement)) return
  if (el === cur) return
  hide()
  const title = el.getAttribute('title')
  if (title) {
    el.dataset.tip = title
    el.removeAttribute('title') // the native tooltip would show on top of this one
  }
  if (!el.dataset.tip) return
  cur = el
  window.clearTimeout(timer)
  timer = window.setTimeout(show, Date.now() - lastHide < 600 ? WARM : DELAY)
}
function out(e: PointerEvent) {
  if (cur && e.relatedTarget instanceof Node && cur.contains(e.relatedTarget)) return
  hide()
}

onMounted(() => {
  document.addEventListener('pointerover', over, true)
  document.addEventListener('pointerout', out, true)
  document.addEventListener('pointerdown', hide, true)
  document.addEventListener('keydown', hide, true)
  window.addEventListener('scroll', hide, true)
  window.addEventListener('blur', hide)
})
onBeforeUnmount(() => {
  hide()
  document.removeEventListener('pointerover', over, true)
  document.removeEventListener('pointerout', out, true)
  document.removeEventListener('pointerdown', hide, true)
  document.removeEventListener('keydown', hide, true)
  window.removeEventListener('scroll', hide, true)
  window.removeEventListener('blur', hide)
})
</script>

<template>
  <div v-show="shown" ref="box" class="tip" role="tooltip" :style="{ left: pos.left + 'px', top: pos.top + 'px' }">
    <span class="t">{{ text }}</span>
    <kbd v-if="key">{{ key }}</kbd>
  </div>
</template>

<style scoped>
.tip {
  position: fixed;
  z-index: 200;
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 300px;
  padding: 5px 9px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--elev) 90%, var(--text) 10%);
  color: var(--text);
  font-size: var(--fs-12);
  line-height: 1.4;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.4);
  pointer-events: none;
  animation: tip-in 0.08s ease-out;
}
.t {
  white-space: pre-line;
  overflow-wrap: anywhere;
}
kbd {
  flex: none;
  padding: 0 5px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--text) 14%, transparent);
  color: var(--muted);
  font-family: var(--mono);
  font-size: var(--fs-11);
  line-height: 17px;
}
@keyframes tip-in {
  from {
    opacity: 0;
    transform: translateY(-2px);
  }
}
</style>
