<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import {
  applyManualUberWeeklyEdit,
  monthOfUberPdfStatement,
  resolveUberArrearsCollection,
  sliceUberStatementForYear,
  uberStatementSalesTotal,
  type UberWeeklyStatement,
} from '../../domain/uberPdf/index.ts'
import { formatMoney } from '../../util/formatters.ts'
import { calendarMonths, type CalendarMonth } from '../../util/periods.ts'
import { useActiveYearData } from '../composables/useActiveYearData.ts'
import { useConfirmDialog } from '../composables/useConfirmDialog.ts'
import { useViewingMonth } from '../composables/useViewingMonth.ts'
import { getServiceWorkflow } from '../storage/workflowStorage.ts'
import { getServiceSettings } from '../storage/yearsStorage.ts'
import { useYearsStore } from '../stores/years.ts'
import { analyzeMonthsWorkflow } from '../workflow/summary.ts'
import type { PeriodTabCounts } from './PeriodTabs.vue'
import RecordsPanelShell from './RecordsPanelShell.vue'
import UberImportStatusPanel from './UberImportStatusPanel.vue'
import UberPdfImportPanel from './UberPdfImportPanel.vue'

const props = withDefaults(defineProps<{
  year: number
  month?: CalendarMonth | null
}>(), {
  month: null,
})

const store = useYearsStore()
const { confirm } = useConfirmDialog()
const { loading, loadFailed, uberStatements } = useActiveYearData(() => props.year, () => 'uber')
const { rangeLabel, selectMonth } = useViewingMonth(() => props.month)

const editingKey = ref<string | null>(null)
const editForm = reactive({
  openingBalance: 0,
  sales: 0,
  pastWeekEvents: 0,
  refundsAndExpenses: 0,
  cashReceived: 0,
  bankTransfer: 0,
  closingBalance: 0,
  bankTransferDate: '',
  arrearsCollection: 0,
  arrearsCollectionDate: '',
})

watch(() => props.year, () => {
  editingKey.value = null
})

const workflow = computed(() => getServiceWorkflow(store.workflowStates[props.year], 'uber'))
const boundaryMode = computed(
  () => getServiceSettings(store.years, props.year, 'uber').uberPdfYearBoundaryMode ?? 'split',
)
const monthsStatus = computed(() =>
  analyzeMonthsWorkflow(props.year, workflow.value, undefined, 'uber', uberStatements.value),
)
const importedMonthsCount = computed(
  () => monthsStatus.value.filter(m => m.importStatus === 'imported').length,
)
const inactiveMonthsCount = computed(
  () => monthsStatus.value.filter(m => m.importStatus === 'inactive').length,
)
const missingMonthsCount = computed(
  () => monthsStatus.value.filter(m => m.importStatus === 'missing').length,
)

function statementMonth(s: UberWeeklyStatement): CalendarMonth | null {
  return monthOfUberPdfStatement(s, props.year)
}

const visibleStatements = computed(() =>
  props.month === null
    ? uberStatements.value
    : uberStatements.value.filter(s => statementMonth(s) === props.month),
)

const statementRows = computed(() =>
  visibleStatements.value.map(statement => ({
    key: statement.period?.periodKey ?? statement.sourceFileName,
    statement,
    slice: sliceUberStatementForYear(statement, props.year, boundaryMode.value),
    totalSales: uberStatementSalesTotal(statement),
  })),
)

const tabCounts = computed<PeriodTabCounts>(() => {
  const counts: PeriodTabCounts = { annual: uberStatements.value.length }
  for (const m of calendarMonths) counts[m] = 0
  for (const s of uberStatements.value) {
    const m = statementMonth(s)
    if (m) counts[m] = (counts[m] ?? 0) + 1
  }
  return counts
})

const invalidCount = computed(() => uberStatements.value.filter(s => !s.allValidationsPassed).length)

function startEdit(s: UberWeeklyStatement): void {
  editingKey.value = s.period?.periodKey ?? s.sourceFileName
  editForm.openingBalance = s.openingBalance
  editForm.sales = s.sales
  editForm.pastWeekEvents = s.pastWeekEvents
  editForm.refundsAndExpenses = s.refundsAndExpenses
  editForm.cashReceived = s.cashReceived
  editForm.bankTransfer = s.bankTransfer
  editForm.closingBalance = s.closingBalance
  editForm.bankTransferDate = s.bankTransferDate ?? ''
  editForm.arrearsCollection = resolveUberArrearsCollection(s)
  editForm.arrearsCollectionDate = s.arrearsCollectionDate ?? ''
}

function cancelEdit(): void {
  editingKey.value = null
}

