<script setup lang="ts">
// Settings > Appearance: one row per theme (Fleet, Catppuccin, GitHub
// Copilot), each with Dark, Light or System, then fonts and the session view.
import { computed } from 'vue'
import { api } from '../../lib/api'
import { debounce } from '../../lib/debounce'
import { jockey } from '../../lib/state'
import { themes, type ThemeDef } from '../../lib/themes'
import type { ThemeMode, ThemeName } from '../../lib/types'
import Icon from '../ui/Icon.vue'

const ap = computed(() => jockey.settings?.config.appearance)
const modes: { id: ThemeMode; name: string }[] = [
  { id: 'dark', name: 'Dark' },
  { id: 'light', name: 'Light' },
  { id: 'system', name: 'System' },
]

/** The theme's note; in use with System, the variant the OS picks now. */
function note(t: ThemeDef) {
  if (jockey.themeName !== t.id || jockey.themeMode !== 'system') return t.note
  return `${t.note}, now ${jockey.systemLight ? t.lightName : t.darkName}`
}
const chosen = (t: ThemeDef, m: ThemeMode) => jockey.themeName === t.id && jockey.themeMode === m

const views = [
  { id: 'terminal', name: 'Terminal' },
  { id: 'chat', name: 'Chat' },
] as const

async function pick(theme: ThemeName, mode: ThemeMode) {
  const a = jockey.settings?.config.appearance
  if (!a) return
  a.theme = theme
  a.mode = mode
  jockey.edited()
  await jockey.attempt('Could not save the theme', () => api.SetTheme(theme, mode))
}

const save = debounce(() => {
  const s = jockey.settings
  if (!s) return
  const c = JSON.parse(JSON.stringify(s.config))
  void jockey.attempt('Could not save appearance', () => api.SaveAppearance(c.appearance, c.zedCommand))
}, 600)

function setFont(kind: 'ui' | 'term', e: Event) {
  const a = jockey.settings?.config.appearance
  if (!a) return
  const v = (e.target as HTMLInputElement).value.trim()
  const m = /^(.*?)\s+([\d.]+)$/.exec(v)
  const name = m ? m[1] : v
  const size = m ? Number(m[2]) : kind === 'ui' ? a.uiFontSize : a.termFontSize
  if (!name) return
  if (kind === 'ui') {
    a.uiFont = name
    a.uiFontSize = size
  } else {
    a.termFont = name
    a.termFontSize = size
  }
  jockey.edited()
  save()
}
</script>

<template>
  <div class="intro">
    <h1>Appearance</h1>
    <p>Each theme has a dark and a light variant, and System follows your OS setting. Fleet is Fleet Dark and Flatwhite, the themes you use in Zed, Catppuccin is Mocha and Latte, and GitHub Copilot has the GitHub Copilot app's colours.</p>
  </div>

  <div class="themes card" role="radiogroup" aria-label="Theme">
    <div class="head"><b>Theme</b><span>Dark, light, or following your system.</span></div>
    <div v-for="t in themes" :key="t.id" class="theme" :class="{ on: jockey.themeName === t.id }">
      <span class="shot">
        <span v-for="th in [t.dark, t.light]" :key="th" class="pane" :data-theme="th" :title="th === t.dark ? t.darkName : t.lightName">
          <span class="pchrome"></span>
          <span class="pbody">
            <span class="pside">
              <span class="bar" style="width: 80%; background: var(--muted)"></span>
              <span class="bar" style="width: 55%; background: var(--running-dot)"></span>
              <span class="bar" style="width: 70%; background: var(--muted)"></span>
              <span class="bar" style="width: 50%; background: var(--waiting-dot)"></span>
            </span>
            <span class="pmain">
              <span class="bar" style="width: 60%; background: var(--faint)"></span>
              <span class="blk" style="width: 85%; background: var(--add-bg)"></span>
              <span class="blk" style="width: 70%; background: var(--del-bg)"></span>
              <span class="bar" style="width: 40%; background: var(--accent)"></span>
            </span>
          </span>
        </span>
      </span>
      <span class="label">
        <span class="name">{{ t.name }}</span>
        <span class="muted small">{{ note(t) }}</span>
      </span>
      <span class="pill modes">
        <button v-for="m in modes" :key="m.id" role="radio" :aria-checked="chosen(t, m.id)" :aria-label="`${t.name} ${m.name}`" :class="{ on: chosen(t, m.id) }" @click="pick(t.id, m.id)"><Icon :name="m.id" :size="13" />{{ m.name }}</button>
      </span>
    </div>
  </div>

  <div v-if="ap" class="rows card">
    <div class="head"><b>Interface</b><span>Fonts and the session view.</span></div>
    <label class="r">
      <span class="grow">UI font</span>
      <input class="val" :value="`${ap.uiFont} ${ap.uiFontSize}`" @change="setFont('ui', $event)" />
    </label>
    <label class="r">
      <span class="grow">Terminal font</span>
      <input class="val" :value="`${ap.termFont} ${ap.termFontSize}`" @change="setFont('term', $event)" />
    </label>
    <div class="r">
      <span class="grow">Session view <span class="muted small">how the center shows a step's Claude Code session, and the toolbar switches it too</span></span>
      <span class="pill views" role="radiogroup" aria-label="Session view">
        <button v-for="v in views" :key="v.id" role="radio" :aria-checked="jockey.sessionView === v.id" :class="{ on: jockey.sessionView === v.id }" @click="jockey.setSessionView(v.id)"><Icon :name="v.id === 'chat' ? 'chat' : 'terminal'" :size="13" />{{ v.name }}</button>
      </span>
    </div>
  </div>
