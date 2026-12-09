<script setup lang="ts">
// An artifact rendered: its markdown with mermaid diagrams and embedded
// diagram pages (the front matter is left out: the step list already shows
// it). Used by the Report tab and the artifact pop-up. An Explain report's
// file entries are folded to their first lines (see fold.ts).
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { jockey } from '../lib/state'
import { render, renderMermaid } from '../lib/markdown'
import { foldFiles, onFoldClick } from '../lib/fold'
import type { Artifact } from '../lib/types'

// zoom enlarges mermaid diagrams up to that many times their natural size,
// as far as the width allows (they render small by default).
const props = withDefaults(defineProps<{ art: Artifact; task: string; zoom?: number }>(), { zoom: 1.3 })
const body = ref<HTMLDivElement>()

const html = computed(() => render(props.art.body, { task: props.task, dark: jockey.dark, rev: jockey.diagramRev }))
// An embedded diagram page reports its size (see embedFit in diagrams.go):
// its iframe takes the diagram's shape, with no empty band under it.
function fit(e: MessageEvent) {
  const d = (e.data as { jockeyDiagram?: { ratio?: number; height?: number } })?.jockeyDiagram
  const frame = d && [...(body.value?.querySelectorAll('iframe') ?? [])].find((f) => f.contentWindow === e.source)
  if (!frame) return
  if (d.ratio && d.ratio > 0) frame.style.aspectRatio = String(d.ratio)
  else if (d.height && d.height > 0) frame.style.height = Math.min(d.height, 4000) + 'px'
}
window.addEventListener('message', fit)
onBeforeUnmount(() => window.removeEventListener('message', fit))

watch(
  () => [html.value, jockey.theme, body.value] as const,
  async () => {
    await nextTick()
    if (!body.value) return
    // v-html leaves rendered diagrams in place; reset them so a theme change redraws.
    body.value.innerHTML = html.value
    const el = body.value
    await renderMermaid(el, jockey.dark)
    el.querySelectorAll<SVGSVGElement>('pre.mermaid svg').forEach((svg) => {
      const w = svg.viewBox?.baseVal?.width
      if (!w) return
      svg.setAttribute('width', '100%')
      svg.removeAttribute('height')
      svg.style.maxWidth = `${Math.round(w * props.zoom)}px`
    })
    foldFiles(el)
  },
  { immediate: true },
)
defineExpose({ body })

function onKey(e: KeyboardEvent) {
  if ((e.key === 'Enter' || e.key === ' ') && (e.target as HTMLElement).classList.contains('foldable') && onFoldClick(e)) e.preventDefault()
}
</script>

<template>
  <div ref="body" class="md" @click="onFoldClick" @keydown="onKey"></div>
</template>

