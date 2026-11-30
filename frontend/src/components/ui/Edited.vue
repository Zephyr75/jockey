<script setup lang="ts">
// Shown only when a setting differs from Jockey's default: a button that puts
// the default back.
import Icon from './Icon.vue'

defineProps<{ on: boolean }>()
defineEmits<{ reset: [] }>()
</script>

<template>
  <button v-if="on" type="button" class="reset" title="Reset to default" aria-label="Reset to default" @click.prevent="$emit('reset')"><Icon name="revert" :size="13" /></button>
</template>

<style scoped>
  .reset {
    display: inline-flex;
    vertical-align: -2px;
    margin-left: 6px;
    padding: 2px;
    border: 0;
    border-radius: 4px;
    background: none;
    color: var(--waiting);
  }
  .reset:hover {
    background: var(--hover);
  }
</style>