</template>

<style scoped>
  .themes {
    display: flex;
    flex-direction: column;
    max-width: 720px;
    overflow: hidden;
  }
  .theme {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 10px 14px;
    font-size: var(--fs-13);
  }
  .theme + .theme {
    border-top: 1px solid var(--border);
  }
  .theme.on {
    background: var(--sel);
  }
  .shot {
    flex: none;
    display: flex;
    width: 168px;
    height: 64px;
    border-radius: 6px;
    overflow: hidden;
    border: 1px solid var(--border);
  }
  .pane {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    background: var(--bg);
  }
  .pchrome {
    height: 9px;
    background: var(--chrome);
    border-bottom: 1px solid var(--border);
  }
  .pbody {
    flex: 1;
    display: flex;
  }
  .pside {
    width: 34%;
    border-right: 1px solid var(--border);
    background: var(--panel);
    padding: 5px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .pmain {
    flex: 1;
    padding: 5px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .bar {
    height: 4px;
    border-radius: 2px;
  }
  .blk {
    height: 6px;
    border-radius: 2px;
  }
  .label {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .name {
    font-weight: 600;
  }
  .modes {
    flex: none;
    width: 246px;
  }
  .small {
    font-size: var(--fs-12);
  }
  .rows {
    display: flex;
    flex-direction: column;
    max-width: 720px;
  }
  .r {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 14px;
  }
  .r + .r {
    border-top: 1px solid var(--border);
  }
  .views > button {
    flex: none; /* each as wide as its label, so the icons keep their size */
  }
  .grow {
    flex: 1;
  }
  .val {
    font-family: var(--mono);
    font-size: var(--fs-12-5);
    padding: 5px 10px;
    border-radius: 8px;
    border: 0;
    background: var(--surface);
    color: var(--text);
    text-align: right;
    width: 220px;
  }
  .val.wide {
    width: 260px;
    text-align: left;
  }
  .val.num {
    width: 70px;
  }
  .val:focus {
    outline: none;
    box-shadow: inset 0 0 0 1px var(--accent);
  }
  /* the dark / light / system and session view choices: round chips */
  .modes,
  .views {
    height: auto;
    gap: 4px;
    border: 0;
    border-radius: 0;
    overflow: visible;
  }
  .modes > button,
  .views > button {
    flex: none;
    height: 24px;
    padding: 0 12px;
    border: 0;
    border-radius: 12px;
    background: var(--surface);
    color: var(--muted);
  }
  .modes > button + button,
  .views > button + button {
    border-left: 0;
  }
  .modes > button.on,
  .views > button.on {
    background: var(--sel);
    color: var(--accent);
  }
</style>
