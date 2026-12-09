<script setup lang="ts">
// The artifact and changes pop-ups: one alone is big, both open side by
// side at half size. A click around them closes both.
import { computed } from 'vue'
import { jockey } from '../../lib/state'
import ArtifactPopup from './ArtifactPopup.vue'
import DiffPopup from './DiffPopup.vue'
import ReviewTray from '../review/ReviewTray.vue'
import SelectionBar from '../review/SelectionBar.vue'
const size = computed(() => (jockey.artifactOf && jockey.diffOf ? 'pop-half' : 'pop-big'))
</script>

<template>
  <button class="scrim dim" aria-label="Close" @click="jockey.closeViews()"></button>
  <div class="pair">
    <ArtifactPopup v-if="jockey.artifactOf" :class="size" />
    <DiffPopup v-if="jockey.diffOf" :class="size" />
  </div>
  <SelectionBar />
  <ReviewTray />
</template>

<style scoped>
  .pair {
    position: absolute;
    z-index: 21;
    top: 48px;
    bottom: 40px;
    left: 12px;
    right: 12px;
    display: flex;
    justify-content: center;
    gap: 12px;
    pointer-events: none; /* the gaps let clicks reach the scrim */
  }
  .pair > * {
    pointer-events: auto;
  }
</style>
