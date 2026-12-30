<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { applyManualDmcStatementEdit, type DmcPaymentStatement } from '../../domain/dmc/index.ts'
import { formatMoney } from '../../util/formatters.ts'
import { calendarMonths, type CalendarMonth } from '../../util/periods.ts'
import { useActiveYearData } from '../composables/useActiveYearData.ts'
import { useConfirmDialog } from '../composables/useConfirmDialog.ts'
import { useImportDrawer } from '../composables/useImportDrawer.ts'
import { useViewingMonth } from '../composables/useViewingMonth.ts'
import { getServiceWorkflow, isHalfPeriodInactive, type HalfPeriod } from '../storage/workflowStorage.ts'
import { useYearsStore } from '../stores/years.ts'
import { analyzeMonthsWorkflow } from '../workflow/summary.ts'
import DmcPdfImportPanel from './DmcPdfImportPanel.vue'
import type { PeriodTabCounts } from './PeriodTabs.vue'
import RecordsPanelShell from './RecordsPanelShell.vue'

const props = withDefaults(defineProps<{
  year: number
  month?: CalendarMonth | null
  openImport?: boolean
}>(), {
  month: null,
  openImport: false,
})

const store = useYearsStore()
const { confirm } = useConfirmDialog()
const { loading, loadFailed, dmcStatements } = useActiveYearData(() => props.year, () => 'demaekan')
const { rangeLabel, selectMonth } = useViewingMonth(() => props.month)
const { importOpen, toggleImportPanel, openImportPanel } = useImportDrawer({
  year: () => props.year,
  openImport: () => props.openImport,
  loading,
  itemCount: () => dmcStatements.value.length,
})

const expandedKey = ref<string | null>(null)
const editingKey = ref<string | null>(null)
const editForm = reactive({
  regularReward: 0,
  itemCompensation: 0,
  campaignReward: 0,
  otherAdjustment: 0,
  cashOffset: 0,
  transferFee: 0,
  totalPayout: 0,
  statementDate: '',
})

watch(() => props.year, () => {
  expandedKey.value = null
  editingKey.value = null
})

