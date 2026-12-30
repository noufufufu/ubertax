<script setup lang="ts">
export interface HistoryChipItem {
  key: string
  dateLabel: string
  text: string
  warnText?: string
  isStale?: boolean
}

defineProps<{
  label: string
  items: readonly HistoryChipItem[]
}>()
</script>

<template>
  <div v-if="items.length" class="history-bar">
    <span class="history-label">{{ label }}</span>
    <div class="history-chips">
      <span
        v-for="item in items"
        :key="item.key"
        class="history-chip"
        :class="{ stale: item.isStale }"
      >
        <strong>{{ item.dateLabel }}</strong>
        <span>{{ item.text }}</span>
        <span v-if="item.warnText" class="history-stale-note">
          {{ item.warnText }}
        </span>
      </span>
    </div>
  </div>
</template>

<style scoped>
.history-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .4rem .65rem;
  padding: .45rem .7rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--surface-subtle);
  font-size: var(--text-xs);
}
.history-label {
  font-weight: 700;
  color: var(--muted);
}
.history-chips {
  display: flex;
  flex-wrap: wrap;
  gap: .35rem;
}
.history-chip {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .3rem;
  padding: .15rem .55rem;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--paper);
}
.history-chip.stale {
  border-color: var(--danger-border);
  background: var(--danger-bg);
}
.history-stale-note {
  color: var(--danger-dark);
  font-weight: 600;
}
</style>
