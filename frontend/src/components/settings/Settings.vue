<script setup lang="ts">
import { computed } from 'vue'
import { jockey, type SettingsTab } from '../../lib/state'
import Toasts from '../Toasts.vue'
import Icon from '../ui/Icon.vue'
import General from './General.vue'
import Agents from './Agents.vue'
import ContextPane from './Context.vue'
import Projects from './Projects.vue'
import Appearance from './Appearance.vue'
import Shortcuts from './Shortcuts.vue'
import About from './About.vue'

const nav: [SettingsTab, string][] = [['general', 'General'], ['projects', 'Projects'], ['agents', 'Agents'], ['context', 'Context'], ['appearance', 'Appearance'], ['shortcuts', 'Shortcuts'], ['about', 'About']]
const file = computed(
  () => ({ general: 'config.toml', agents: 'agents.toml', context: 'context/ and prompts.toml', projects: 'config.toml', appearance: 'config.toml', shortcuts: 'config.toml', about: '' })[jockey.settingsTab],
)
const dir = computed(() => jockey.settings?.dir ?? '~/.jockey')
// The home folder as ~, so the path fits the panel.
const short = computed(() => dir.value.replace(/^\/(?:Users|home)\/[^/]+(?=\/)/, '~'))
</script>

<template>
  <aside>
    <span class="head">Settings</span>
    <button v-for="[id, label] in nav" :key="id" class="item" :class="{ on: jockey.settingsTab === id }" @click="jockey.settingsTab = id">{{ label }}</button>
    <span class="grow"></span>
    <span v-if="file" class="path" :title="`${dir}/${file}`">{{ short }}/{{ file }}</span>
    <button class="back" @click="jockey.view = 'board'"><Icon name="arrow-left" :size="14" />Back to board</button>
  </aside>

  <section>
    <div class="col">
      <General v-if="jockey.settingsTab === 'general'" />
      <Agents v-else-if="jockey.settingsTab === 'agents'" />
      <ContextPane v-else-if="jockey.settingsTab === 'context'" />
      <Projects v-else-if="jockey.settingsTab === 'projects'" />
      <Appearance v-else-if="jockey.settingsTab === 'appearance'" />
      <Shortcuts v-else-if="jockey.settingsTab === 'shortcuts'" />
      <About v-else />
    </div>
    <Toasts />
  </section>
</template>

<style scoped>
  aside {
    flex: 1 1 220px;
    max-width: 240px;
    min-width: 200px;
    background: var(--bg);
    border-right: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    padding: 14px 8px;
    gap: 2px;
  }
  .head {
    padding: 4px 12px 12px;
    font-size: var(--fs-12);
    color: var(--muted);
  }
  .item {
    height: 32px;
    padding: 0 12px;
    border-radius: 6px;
    text-align: left;
    font-size: var(--fs-13);
    color: var(--text);
    border: 1px solid transparent;
    background: transparent;
  }
  .item:hover {
    background: var(--hover);
  }
  .item.on {
    background: var(--sel);
  }
  .grow {
    flex: 1;
  }
  .path {
    padding: 10px;
    font-family: var(--mono);
    font-size: var(--fs-11);
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .back {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    margin: 0 4px 4px;
    height: 34px;
    border-radius: 8px;
    border: 0;
    /* the way out of Settings: white on the button blue, so it is easy to find */
    background: var(--button);
    color: var(--button-text);
    font-size: var(--fs-13);
    font-weight: 500;
  }
  .back:hover {
    filter: brightness(1.12);
  }
  section {
    position: relative;
    flex: 999 1 640px;
    min-width: 0;
    padding: 36px 48px 56px;
    overflow: auto;
  }
  .col {
    max-width: 980px;
    margin: 0 auto; /* centered in the space beside the navigation, which stays at the left edge */
    display: flex;
    flex-direction: column;
    gap: 24px;
  }
  .col :deep(h1) {
    margin: 0;
    font-size: var(--fs-20);
    font-weight: 600;
  }
  .col :deep(.intro) {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .col :deep(.intro p) {
    margin: 0;
    color: var(--muted);
    line-height: 1.5;
  }
  .col :deep(.list-btn) {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    width: 100%;
    padding: 7px 10px;
    border-radius: 6px;
    text-align: left;
    font-size: var(--fs-13);
    color: var(--text);
    border: 1px solid transparent;
    background: transparent;
  }
  .col :deep(.list-btn:hover) {
    background: var(--hover);
  }
  .col :deep(.list-btn.on) {
    background: var(--sel);
  }
  .col :deep(.list-btn .sub) {
    font-size: var(--fs-12);
    color: var(--muted);
  }
  /* a section: a grey title bar and a lighter zone joined under it */
  .col :deep(.card) {
    border-radius: 10px;
    background: color-mix(in srgb, var(--surface) 45%, transparent);
    /* no overflow clipping: a dropdown inside a card must be free to leave it, so the grey header rounds its own corners */
  }
  .col :deep(.card > .head) {
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: 8px 14px;
    border-radius: 10px 10px 0 0;
    background: var(--surface);
  }
  .col :deep(.card > .head b) {
    font-size: var(--fs-13);
    font-weight: 600;
  }
  .col :deep(.card > .head span) {
    font-size: var(--fs-12);
    color: var(--muted);
  }
  .col :deep(.card > .body) {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 14px;
  }
</style>
