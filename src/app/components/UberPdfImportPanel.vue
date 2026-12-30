<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import {
  generateUberPdfYearWeeks,
  sliceUberStatementForYear,
  type UberPdfWeekSlot,
  type UberWeeklyStatement,
} from '../../domain/uberPdf/index.ts'
import { loadUberPdf } from '../../domain/uberPdf/pdfLoader.ts'
import { formatMoney } from '../../util/formatters.ts'
import { calendarMonths } from '../../util/periods.ts'
import { useActiveYearData } from '../composables/useActiveYearData.ts'
import { usePdfBatchImport } from '../composables/usePdfBatchImport.ts'
import { belongsToUberPdfYear } from '../storage/uberPdfStorage.ts'
import { getServiceWorkflow, isUberWeekInactive } from '../storage/workflowStorage.ts'
import { getServiceSettings } from '../storage/yearsStorage.ts'
import { useYearsStore } from '../stores/years.ts'
import FileDropZone from './FileDropZone.vue'
import ImportGuideBar from './ImportGuideBar.vue'
import ImportProgressOverlay from './ImportProgressOverlay.vue'
import PdfReportModal from './PdfReportModal.vue'

const props = defineProps<{
  year: number
}>()

const store = useYearsStore()
const { uberStatements } = useActiveYearData(() => props.year, () => 'uber')

const workflow = computed(() => getServiceWorkflow(store.workflowStates[props.year], 'uber'))
const boundaryMode = computed(
  () => getServiceSettings(store.years, props.year, 'uber').uberPdfYearBoundaryMode ?? 'split',
)
const existingKeys = computed(
  () => new Set(uberStatements.value.map(s => s.period?.periodKey).filter((k): k is string => Boolean(k))),
)

const {
  parsing,
  parseCurrent,
  parseTotal,
  parseCurrentFile,
  previewItems,
  importMessage,
  validPreviewItems,
  issuePreviewItems,
  handleFiles,
  cancelParsing,
  clearPreview: clearBatchPreview,
} = usePdfBatchImport<UberWeeklyStatement>({
  parseFile: (file, signal) => loadUberPdf(file, { fileName: file.name, hintYear: props.year, signal }),
  classifyStatement: (statement, fileName) => {
    if (!statement.period) {
      return {
        fileName,
        status: 'error',
        statement,
        error: '対象週の期間を特定できませんでした。',
      }
    }
    if (!belongsToUberPdfYear(statement, props.year)) {
      return {
        fileName,
        status: 'other-year',
        statement,
        error: `${statement.period.endYear}年度の週明細です（対象: ${props.year}年度）。`,
      }
    }
    return {
      fileName,
      status: 'valid',
      statement,
      willUpdate: existingKeys.value.has(statement.period.periodKey),
    }
  },
})

const previewRows = computed(() =>
  previewItems.value.map(item => ({
    item,
    slice: item.statement ? sliceUberStatementForYear(item.statement, props.year, boundaryMode.value) : null,
    totalSales: item.statement
      ? item.statement.sales + item.statement.pastWeekEvents + item.statement.refundsAndExpenses
      : 0,
  })),
)

const statementByWeekStart = computed(() => {
  const map = new Map<string, UberWeeklyStatement>()
  for (const s of uberStatements.value) {
    if (s.period?.startDate) map.set(s.period.startDate, s)
  }
  return map
})

interface WeekRowView {
  slot: UberPdfWeekSlot
  statement?: UberWeeklyStatement
  inactive: boolean
}

const monthCards = computed(() => {
  const allWeeks = generateUberPdfYearWeeks(props.year)
  return calendarMonths.map((month) => {
    const weeks: WeekRowView[] = allWeeks
      .filter(w => w.month === month)
      .map((slot) => {
        const statement = statementByWeekStart.value.get(slot.weekStart)
        const inactive = !statement && isUberWeekInactive(workflow.value, slot.weekStart, month)
        return { slot, statement, inactive }
      })
    const importedCount = weeks.filter(w => Boolean(w.statement)).length
    const allDone = weeks.every(w => Boolean(w.statement) || w.inactive)
    const status = allDone ? (importedCount > 0 ? 'imported' : 'inactive') : 'missing'
    return { month, weeks, importedCount, status }
  })
})