function saveEdit(s: UberWeeklyStatement): void {
  const updated = applyManualUberWeeklyEdit(s, {
    openingBalance: Math.round(Number(editForm.openingBalance) || 0),
    sales: Math.round(Number(editForm.sales) || 0),
    pastWeekEvents: Math.round(Number(editForm.pastWeekEvents) || 0),
    refundsAndExpenses: Math.round(Number(editForm.refundsAndExpenses) || 0),
    cashReceived: Math.round(Number(editForm.cashReceived) || 0),
    bankTransfer: Math.round(Number(editForm.bankTransfer) || 0),
    closingBalance: Math.round(Number(editForm.closingBalance) || 0),
    bankTransferDate: editForm.bankTransferDate.trim() || null,
    arrearsCollection: Math.max(0, Math.round(Number(editForm.arrearsCollection) || 0)),
    arrearsCollectionDate: editForm.arrearsCollectionDate.trim() || null,
  })
  store.importUberPdfStatements(props.year, [updated])
  editingKey.value = null
}

async function removeStatement(s: UberWeeklyStatement): Promise<void> {
  const periodKey = s.period?.periodKey
  if (!periodKey) return
  const periodLabel = s.period ? `${s.period.startDate} 〜 ${s.period.endDate}` : s.sourceFileName
  const ok = await confirm({
    title: '週明細の削除',
    message: `${periodLabel}（${s.sourceFileName}）の週明細を削除します。よろしいですか？`,
    confirmLabel: '削除する',
    tone: 'danger',
  })
  if (!ok) return
  store.removeUberPdfStatement(props.year, periodKey)
  if (editingKey.value === periodKey) editingKey.value = null
}

function toggleViewingMonthInactive(event: Event): void {
  if (props.month === null) return
  const checked = (event.target as HTMLInputElement).checked
  store.setMonthInactive(props.year, props.month, checked, 'uber')
}

const viewingMonthInactive = computed(() =>
  props.month !== null && Boolean(workflow.value?.inactiveMonths[props.month]),
)
</script>

