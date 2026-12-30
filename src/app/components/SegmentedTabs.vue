<script setup lang="ts" generic="T extends string">
export interface SegmentedTabOption<V extends string = string> {
  value: V
  label: string
  badge?: string | number
  dotClass?: string
}

defineProps<{
  options: readonly SegmentedTabOption<T>[]
  modelValue: T
  label: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: T]
}>()
</script>

<template>
  <div class="segmented-tabs" role="tablist" :aria-label="label">
    <button
      v-for="opt in options"
      :key="opt.value"
      type="button"
      role="tab"
      class="segmented-tab"
      :class="{ active: modelValue === opt.value }"
      :aria-selected="modelValue === opt.value"
      @click="emit('update:modelValue', opt.value)"
    >
      <span v-if="opt.dotClass" class="svc-dot" :class="opt.dotClass" aria-hidden="true" />
      <span>{{ opt.label }}</span>
      <span v-if="opt.badge !== undefined" class="segmented-badge">{{ opt.badge }}</span>
    </button>
  </div>
</template>

<style scoped>
.segmented-tabs {
  display: inline-flex;
  flex-wrap: wrap;
  gap: .22rem;
  padding: .22rem;
  border: 0;
  border-radius: var(--radius-pill);
  background: var(--surface-subtle);
}

.segmented-tab {
  display: inline-flex;
  align-items: center;
  gap: .38rem;
  min-height: 1.95rem;
  padding: .26rem .85rem;
  border: 0;
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--muted);
  font-size: var(--text-xs);
  font-weight: 700;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
}
.segmented-tab:hover:not(.active) {
  color: var(--ink);
}
.segmented-tab.active {
  background: var(--paper);
  color: var(--ink);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12);
}

.segmented-badge {
  display: inline-grid;
  place-items: center;
  min-width: 1.15rem;
  height: 1.15rem;
  padding: 0 .3rem;
  border-radius: var(--radius-pill);
  background: rgba(0, 0, 0, .07);
  font-size: var(--text-2xs);
  font-variant-numeric: tabular-nums;
}
</style>