function commitImport(): void {
  const targets = validPreviewItems.value
    .map(item => item.statement)
    .filter((s): s is UberWeeklyStatement => Boolean(s))
  if (targets.length === 0) return

  const result = store.importUberPdfStatements(props.year, targets)
  const parts: string[] = []
  if (result.added.length > 0) parts.push(`新規 ${result.added.length} 週`)
  if (result.updated.length > 0) parts.push(`更新 ${result.updated.length} 週`)
  importMessage.value = parts.length > 0
    ? `${parts.join('・')} の週明細を取り込みました。`
    : '取り込み対象がありませんでした。'
  clearBatchPreview()
}

function clearPreview(): void {
  clearBatchPreview()
  importMessage.value = ''
}

function toggleWeekInactive(slot: UberPdfWeekSlot, event: Event): void {
  const checked = (event.target as HTMLInputElement).checked
  store.setUberWeekInactive(props.year, slot.weekStart, checked, slot.month)
}

const hasMissingWeeks = computed(() =>
  monthCards.value.some(card => card.status === 'missing'),
)

const reportModalOpen = ref(false)
const reportTargetFile = shallowRef<File | null>(null)
const reportErrorContext = ref('')

function openReportModal(file: File | undefined, errorContext: string): void {
  if (!file) return
  reportTargetFile.value = file
  reportErrorContext.value = errorContext
  reportModalOpen.value = true
}

function closeReportModal(): void {
  reportModalOpen.value = false
}

function markMissingWeeksInactive(): void {
  store.markMissingPeriodsInactive(props.year, 'uber')
  importMessage.value = '未取込の週をすべて「稼働なし」として記録しました。'
}
</script>