<template>
  <RecordsPanelShell
    status-drawer-id="uber-import-status-drawer"
    :imported-months-count="importedMonthsCount"
    :inactive-months-count="inactiveMonthsCount"
    :missing-months-count="missingMonthsCount"
    :month="month"
    :tab-counts="tabCounts"
    :loading="loading"
    :load-failed="loadFailed"
    :empty="visibleStatements.length === 0"
    loading-text="週明細を読み込み中…"
    load-failed-text="週明細を読み込めませんでした。"
    @select-month="selectMonth"
  >
    <template #extra-badges>
      <span v-if="invalidCount > 0" class="status-pill error">⚠ 要訂正 {{ invalidCount }}週</span>
    </template>

    <template #import>
      <UberPdfImportPanel :year="year" />
    </template>

    <template #status>
      <UberImportStatusPanel :year="year" />
    </template>

    <template #empty>
      <p v-if="month !== null && viewingMonthInactive" class="records-empty-text">
        {{ month }}月は「稼働なし」として記録されています。
      </p>
      <p v-else class="records-empty-text">
        {{ rangeLabel }}の週明細 PDF はまだ取り込まれていません。上のドロップエリアから取り込めます。
      </p>
      <div v-if="month !== null" class="records-empty-actions">
        <label class="inactive-inline-check">
          <input type="checkbox" :checked="viewingMonthInactive" @change="toggleViewingMonthInactive">
          <span>{{ month }}月は稼働なし</span>
        </label>
      </div>
    </template>

    <div class="table-scroll" role="region" aria-label="Uber 週明細一覧" tabindex="0">
      <table class="uber-pdf-table sheet-table">
        <thead>
          <tr>
            <th scope="col">対象週</th>
            <th scope="col" class="num">開始残高</th>
            <th scope="col" class="num">売上合計</th>
            <th scope="col" class="num">現金受取</th>
            <th scope="col" class="num">銀行振込</th>
            <th scope="col" class="num">最終残高</th>
            <th scope="col">検算</th>
            <th scope="col">操作</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="{ key, statement: s, slice, totalSales } in statementRows" :key="key">
            <tr :class="{ 'row-error': !s.allValidationsPassed }">
              <td>
                <strong>{{ s.period ? `${s.period.startDate} 〜 ${s.period.endDate}` : s.sourceFileName }}</strong>
                <span v-if="s.period?.crossesYearBoundary" class="status-pill pending">年またぎ</span>
                <div class="sub-meta">
                  {{ s.sourceFileName }}
                  <template v-if="slice.isSplitApplied">
                    ・当年 {{ slice.matchedItemCount }}/{{ slice.totalItemCount }}件
                  </template>
                </div>
              </td>
              <td class="num">{{ formatMoney(s.openingBalance) }}</td>
              <td class="num">
                <template v-if="slice.isSplitApplied">
                  <strong>{{ formatMoney(slice.sales) }}</strong>
                  <span class="total-denom"> / {{ formatMoney(totalSales) }}</span>
                </template>
                <template v-else>{{ formatMoney(totalSales) }}</template>
              </td>
              <td class="num">
                <template v-if="slice.isSplitApplied">
                  <strong>{{ formatMoney(slice.cashReceived) }}</strong>
                  <span class="total-denom"> / {{ formatMoney(s.cashReceived) }}</span>
                </template>
                <template v-else>{{ formatMoney(s.cashReceived) }}</template>
              </td>
              <td class="num">
                <template v-if="slice.isSplitApplied">
                  <strong>{{ formatMoney(slice.bankTransferTotal) }}</strong>
                  <span class="total-denom"> / {{ formatMoney(s.bankTransfer) }}</span>
                </template>
                <template v-else>{{ formatMoney(s.bankTransfer) }}</template>
                <div v-if="slice.arrearsCollectionTotal > 0" class="sub-meta">
                  返還送金 -{{ formatMoney(slice.arrearsCollectionTotal) }}
                </div>
              </td>
              <td class="num">{{ formatMoney(s.closingBalance) }}</td>
              <td>
                <span v-if="s.allValidationsPassed" class="status-pill ok">
                  {{ s.manualEdited ? '訂正済' : 'OK' }}
                </span>
                <span v-else class="status-pill error">不一致</span>
              </td>
              <td class="ops-cell">
                <button
                  class="mini-button"
                  type="button"
                  @click="editingKey === key ? cancelEdit() : startEdit(s)"
                >
                  {{ editingKey === key ? '閉じる' : '訂正' }}
                </button>
                <button
                  v-if="s.period"
                  class="mini-button"
                  type="button"
                  @click="removeStatement(s)"
                >
                  削除
                </button>
              </td>
            </tr>

            <tr v-if="editingKey === key" class="edit-row">
              <td colspan="8">
                <div class="edit-panel">
                  <p class="edit-title">週明細の金額を訂正（保存時に自動で再検算されます）</p>
                  <ul v-if="!s.allValidationsPassed" class="validation-errors">
                    <li v-for="(v, idx) in s.validations.filter(x => !x.ok)" :key="idx">
                      {{ v.label || v.expr }}: {{ v.error || '不一致' }}
                    </li>
                  </ul>
                  <div class="edit-grid">
                    <label>
                      <span>開始残高</span>
                      <input v-model.number="editForm.openingBalance" type="number" step="1">
                    </label>
                    <label>
                      <span>売り上げ</span>
                      <input v-model.number="editForm.sales" type="number" step="1">
                    </label>
                    <label>
                      <span>過去の週のイベント</span>
                      <input v-model.number="editForm.pastWeekEvents" type="number" step="1">
                    </label>
                    <label>
                      <span>返金と経費</span>
                      <input v-model.number="editForm.refundsAndExpenses" type="number" step="1">
                    </label>
                    <label>
                      <span>受け取った現金</span>
                      <input v-model.number="editForm.cashReceived" type="number" step="1">
                    </label>
                    <label>
                      <span>銀行振込額（返還はマイナス）</span>
                      <input v-model.number="editForm.bankTransfer" type="number" step="1">
                    </label>
                    <label>
                      <span>最終残高</span>
                      <input v-model.number="editForm.closingBalance" type="number" step="1">
                    </label>
                    <label>
                      <span>銀行振込日 (YYYY-MM-DD)</span>
                      <input v-model="editForm.bankTransferDate" type="date">
                    </label>
                    <label>
                      <span>未払金の回収（返還送金）</span>
                      <input v-model.number="editForm.arrearsCollection" type="number" min="0" step="1">
                    </label>
                    <label>
                      <span>返還送金日 (YYYY-MM-DD)</span>
                      <input v-model="editForm.arrearsCollectionDate" type="date">
                    </label>
                  </div>
                  <div class="edit-actions">
                    <button class="mini-button primary" type="button" @click="saveEdit(s)">訂正を保存して再検算</button>
                    <button class="mini-button" type="button" @click="cancelEdit">キャンセル</button>
                  </div>
                </div>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>

    <footer class="sheet-status" role="status">
      <span>表示範囲 {{ rangeLabel }}</span>
      <span v-if="!loading && !loadFailed">週明細 {{ visibleStatements.length }}週（年間 {{ uberStatements.length }}週）</span>
      <span>金額単位：円</span>
    </footer>
  </RecordsPanelShell>
</template>

<style scoped>
.uber-pdf-table th,
.uber-pdf-table td {
  white-space: nowrap;
}
.sub-meta { color: var(--muted); font-size: var(--text-xs); font-weight: 400; }
.total-denom { color: var(--muted); font-size: var(--text-xs); }
.row-error td { background: var(--warning-bg); }
.ops-cell { display: flex; gap: .35rem; align-items: center; }
.edit-row td { background: var(--surface-tint); padding: .75rem 1rem; white-space: normal; }
.edit-panel { display: grid; gap: .6rem; }
.edit-title { margin: 0; font-weight: 700; font-size: var(--text-md); }
.validation-errors { margin: 0; padding-inline-start: 1.2rem; color: var(--danger); }
.edit-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
  gap: .5rem;
}
.edit-grid label { display: grid; gap: .2rem; font-size: var(--text-xs); color: var(--muted); }
.edit-grid input {
  padding: .3rem .45rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--paper);
  font: inherit;
}
.edit-actions { display: flex; gap: .45rem; }
</style>
