<script setup lang="ts">
import type { CalendarMonth } from '../../util/periods.ts'
import PeriodTabs, { type PeriodTabCounts } from './PeriodTabs.vue'

withDefaults(defineProps<{
  drawerId: string
  toggleLabel: string
  importOpen: boolean
  importedMonthsCount: number
  inactiveMonthsCount: number
  missingMonthsCount: number
  month: CalendarMonth | null
  tabCounts?: PeriodTabCounts
  loading: boolean
  loadFailed: boolean
  empty: boolean
  loadingText?: string
  loadFailedText?: string
}>(), {
  tabCounts: undefined,
  loadingText: '明細を読み込み中…',
  loadFailedText: '明細を読み込めませんでした。',
})

const emit = defineEmits<{
  toggleImport: []
  selectMonth: [month: CalendarMonth | null]
}>()
</script>

<template>
  <section class="table-view" aria-labelledby="section-heading">
    <div class="table-toolbar">
      <div class="import-toolbar-bar">
        <button
          type="button"
          class="import-toggle"
          :aria-expanded="importOpen"
          :aria-controls="drawerId"
          @click="emit('toggleImport')"
        >
          <span aria-hidden="true">{{ importOpen ? '▾' : '▸' }}</span>
          <span>{{ toggleLabel }}</span>
        </button>
        <div class="import-toolbar-badges">
          <span v-if="missingMonthsCount === 0" class="status-pill ok">12/12 確認済</span>
          <template v-else>
            <span class="status-pill muted">取込済 {{ importedMonthsCount }}ヶ月</span>
            <span v-if="inactiveMonthsCount > 0" class="status-pill muted">稼働なし {{ inactiveMonthsCount }}ヶ月</span>
          </template>
          <slot name="extra-badges" />
        </div>
      </div>
      <div v-if="importOpen" :id="drawerId">
        <slot name="drawer" />
      </div>
    </div>

    <PeriodTabs :month="month" :counts="tabCounts" @select="emit('selectMonth', $event)">
      <p v-if="loading" class="records-empty" role="status">{{ loadingText }}</p>
      <p v-else-if="loadFailed" class="records-empty" role="alert">{{ loadFailedText }}</p>
      <div v-else-if="empty" class="records-empty-box">
        <slot name="empty" />
      </div>
      <slot v-else />
    </PeriodTabs>
  </section>
</template>

<style scoped>
.import-toolbar-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .5rem 1rem;
  padding: .45rem .85rem;
}

.import-toggle {
  display: inline-flex;
  align-items: center;
  gap: .35rem;
  padding: .28rem .85rem;
  border: 1px solid var(--control-border);
  border-radius: var(--radius-pill);
  background: var(--paper);
  color: var(--ink);
  font-weight: 700;
  cursor: pointer;
}
.import-toggle:hover { background: var(--surface-subtle); }

.import-toolbar-badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .35rem;
}

.records-empty {
  padding: 1.5rem 1rem;
  margin: 0;
  color: var(--muted);
}

.records-empty-box {
  display: grid;
  gap: .75rem;
  justify-items: start;
  padding: 1.5rem 1rem;
}

.records-empty-box :deep(.records-empty-text) {
  margin: 0;
  color: var(--muted);
}

.records-empty-box :deep(.records-empty-actions) {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .6rem 1rem;
}

.records-empty-box :deep(.inactive-inline-check) {
  display: inline-flex;
  align-items: center;
  gap: .35rem;
  cursor: pointer;
}

.records-empty-box :deep(.inactive-inline-check input) {
  accent-color: var(--accent);
}
</style>
