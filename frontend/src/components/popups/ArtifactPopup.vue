<script setup lang="ts">
// The task's artifacts, large: every step's markdown listed on the left, the
// selected one rendered on the right for easier reading.
import { computed, onMounted, ref, watch } from 'vue'
import { api } from '../../lib/api'
import { jockey } from '../../lib/state'
import type { Artifact } from '../../lib/types'
import Dropdown from '../ui/Dropdown.vue'
import Icon from '../ui/Icon.vue'
import ArtifactView from '../ArtifactView.vue'
import ReportThreads from '../review/ReportThreads.vue'
import Splitter from '../ui/Splitter.vue'
import { SIDEBAR, useSidebar } from '../../lib/sidebar'

const task = computed(() => jockey.tasks.find((t) => t.steps.some((s) => s.id === jockey.artifactOf)))
const steps = computed(() => task.value?.steps ?? [])
const step = computed(() => steps.value.find((s) => s.id === jockey.artifactOf))
const art = ref<Artifact | null>(null)

// Reload as Claude rewrites it.
let seq = 0
watch(
  () => [jockey.artifactOf, step.value?.state, jockey.artifactRev] as const,
  async ([id]) => {
    const mine = ++seq
    art.value = null
    const a = await api.ReadArtifact(id).catch(() => null)
    if (mine === seq) art.value = a
  },
  { immediate: true },
)
watch(
  () => jockey.artifactOf,
  () => scroll.value?.scrollTo({ top: 0 }),
)

const pick = (id: string) => (jockey.artifactOf = id)
const reportItems = computed(() => steps.value.map((s) => ({ value: s.id, label: s.name, title: s.artifact })))
const sb = useSidebar('artifact', 220)
const close = () => jockey.closeArtifactPopup()
const box = ref<HTMLDivElement>()
const scroll = ref<HTMLDivElement>()
const view = ref<InstanceType<typeof ArtifactView>>()
onMounted(() => box.value?.focus())

// Up and down move through the steps.
function key(e: KeyboardEvent) {
  const i = steps.value.findIndex((s) => s.id === jockey.artifactOf)
  if (e.key === 'ArrowDown' && i < steps.value.length - 1) pick(steps.value[i + 1].id)
  else if (e.key === 'ArrowUp' && i > 0) pick(steps.value[i - 1].id)
  else return
  e.preventDefault()
}
</script>