<style scoped>
  .md {
    font-size: var(--fs-13);
    line-height: 1.6;
  }
  /* images (a PR's diagrams, an issue's screenshots) fit the width */
  .md :deep(img) {
    display: block;
    max-width: 100%;
    height: auto;
    border-radius: 6px;
  }
  .md :deep(h1),
  .md :deep(h2),
  .md :deep(h3),
  .md :deep(h4) {
    margin: 14px 0 8px;
    font-size: var(--fs-15);
    font-weight: 600;
  }
  .md :deep(h1) {
    font-size: var(--fs-16);
  }
  /* a file's entry in an Explain report (### `path`, or #### in older ones): a band tinted with the accent, no outline, to see where one file ends and the next begins */
  .md :deep(h3:has(> code:first-child)),
  .md :deep(h4:has(> code:first-child)) {
    margin: 30px 0 10px;
    padding: 8px 14px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--accent) 14%, var(--bg));
    font-size: var(--fs-13);
  }
  .md :deep(h3:has(> code:first-child) code),
  .md :deep(h4:has(> code:first-child) code) {
    padding: 0;
    background: transparent;
    color: var(--accent);
    font-size: var(--fs-13);
    font-weight: 600;
  }
  /* a folded file entry: a chevron on its heading, the rest of the entry hidden until opened */
  .md :deep(.foldable[role]) {
    position: relative;
    padding-left: 30px; /* past the chevron: [role] wins over the file heading's own padding */
    cursor: pointer;
    user-select: none;
  }
  .md :deep(.foldable[role])::before {
    content: '';
    position: absolute;
    left: 13px;
    top: 50%;
    width: 6px;
    height: 6px;
    border: solid var(--muted);
    border-width: 0 1.5px 1.5px 0;
    transform: translateY(-65%) rotate(-45deg);
    transition: transform 0.12s;
  }
  .md :deep(.foldable[aria-expanded='true'])::before {
    transform: translateY(-75%) rotate(45deg);
  }
  .md :deep(.foldable:focus-visible) {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .md :deep(.fold:not(.open)) {
    display: none;
  }
  .md :deep(.fold-all) {
    display: block;
    margin: 18px 0 -16px auto;
    padding: 3px 10px;
    border: 0;
    border-radius: 6px;
    background: var(--chip);
    color: var(--muted);
    font: inherit;
    font-size: var(--fs-12);
  }
  .md :deep(.fold-all:hover) {
    background: var(--chip-hover);
    color: var(--text);
  }
  .md > :deep(:first-child) {
    margin-top: 0;
  }
  .md :deep(p) {
    margin: 0 0 10px;
  }
  .md :deep(ul),
  .md :deep(ol) {
    margin: 0 0 10px;
    padding-left: 18px;
  }
  .md :deep(li) {
    margin: 3px 0;
  }
  .md :deep(code) {
    font-family: var(--mono);
    font-size: var(--fs-12);
    padding: 1px 4px;
    border-radius: 4px;
    background: var(--surface);
  }
  .md :deep(pre:not(.mermaid)) {
    margin: 0 0 10px;
    padding: 10px 12px;
    border-radius: 6px;
    background: var(--surface);
    border: 1px solid var(--border);
    font-family: var(--mono);
    font-size: var(--fs-12);
    line-height: 1.55;
    white-space: pre-wrap;
  }
  .md :deep(pre code) {
    padding: 0;
    background: none;
  }
  .md :deep(a) {
    color: var(--accent);
  }
  .md :deep(blockquote) {
    margin: 0 0 10px;
    padding-left: 10px;
    border-left: 2px solid var(--border);
    color: var(--muted);
  }
  .md :deep(table) {
    border-collapse: collapse;
    margin-bottom: 10px;
    font-size: var(--fs-12-5);
  }
  .md :deep(th),
  .md :deep(td) {
    border: 1px solid var(--border);
    padding: 4px 8px;
  }
  .md :deep(.diagram-fig) {
    margin: 0 0 12px;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: var(--surface);
    overflow: hidden;
  }
  .md :deep(.diagram-fig iframe) {
    display: block;
    width: 100%;
    aspect-ratio: 16 / 10; /* until the page reports its own shape */
    border: 0;
    background: var(--bg);
  }
  .md :deep(.diagram-fig figcaption) {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0; /* not the mermaid caption's gap, which showed the figure's grey under the diagram */
    padding: 6px 8px 6px 12px;
    border-top: 1px solid var(--border);
    font-size: var(--fs-12);
    color: var(--muted);
  }
  .md :deep(.diagram-fig figcaption span) {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .md :deep(.mermaid-fig) {
    margin: 0 0 10px;
    padding: 16px;
    border-radius: 6px;
    background: var(--surface);
    border: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .md :deep(pre.mermaid) {
    margin: 0;
    background: none;
    border: 0;
    font-family: var(--mono);
    font-size: var(--fs-12);
    color: var(--muted);
    white-space: pre-wrap;
    align-self: stretch; /* full width, so the diagram can grow to its zoom */
  }
  .md :deep(pre.mermaid svg) {
    display: block;
    margin: 0 auto;
  }
  .md :deep(figcaption) {
    margin-top: 10px;
    font-family: var(--mono);
    font-size: var(--fs-11);
    color: var(--muted);
  }
</style>
