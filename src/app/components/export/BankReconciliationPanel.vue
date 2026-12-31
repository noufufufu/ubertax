<script setup lang="ts">
import { computed, ref } from 'vue'
import { formatMoney } from '../../../util/formatters.ts'
import { useYearContext } from '../../composables/useYearContext.ts'
import type { ServiceId } from '../../services.ts'
import { getBankReconciliationFreshness } from '../../storage/workflowStorage.ts'
import {
  buildBankEventSnapshot,
  formatShortDate,
  summarizeBankReconciliationHistory,
} from '../../workflow/summary.ts'
import HistorySummaryBar, { type HistoryChipItem } from '../HistorySummaryBar.vue'
import SegmentedTabs, { type SegmentedTabOption } from '../SegmentedTabs.vue'

const props = defineProps<{
  year: number
}>()

const {
  store,
  loading,
  loadFailed,
  bankEvents,
  visibleServices,
  workflow,
} = useYearContext(() => props.year)

const onlyIncomplete = ref(false)
const bankServiceFilter = ref<ServiceId | 'all'>('all')
const bankFilterOptions = computed<SegmentedTabOption<ServiceId | 'all'>[]>(() => [
  { value: 'all', label: 'すべて' },
  ...visibleServices.value.map(svc => ({ value: svc.id, label: svc.label })),
])

const bankRows = computed(() =>
  bankEvents.value
    .filter(e => bankServiceFilter.value === 'all' || e.serviceId === bankServiceFilter.value)
    .map((event) => {
      const snapshot = buildBankEventSnapshot(event)
      const freshness = getBankReconciliationFreshness(workflow.value, event.key, snapshot)
      return {
        ...event,
        snapshot,
        reconciled: freshness.status !== 'none',
        freshnessStatus: freshness.status,
        reconciledDateLabel: freshness.reconciledAt !== null ? formatShortDate(freshness.reconciledAt) : null,
      }
    }),
)

const visibleBankRows = computed(() =>
  onlyIncomplete.value ? bankRows.value.filter(r => r.freshnessStatus !== 'valid') : bankRows.value,
)
const completedCount = computed(() => bankRows.value.filter(r => r.reconciled).length)
const changedCount = computed(() => bankRows.value.filter(r => r.freshnessStatus === 'changed').length)
const historyItems = computed<HistoryChipItem[]>(() =>
  summarizeBankReconciliationHistory(workflow.value, bankRows.value).map(item => ({
    key: item.dateKey || 'legacy',
    dateLabel: item.dateLabel,
    text: `${item.count}件を突合`,
    warnText: item.changedCount > 0 ? `（${item.changedCount}件変更あり）` : undefined,
    isStale: item.changedCount > 0,
  })),
)

function toggleReconcile(key: string, snapshot: string, event: Event): void {
  const checked = (event.target as HTMLInputElement).checked
  store.setBankReconciliation(props.year, key, checked, snapshot)
}

function updateSnapshot(key: string, snapshot: string): void {
  store.setBankReconciliation(props.year, key, true, snapshot)
}
</script>

