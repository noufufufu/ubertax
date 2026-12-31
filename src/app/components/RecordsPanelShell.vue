<script setup lang="ts">
import { ref } from 'vue'
import type { CalendarMonth } from '../../util/periods.ts'
import PeriodTabs, { type PeriodTabCounts } from './PeriodTabs.vue'

withDefaults(defineProps<{
  statusDrawerId: string
  statusToggleLabel?: string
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
  statusToggleLabel: '取込状況・稼働なし設定',
  tabCounts: undefined,
  loadingText: '明細を読み込み中…',
  loadFailedText: '明細を読み込めませんでした。',
})

const emit = defineEmits<{
  selectMonth: [month: CalendarMonth | null]
}>()

const statusOpen = ref(false)
</script>

<template>
  <section class="table-view records-shell" aria-labelledby="section-heading">
    <!-- 1. 取り込み・入力エリア（常時表示） -->
    <div class="records-import-section">
      <slot name="import" />
    </div>

    <!-- 2. 取込状況・稼働なし設定（デフォルト折りたたみ） -->
    <div class="status-toolbar">
      <div class="status-toolbar-bar">
        <button
          type="button"
          class="status-toggle"
          :aria-expanded="statusOpen"
          :aria-controls="statusDrawerId"
          @click="statusOpen = !statusOpen"
        >
          <span aria-hidden="true">{{ statusOpen ? '▾' : '▸' }}</span>
          <span>{{ statusToggleLabel }}</span>
        </button>
        <div class="status-toolbar-badges">
          <span v-if="missingMonthsCount === 0" class="status-pill ok">12/12 確認済</span>
          <template v-else>
            <span class="status-pill muted">取込済 {{ importedMonthsCount }}ヶ月</span>
            <span v-if="inactiveMonthsCount > 0" class="status-pill muted">稼働なし {{ inactiveMonthsCount }}ヶ月</span>
            <span class="status-pill pending">未取込 {{ missingMonthsCount }}ヶ月</span>
          </template>
          <slot name="extra-badges" />
        </div>
      </div>
      <div v-if="statusOpen" :id="statusDrawerId" class="status-drawer-body">
        <slot name="status" />
      </div>
    </div>

    <!-- 3. 期間タブ＋明細テーブル -->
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
.records-shell {
  grid-template-rows: auto auto minmax(0, 1fr);
}

.records-import-section {
  background: var(--paper);
  border-bottom: 1px solid var(--line);
}

.status-toolbar {
  background: var(--surface-subtle);
  border-bottom: 1px solid var(--line);
}

.status-toolbar-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .5rem 1rem;
  padding: .45rem .85rem;
}

.status-toggle {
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
.status-toggle:hover { background: var(--surface-tint); }

.status-toolbar-badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .35rem;
}

.status-drawer-body {
  border-top: 1px solid var(--line);
  background: var(--paper);
  padding: .75rem 1rem .9rem;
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