<template>
  <div class="import-panel">
    <ImportProgressOverlay
      :open="parsing || previewItems.length > 0"
      :busy="parsing"
      title="Uber Eats 週明細 PDF を解析中"
      :result-title="`解析結果の確認（取り込み可能 ${validPreviewItems.length} / ${previewItems.length} 件）`"
      :current="parseCurrent"
      :total="parseTotal"
      :current-file-name="parseCurrentFile"
      @cancel="cancelParsing"
    >
      <p v-if="importMessage" class="import-msg ok" role="status">{{ importMessage }}</p>
      <p v-if="issuePreviewItems.length > 0" class="status-note">
        ※ {{ issuePreviewItems.length }} 件は別年度または解析エラーのためスキップされます。
      </p>
      <ul class="dry-run-list modal-list">
        <li v-for="{ item, slice, totalSales } in previewRows" :key="item.fileName" class="dry-run-item" :class="item.status">
          <div class="dry-run-head">
            <span class="state-mark">{{ item.status === 'valid' ? '✓' : '✕' }}</span>
            <strong>{{ item.fileName }}</strong>
            <span v-if="item.status === 'valid' && item.statement?.period" class="range-tag">
              {{ item.statement.period.startDate }} 〜 {{ item.statement.period.endDate }}
            </span>
            <span v-if="item.status === 'valid' && item.statement?.period?.crossesYearBoundary" class="status-pill pending">年またぎ</span>
            <span v-if="item.status === 'valid' && item.willUpdate" class="status-pill muted">上書き</span>
            <span v-if="item.status === 'valid' && item.statement?.allValidationsPassed" class="status-pill ok">検算OK</span>
            <span v-else-if="item.status === 'valid'" class="status-pill error">要訂正</span>
            <button
              v-if="item.file && (item.status === 'error' || (item.status === 'valid' && !item.statement?.allValidationsPassed))"
              type="button"
              class="tiny-button report-trigger-btn"
              @click="openReportModal(item.file, item.error ?? 'Uber Eats 週明細の検算不一致')"
            >
              このファイルを報告
            </button>
          </div>
          <div v-if="item.status === 'valid' && item.statement && slice" class="dry-run-meta">
            <template v-if="slice.isSplitApplied">
              <span class="split-count">当年対象 {{ slice.matchedItemCount }} / {{ slice.totalItemCount }} 件</span>
              ／ 売上 {{ formatMoney(slice.sales) }} / {{ formatMoney(totalSales) }}円
              ／ 現金 {{ formatMoney(slice.cashReceived) }} / {{ formatMoney(item.statement.cashReceived) }}円
              ／ 振込 {{ formatMoney(slice.bankTransferTotal) }} / {{ formatMoney(item.statement.bankTransfer) }}円
            </template>
            <template v-else>
              売上 {{ formatMoney(totalSales) }}円
              ／ 現金 {{ formatMoney(item.statement.cashReceived) }}円
              ／ 振込 {{ formatMoney(item.statement.bankTransfer) }}円
            </template>
          </div>
          <div v-else class="dry-run-meta error-msg">{{ item.error }}</div>
        </li>
      </ul>

      <template #actions>
        <button class="button button-secondary" type="button" @click="clearPreview">キャンセル</button>
        <button
          class="button"
          type="button"
          :disabled="validPreviewItems.length === 0"
          @click="commitImport"
        >
          {{ validPreviewItems.length }} 件を取り込む
        </button>
      </template>
    </ImportProgressOverlay>

    <PdfReportModal
      :open="reportModalOpen"
      :file="reportTargetFile"
      :error-context="reportErrorContext"
      @close="closeReportModal"
    />

    <ImportGuideBar kind="uber-pdf" />

    <FileDropZone
      accept=".pdf,application/pdf"
      drop-label="Uber Eats 売上明細（週明細）PDF をアップロード"
      :title="parsing ? 'PDF を解析中…' : 'Uber Eats 売上明細（週明細）PDF をここにドロップ、またはクリックして選択'"
      note="複数週分をまとめて取り込めます（検算不一致がある週は取り込み後に訂正可能）"
      :disabled="parsing"
      @files="handleFiles"
    />

    <p v-if="importMessage && previewItems.length === 0" class="import-msg ok" role="status">{{ importMessage }}</p>

    <div v-if="hasMissingWeeks" class="bulk-inactive-bar">
      <span class="bulk-inactive-note">稼働しなかった週が残っている場合は、まとめて「稼働なし」にできます。</span>
      <button type="button" class="mini-button" @click="markMissingWeeksInactive">
        未取込の週をまとめて「稼働なし」にする
      </button>
    </div>

    <div class="months-grid">
      <div
        v-for="card in monthCards"
        :key="card.month"
        class="month-card"
        :class="card.status"
      >
        <div class="month-card-head">
          <strong>{{ card.month }}月</strong>
          <span class="month-badge">{{ card.importedCount }}/{{ card.weeks.length }}週</span>
        </div>
        <div class="week-rows">
          <div
            v-for="row in card.weeks"
            :key="row.slot.weekStart"
            class="week-row"
            :class="{
              filled: Boolean(row.statement),
              warn: Boolean(row.statement && !row.statement.allValidationsPassed),
              inactive: row.inactive,
            }"
          >
            <span class="week-label" :title="`${row.slot.weekStart} 〜 ${row.slot.weekEnd}`">
              {{ row.slot.shortLabel }}
            </span>
            <span v-if="row.statement && row.statement.allValidationsPassed" class="week-done">✅</span>
            <span v-else-if="row.statement" class="week-warn" title="検算不一致（要訂正）">⚠</span>
            <label v-else class="inactive-check">
              <input
                type="checkbox"
                :checked="row.inactive"
                @change="toggleWeekInactive(row.slot, $event)"
              >
              <span>なし</span>
            </label>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.split-count { color: var(--accent-dark); font-weight: 600; }
.week-rows { display: grid; gap: .18rem; }
.week-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: .25rem;
  padding: .08rem .25rem;
  border-radius: .2rem;
  background: var(--surface-subtle);
  font-size: var(--text-2xs);
  font-variant-numeric: tabular-nums;
}
.week-row.filled { background: rgba(16, 185, 129, 0.12); }
.week-row.warn { background: var(--warning-bg); }
.week-row.inactive { opacity: .65; }
.week-label { color: var(--ink-soft); white-space: nowrap; }
.week-done { font-size: var(--text-2xs); line-height: 1; }
.week-warn { font-size: var(--text-2xs); line-height: 1; color: var(--danger); }
.bulk-inactive-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .45rem .75rem;
  padding: .45rem .7rem;
  border: 1px dashed var(--line);
  border-radius: var(--radius-control);
  background: var(--surface-tint);
}
.bulk-inactive-note { font-size: var(--text-xs); color: var(--muted); }
.report-trigger-btn { margin-left: auto; }
</style>