<template>
  <div class="bank-inline-panel">
    <p v-if="loading" class="empty-note" role="status">取引データを読み込み中…</p>
    <p v-else-if="loadFailed" class="empty-note" role="alert">取引データを読み込めませんでした。</p>
    <template v-else>
      <div class="bank-controls">
        <SegmentedTabs
          v-if="visibleServices.length > 1"
          v-model="bankServiceFilter"
          :options="bankFilterOptions"
          label="サービスで絞り込み"
        />
        <span class="status-pill muted">突合済み {{ completedCount }} / {{ bankRows.length }} 件</span>
        <span v-if="changedCount > 0" class="status-pill pending">内容変更あり {{ changedCount }} 件</span>
        <label class="toggle-label">
          <input v-model="onlyIncomplete" type="checkbox">
          <span>未突合・変更ありのみ表示</span>
        </label>
      </div>

      <HistorySummaryBar label="履歴の要約" :items="historyItems" />

      <p v-if="!bankRows.length" class="empty-note">銀行入金・返還送金の取引はまだありません。</p>
      <p v-else-if="!visibleBankRows.length" class="empty-note">未確認の項目はありません。</p>

      <div v-else class="table-scroll" tabindex="0">
        <table class="sheet-table bank-table">
          <thead>
            <tr>
              <th scope="col" class="check-col"><span class="sr-only">突合確認</span></th>
              <th scope="col">状態</th>
              <th scope="col">サービス</th>
              <th scope="col">決済日</th>
              <th scope="col">種別</th>
              <th scope="col" class="amount">金額</th>
              <th scope="col" title="相手科目内訳（会計ソフト側の消込対象）">会計ソフト側</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in visibleBankRows" :key="row.key" :class="{ done: row.reconciled }">
              <td class="check-col">
                <input
                  type="checkbox"
                  :checked="row.reconciled"
                  :aria-label="`${row.serviceLabel} ${row.settlementDate} ${row.kind} ${formatMoney(row.amount)}円の突合確認`"
                  @change="toggleReconcile(row.key, row.snapshot, $event)"
                >
              </td>
              <td>
                <div class="status-cell">
                  <span
                    v-if="row.freshnessStatus === 'valid'"
                    class="status-pill ok"
                    :title="row.reconciledDateLabel ? `${row.reconciledDateLabel} に突合済み` : '突合済み'"
                  >
                    済
                  </span>
                  <span
                    v-else-if="row.freshnessStatus === 'changed'"
                    class="status-pill pending"
                    :title="row.reconciledDateLabel ? `${row.reconciledDateLabel} に突合済み（その後、金額または相手科目内訳が変更されました）` : '突合後に金額または相手科目内訳が変更されました'"
                  >
                    変更あり
                  </span>
                  <span v-else class="status-pill muted" title="未突合">未</span>
                  <button
                    v-if="row.freshnessStatus === 'changed'"
                    type="button"
                    class="mini-button"
                    @click="updateSnapshot(row.key, row.snapshot)"
                  >
                    再確認済みにする
                  </button>
                </div>
              </td>
              <td>{{ row.serviceLabel }}</td>
              <td class="mono">{{ row.settlementDate }}</td>
              <td>{{ row.kind }}</td>
              <td class="amount mono">{{ formatMoney(row.amount) }}円</td>
              <td>
                <div v-if="row.breakdown.length" class="breakdown-cell">
                  <span v-if="row.breakdown.length > 1" class="status-pill pending compound-badge">複合</span>
                  <ul class="breakdown-list">
                    <li v-for="(item, i) in row.breakdown" :key="i">
                      {{ item.accountName }}: {{ formatMoney(item.amount) }}円
                    </li>
                  </ul>
                </div>
                <span v-else class="muted-text">-</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </div>
</template>

<style scoped>
.bank-inline-panel {
  display: grid;
  gap: .8rem;
  min-width: 0;
}
.bank-controls { display: flex; align-items: center; gap: .75rem; flex-wrap: wrap; }
.toggle-label { display: flex; align-items: center; gap: .4rem; cursor: pointer; }
.bank-inline-panel .table-scroll {
  overflow-x: auto;
  max-width: 100%;
}
.bank-table th, .bank-table td { white-space: nowrap; }
.bank-table th.amount, .bank-table td.amount { text-align: end; }
.mono { font-variant-numeric: tabular-nums; white-space: nowrap; }
.breakdown-cell {
  display: flex;
  align-items: flex-start;
  gap: .45rem;
}
.compound-badge {
  flex: none;
  margin-top: .08rem;
}
.breakdown-list { list-style: none; margin: 0; padding: 0; }
.breakdown-list li { white-space: nowrap; }
.bank-table th.check-col,
.bank-table td.check-col {
  width: 2.25rem;
  text-align: center;
  padding-inline: .45rem;
}
.bank-table td.check-col input[type="checkbox"] {
  margin: 0;
  vertical-align: middle;
  cursor: pointer;
}
.status-cell {
  display: inline-flex;
  align-items: center;
  gap: .4rem;
}
.empty-note, .muted-text { color: var(--muted); margin: 0; }
</style>
