<script setup lang="ts">
import { ref } from 'vue'

const props = withDefaults(defineProps<{
  accept: string
  dropLabel: string
  title: string
  note?: string
  disabled?: boolean
}>(), {
  note: '',
  disabled: false,
})

const emit = defineEmits<{
  files: [files: FileList]
}>()

const dragging = ref(false)

function onDrop(event: DragEvent): void {
  dragging.value = false
  if (props.disabled) return
  if (event.dataTransfer?.files?.length) {
    emit('files', event.dataTransfer.files)
  }
}

function onFileChange(event: Event): void {
  const input = event.target as HTMLInputElement
  if (input.files?.length) {
    emit('files', input.files)
  }
  input.value = ''
}
</script>

<template>
  <label
    class="drop-zone"
    :class="{ dragging, disabled }"
    :aria-label="dropLabel"
    @dragover.prevent="dragging = !disabled"
    @dragleave="dragging = false"
    @drop.prevent="onDrop"
  >
    <input
      class="sr-only"
      type="file"
      :accept="accept"
      multiple
      :disabled="disabled"
      @change="onFileChange"
    >
    <span class="drop-title">{{ title }}</span>
    <span v-if="note" class="drop-note">{{ note }}</span>
    <slot />
  </label>
</template>

<style scoped>
.drop-zone {
  display: grid;
  gap: .15rem;
  place-items: center;
  padding: .85rem 1rem;
  border: 1.5px dashed var(--control-border);
  border-radius: var(--radius-control);
  background: var(--surface-tint);
  text-align: center;
  cursor: pointer;
  transition: border-color .15s, background-color .15s;
}
.drop-zone:hover,
.drop-zone.dragging {
  border-color: var(--accent);
  background: var(--accent-soft);
}
.drop-zone.disabled {
  opacity: .6;
  cursor: progress;
}
.drop-title { font-weight: 700; font-size: var(--text-md); }
.drop-note { color: var(--muted); font-size: var(--text-xs); }
</style>
