<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import {
  sliceUberStatementForYear,
  uberStatementSalesTotal,
  type UberWeeklyStatement,
} from '../../domain/uberPdf/index.ts'
import { loadUberPdf } from '../../domain/uberPdf/pdfLoader.ts'
import { formatMoney } from '../../util/formatters.ts'
import { useActiveYearData } from '../composables/useActiveYearData.ts'
import { usePdfBatchImport } from '../composables/usePdfBatchImport.ts'
import { belongsToUberPdfYear } from '../storage/uberPdfStorage.ts'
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
    totalSales: item.statement ? uberStatementSalesTotal(item.statement) : 0,
  })),
)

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
              <template v-if="slice.arrearsCollectionTotal > 0">
                ／ 返還送金 {{ formatMoney(slice.arrearsCollectionTotal) }}円
              </template>
            </template>
            <template v-else>
              売上 {{ formatMoney(totalSales) }}円
              ／ 現金 {{ formatMoney(item.statement.cashReceived) }}円
              ／ 振込 {{ formatMoney(item.statement.bankTransfer) }}円
              <template v-if="slice.arrearsCollectionTotal > 0">
                ／ 返還送金 {{ formatMoney(slice.arrearsCollectionTotal) }}円
              </template>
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

    <div class="pdf-import-row">
      <ImportGuideBar kind="uber-pdf" layout="card" />

      <FileDropZone
        accept=".pdf,application/pdf"
        drop-label="Uber Eats 売上明細（週明細）PDF をアップロード"
        :title="parsing ? 'PDF を解析中…' : 'Uber Eats 売上明細（週明細）PDF をここにドロップ、またはクリックして選択'"
        note="複数週分をまとめて取り込めます（検算不一致がある週は取り込み後に訂正可能）"
        :disabled="parsing"
        @files="handleFiles"
      />
    </div>

    <p v-if="importMessage && previewItems.length === 0" class="import-msg ok" role="status">{{ importMessage }}</p>
  </div>
</template>

<style scoped>
.split-count { color: var(--accent-dark); font-weight: 600; }
.report-trigger-btn { margin-left: auto; }
</style>