<template>
  <div ref="box" class="box popup" role="dialog" aria-label="Artifacts" tabindex="-1" @keydown="key">
    <div class="head pop-head">
      <button class="toggle" :aria-label="sb.hidden.value ? 'Show the side bar' : 'Hide the side bar'" :title="sb.hidden.value ? 'Show sidebar' : 'Hide sidebar'" @click="sb.hidden.value = !sb.hidden.value"><Icon :name="sb.hidden.value ? 'panel-left-off' : 'panel-left'" :size="16" /></button>
      <span class="ptitle"><Icon name="file" :size="16" />Report</span>
      <Dropdown class="picker" :items="reportItems" :value="jockey.artifactOf" :placeholder="step?.name ?? 'Report'" strong title="Other reports" @pick="pick" />
      <span v-if="art?.file" class="fname mono">{{ art.file }}</span>
      <span class="grow"></span>
      <button v-if="!jockey.diffOf" class="other" title="Show changes" @click="jockey.showDiffToo(jockey.artifactOf)"><Icon name="diff" :size="13" />Changes</button>
      <button class="pop-x" aria-label="Close" title="Close (Esc)" @click="close"><Icon name="close" :size="14" /></button>
    </div>
    <div class="body">
      <div v-if="!sb.hidden.value" class="side-wrap" :style="{ width: sb.width.value + 'px' }">
        <div class="side">
          <button v-for="s in steps" :key="s.id" class="item" :class="{ on: s.id === jockey.artifactOf }" @click="pick(s.id)">
            <span class="name">{{ s.name }}</span>
            <span class="file mono">{{ s.artifact }}</span>
          </button>
        </div>
        <Splitter side="left" rule :width="sb.width.value" :min="SIDEBAR.min" :max="SIDEBAR.max" :def="sb.def" label="Resize the side bar" @resize="(w) => (sb.width.value = w)" />
      </div>
      <div ref="scroll" class="scroll" :class="{ alone: sb.hidden.value }">
        <div class="page">
          <p v-if="!art" class="empty">Loading…</p>
          <p v-else-if="!art.exists" class="empty">{{ art.file || 'The artifact' }} has not been written yet.</p>
          <template v-else>
            <ArtifactView ref="view" :art="art" :task="task?.id ?? ''" :zoom="1.6" />
            <ReportThreads :root="view?.body" :path="art.file" />
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
  .box {
    flex: none;
    min-width: 0;
    display: flex;
    flex-direction: column;
    outline: none;
    border-radius: 16px;
  }
  /* The floating sheet's header: a toggle, the title, the report. */
  .head.pop-head {
    height: 52px;
    padding: 0 10px 0 12px;
    border-radius: 16px 16px 0 0;
  }
  .ptitle {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 0 6px 0 2px;
    font-size: var(--fs-16);
    font-weight: 600;
    white-space: nowrap;
  }
  .ptitle svg {
    color: var(--muted);
  }
  /* The report is a filled chip, as the other pop-ups' dropdowns. */
  .picker :deep(.chip) {
    height: 28px;
    border-color: transparent;
    background: var(--chip);
  }
  .picker :deep(.chip:hover:not(:disabled)),
  .picker :deep(.chip.on) {
    background: var(--chip-hover);
  }
  .fname {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    margin-left: 2px;
    color: var(--muted);
    font-size: var(--fs-12);
  }
  .other {
    flex: none;
    display: flex;
    align-items: center;
    gap: 5px;
    height: 28px;
    margin-right: 4px;
    padding: 0 10px;
    border: 1px solid transparent;
    border-radius: 6px;
    background: var(--chip);
    color: var(--text);
    font-size: var(--fs-12);
  }
  .other:hover {
    background: var(--chip-hover);
  }
  .picker {
    margin-right: 6px;
  }
  .grow {
    flex: 1;
  }
  .body {
    flex: 1;
    min-height: 0;
    display: flex;
  }
  .side-wrap {
    position: relative;
    flex: none;
    max-width: 50%;
    border-radius: 0 0 0 16px;
  }
  .toggle {
    width: 28px;
    height: 28px;
    display: flex;
    align-items: center;
    justify-content: center;
    margin-right: 4px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--muted);
  }
  .toggle:hover {
    background: var(--hover);
    color: var(--text);
  }
  .side {
    height: 100%;
    padding: 10px 8px;
    border-radius: 0 0 0 16px;
    background: color-mix(in srgb, var(--surface) 26%, var(--elev));
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .item {
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: 6px 8px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text);
    text-align: left;
  }
  .item:hover {
    background: var(--hover);
  }
  .item.on {
    background: var(--sel);
  }
  .name {
    font-size: var(--fs-13);
    font-weight: 500;
  }
  .file {
    font-size: var(--fs-11);
    color: var(--muted);
  }
  .scroll {
    flex: 1;
    min-width: 0;
    overflow: auto;
    border-radius: 0 0 16px 0;
  }
  .scroll.alone {
    border-radius: 0 0 16px 16px;
  }
  .page {
    padding: 22px 32px 48px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  /* Bigger type than the Report tab. */
  .page :deep(.md) {
    font-size: var(--fs-15-5);
    line-height: 1.65;
  }
  .page :deep(.md h1) {
    font-size: var(--fs-21);
  }
  .page :deep(.md h2) {
    font-size: var(--fs-18);
  }
  .page :deep(.md h3),
  .page :deep(.md h4) {
    font-size: var(--fs-16);
  }
  .page :deep(.md code),
  .page :deep(.md pre:not(.mermaid)) {
    font-size: var(--fs-13-5);
  }
  .page :deep(.md table) {
    font-size: var(--fs-14-5);
  }
  .page :deep(.fm) {
    font-size: var(--fs-12-5);
  }
  .empty {
    margin: 0;
    color: var(--muted);
    font-size: var(--fs-13);
  }
</style>