const workflow = computed(() => getServiceWorkflow(store.workflowStates[props.year], 'demaekan'))
const monthsStatus = computed(() =>
  analyzeMonthsWorkflow(props.year, workflow.value, dmcStatements.value, 'demaekan'),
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

const viewingMonthEarlyInactive = computed(() =>
  props.month !== null && isHalfPeriodInactive(workflow.value, props.month, 'early'),
)
const viewingMonthLateInactive = computed(() =>
  props.month !== null && isHalfPeriodInactive(workflow.value, props.month, 'late'),
)
const viewingMonthBothInactive = computed(() =>
  viewingMonthEarlyInactive.value && viewingMonthLateInactive.value,
)

function toggleViewingHalfInactive(half: HalfPeriod, event: Event): void {
  if (props.month === null) return
  const checked = (event.target as HTMLInputElement).checked
  store.setHalfPeriodInactive(props.year, props.month, half, checked, 'demaekan')
}

const visibleStatements = computed(() =>
  props.month === null
    ? dmcStatements.value
    : dmcStatements.value.filter(s => s.period?.month === props.month),
)

const tabCounts = computed<PeriodTabCounts>(() => {
  const counts: PeriodTabCounts = { annual: dmcStatements.value.length }
  for (const m of calendarMonths) counts[m] = 0
  for (const s of dmcStatements.value) {
    const m = s.period?.month as CalendarMonth | undefined
    if (m && m >= 1 && m <= 12) counts[m] = (counts[m] ?? 0) + 1
  }
  return counts
})

function grossSalesOf(s: DmcPaymentStatement): number {
  return s.regularReward + s.itemCompensation + s.campaignReward + s.otherAdjustment
}

function periodLabelOf(s: DmcPaymentStatement): string {
  if (!s.period) return s.sourceFileName
  return `${s.period.month}月${s.period.half === 'early' ? '前半' : '後半'}`
}

function toggleExpand(key: string): void {
  expandedKey.value = expandedKey.value === key ? null : key
}

function startEdit(stmt: DmcPaymentStatement): void {
  editingKey.value = stmt.period?.periodKey ?? stmt.sourceFileName
  editForm.regularReward = stmt.regularReward
  editForm.itemCompensation = stmt.itemCompensation
  editForm.campaignReward = stmt.campaignReward
  editForm.otherAdjustment = stmt.otherAdjustment
  editForm.cashOffset = stmt.cashOffset
  editForm.transferFee = stmt.transferFee
  editForm.totalPayout = stmt.totalPayout
  editForm.statementDate = stmt.statementDate ?? ''
}

function cancelEdit(): void {
  editingKey.value = null
}

function saveEdit(stmt: DmcPaymentStatement): void {
  const updated = applyManualDmcStatementEdit(stmt, {
    regularReward: Math.round(Number(editForm.regularReward) || 0),
    itemCompensation: Math.round(Number(editForm.itemCompensation) || 0),
    campaignReward: Math.round(Number(editForm.campaignReward) || 0),
    otherAdjustment: Math.round(Number(editForm.otherAdjustment) || 0),
    cashOffset: Math.round(Number(editForm.cashOffset) || 0),
    transferFee: Math.round(Number(editForm.transferFee) || 0),
    totalPayout: Math.round(Number(editForm.totalPayout) || 0),
    statementDate: editForm.statementDate.trim(),
  })
  store.importDmcStatements(props.year, [updated])
  editingKey.value = null
}

async function deleteStatement(stmt: DmcPaymentStatement): Promise<void> {
  const periodKey = stmt.period?.periodKey
  if (!periodKey) return
  const ok = await confirm({
    title: '出前館明細の削除',
    message: `${periodLabelOf(stmt)}（${stmt.sourceFileName}）の明細を削除します。よろしいですか？`,
    confirmLabel: '削除する',
    tone: 'danger',
  })
  if (!ok) return
  store.removeDmcStatement(props.year, periodKey)
  if (expandedKey.value === periodKey) expandedKey.value = null
}
</script>

<template>
  <RecordsPanelShell
    drawer-id="dmc-import-drawer"
    toggle-label="PDF取込・状況"
    :import-open="importOpen"
    :imported-months-count="importedMonthsCount"
    :inactive-months-count="inactiveMonthsCount"
    :missing-months-count="missingMonthsCount"
    :month="month"
    :tab-counts="tabCounts"
    :loading="loading"
    :load-failed="loadFailed"
    :empty="visibleStatements.length === 0"
    @toggle-import="toggleImportPanel"
    @select-month="selectMonth"
  >
    <template #drawer>
      <DmcPdfImportPanel :year="year" />
    </template>

    <template #empty>
      <p v-if="month !== null && viewingMonthBothInactive" class="records-empty-text">
        {{ month }}月は前半・後半とも「稼働なし」として記録されています。
      </p>
      <p v-else-if="month !== null" class="records-empty-text">
        {{ month }}月の出前館明細はありません。
      </p>
      <p v-else class="records-empty-text">
        この年度の出前館明細はまだ取り込まれていません。
      </p>
      <div class="records-empty-actions">
        <template v-if="month !== null">
          <label class="inactive-inline-check">
            <input type="checkbox" :checked="viewingMonthEarlyInactive" @change="toggleViewingHalfInactive('early', $event)">
            <span>{{ month }}月前半 稼働なし</span>
          </label>
          <label class="inactive-inline-check">
            <input type="checkbox" :checked="viewingMonthLateInactive" @change="toggleViewingHalfInactive('late', $event)">
            <span>{{ month }}月後半 稼働なし</span>
          </label>
        </template>
        <button v-if="!importOpen" type="button" class="mini-button" @click="openImportPanel">
          PDF取込を開く
        </button>
      </div>
    </template>

    <div class="table-scroll" role="region" aria-label="出前館明細一覧" tabindex="0">
      <table class="dmc-table sheet-table">
        <thead>
          <tr>
            <th>期間</th>
            <th>締め日</th>
            <th class="num">配達件数</th>
            <th class="num">売上総額</th>
            <th class="num">現金相殺</th>
            <th class="num">振込手数料</th>
            <th class="num">振込額</th>
            <th class="num" title="配達明細の代引預り金合計 − 現金相殺額（コンビニ払い等で返還済み参考値）">超過預り金(参考)</th>
            <th>検算</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="stmt in visibleStatements" :key="stmt.period?.periodKey ?? stmt.sourceFileName">
            <tr>
              <td>
                <button
                  type="button"
                  class="link-toggle"
                  @click="toggleExpand(stmt.period?.periodKey ?? stmt.sourceFileName)"
                >
                  {{ expandedKey === (stmt.period?.periodKey ?? stmt.sourceFileName) ? '▾' : '▸' }}
                  {{ periodLabelOf(stmt) }}
                </button>
              </td>
              <td>{{ stmt.period?.endDate ?? '—' }}</td>
              <td class="num">{{ stmt.deliveries.length }}件</td>
              <td class="num">{{ formatMoney(grossSalesOf(stmt)) }}</td>
              <td class="num">{{ formatMoney(Math.abs(stmt.cashOffset)) }}</td>
              <td class="num">{{ formatMoney(Math.abs(stmt.transferFee)) }}</td>
              <td class="num">{{ formatMoney(stmt.totalPayout) }}</td>
              <td class="num muted-num">{{ stmt.cashDepositBalance > 0 ? formatMoney(stmt.cashDepositBalance) : '—' }}</td>
              <td>
                <span v-if="stmt.allValidationsPassed" class="status-pill ok">
                  {{ stmt.manualEdited ? '訂正済' : 'OK' }}
                </span>
                <span v-else class="status-pill pending">要確認</span>
              </td>
              <td class="ops-cell">
                <button
                  type="button"
                  class="mini-button"
                  @click="editingKey === (stmt.period?.periodKey ?? stmt.sourceFileName) ? cancelEdit() : startEdit(stmt)"
                >
                  {{ editingKey === (stmt.period?.periodKey ?? stmt.sourceFileName) ? '閉じる' : '訂正' }}
                </button>
                <button
                  v-if="stmt.period?.periodKey"
                  type="button"
                  class="mini-button"
                  @click="deleteStatement(stmt)"
                >
                  削除
                </button>
              </td>
            </tr>
            <tr v-if="editingKey === (stmt.period?.periodKey ?? stmt.sourceFileName)" class="edit-row">
              <td colspan="10">
                <div class="edit-panel">
                  <p class="edit-title">出前館明細の金額を訂正（保存時に振込額検算を再計算します）</p>
                  <div class="edit-grid">
                    <label>
                      <span>通常報酬額①</span>
                      <input v-model.number="editForm.regularReward" type="number" step="1">
                    </label>
                    <label>
                      <span>商品代金補填料②</span>
                      <input v-model.number="editForm.itemCompensation" type="number" step="1">
                    </label>
                    <label>
                      <span>キャンペーン報酬③</span>
                      <input v-model.number="editForm.campaignReward" type="number" step="1">
                    </label>
                    <label>
                      <span>その他調整分</span>
                      <input v-model.number="editForm.otherAdjustment" type="number" step="1">
                    </label>
                    <label>
                      <span>現金代引相殺④（負値可）</span>
                      <input v-model.number="editForm.cashOffset" type="number" step="1">
                    </label>
                    <label>
                      <span>振込手数料（負値可）</span>
                      <input v-model.number="editForm.transferFee" type="number" step="1">
                    </label>
                    <label>
                      <span>振込額合計</span>
                      <input v-model.number="editForm.totalPayout" type="number" step="1">
                    </label>
                    <label>
                      <span>支払日 (YYYY/MM/DD 等)</span>
                      <input v-model="editForm.statementDate" type="text" placeholder="2025/04/22">
                    </label>
                  </div>
                  <div class="edit-actions">
                    <button type="button" class="mini-button primary" @click="saveEdit(stmt)">訂正を保存して再検算</button>
                    <button type="button" class="mini-button" @click="cancelEdit">キャンセル</button>
                  </div>
                </div>
              </td>
            </tr>
            <tr v-if="expandedKey === (stmt.period?.periodKey ?? stmt.sourceFileName)" class="detail-row">
              <td colspan="10">
                <div class="delivery-subpanel">
                  <div class="delivery-subpanel-meta">
                    <span>元ファイル: {{ stmt.sourceFileName }}</span>
                    <span>通常報酬: {{ formatMoney(stmt.regularReward) }}</span>
                    <span>補填料: {{ formatMoney(stmt.itemCompensation) }}</span>
                    <span>CP報酬: {{ formatMoney(stmt.campaignReward) }}</span>
                    <span>代引預り合計: {{ formatMoney(stmt.cashCollectedTotal) }}</span>
                  </div>
                  <table v-if="stmt.deliveries.length" class="delivery-subtable">
                    <thead>
                      <tr>
                        <th>No</th>
                        <th>差配日時</th>
                        <th>注文番号</th>
                        <th>市区町村</th>
                        <th class="num">基本報酬</th>
                        <th class="num">ブースト</th>
                        <th class="num">補填料</th>
                        <th class="num">小計</th>
                        <th class="num">代引預り</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="d in stmt.deliveries" :key="`${stmt.period?.periodKey}-${d.no}`">
                        <td>{{ d.no }}</td>
                        <td>{{ d.dispatchedAt }}</td>
                        <td>{{ d.orderId }}</td>
                        <td>{{ d.area }}</td>
                        <td class="num">{{ formatMoney(d.baseReward) }}</td>
                        <td class="num">{{ formatMoney(d.boostReward) }}</td>
                        <td class="num">{{ formatMoney(d.itemCompensation) }}</td>
                        <td class="num">{{ formatMoney(d.subtotal) }}</td>
                        <td class="num">{{ d.cashCollected ? formatMoney(d.cashCollected) : '—' }}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>

    <footer class="sheet-status" role="status">
      <span>表示範囲 {{ rangeLabel }}</span>
      <span v-if="!loading && !loadFailed">明細 {{ visibleStatements.length }}期間（年間 {{ dmcStatements.length }}期間）</span>
      <span>金額単位：円</span>
    </footer>
  </RecordsPanelShell>
</template>

<style scoped>
.dmc-table th,
.dmc-table td {
  white-space: nowrap;
}
.muted-num { color: var(--muted); }
.link-toggle {
  background: none;
  border: none;
  padding: 0;
  color: var(--accent);
  font-weight: 600;
  cursor: pointer;
}
.ops-cell {
  display: flex;
  gap: 0.35rem;
}
.detail-row td {
  background: var(--surface-tint);
  padding: 0.75rem 1rem;
}
.delivery-subpanel-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
  color: var(--muted);
  margin-bottom: 0.5rem;
}
.delivery-subtable {
  width: 100%;
  border-collapse: collapse;
  background: var(--paper);
}
.delivery-subtable th,
.delivery-subtable td {
  padding: 0.3rem 0.5rem;
  border: 1px solid var(--line);
}
.edit-row td { background: var(--surface-tint); padding: .75rem 1rem; white-space: normal; }
.edit-panel { display: grid; gap: .6rem; }
.edit-title { margin: 0; font-weight: 700; font-size: var(--text-md); }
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
