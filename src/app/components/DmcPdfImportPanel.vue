<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import type { DmcPaymentStatement } from '../../domain/dmc/index.ts'
import { loadDmcPdf } from '../../domain/dmc/pdfLoader.ts'
import { formatMoney } from '../../util/formatters.ts'
import { useActiveYearData } from '../composables/useActiveYearData.ts'
import { usePdfBatchImport } from '../composables/usePdfBatchImport.ts'
import { useYearsStore } from '../stores/years.ts'
import FileDropZone from './FileDropZone.vue'
import ImportGuideBar from './ImportGuideBar.vue'
import ImportProgressOverlay from './ImportProgressOverlay.vue'
import PdfReportModal from './PdfReportModal.vue'

const props = defineProps<{
  year: number
}>()

const store = useYearsStore()
const { dmcStatements } = useActiveYearData(() => props.year, () => 'demaekan')

const existingByKey = computed(() => {
  const map = new Map<string, DmcPaymentStatement>()
  for (const s of dmcStatements.value) {
    if (s.period?.periodKey) map.set(s.period.periodKey, s)
  }
  return map
})

const {
  parsing,
  parseCurrent,
  parseTotal,
  parseCurrentFile,
  previewItems,
  importMessage,
  validPreviewItems: validItems,
  handleFiles,
  cancelParsing,
  clearPreview: clearBatchPreview,
} = usePdfBatchImport<DmcPaymentStatement>({
  parseFile: (file, signal) => loadDmcPdf(file, { fileName: file.name, signal }),
  classifyStatement: (statement, fileName) => {
    if (!statement.period) {
      return {
        fileName,
        status: 'error',
        statement,
        error: '対象期間を読み取れませんでした。出前館の支払通知書 PDF か確認してください。',
      }
    }
    if (statement.period.year !== props.year) {
      return {
        fileName,
        status: 'other-year',
        statement,
        error: `${statement.period.year}年度の明細です（対象: ${props.year}年度）。`,
      }
    }
    return {
      fileName,
      status: 'valid',
      statement,
      willUpdate: existingByKey.value.has(statement.period.periodKey),
    }
  },
})

function grossSalesOf(s: DmcPaymentStatement): number {
  return s.regularReward + s.itemCompensation + s.campaignReward + s.otherAdjustment
}

function commitImport(): void {
  const statements = validItems.value.map(i => i.statement!).filter(Boolean)
  if (statements.length === 0) return
  const res = store.importDmcStatements(props.year, statements)
  const parts: string[] = []
  if (res.added.length > 0) parts.push(`${res.added.length} 期間を追加`)
  if (res.updated.length > 0) parts.push(`${res.updated.length} 期間を上書き更新`)
  importMessage.value = parts.length > 0
    ? `✅ ${parts.join('・')}しました。`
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
      title="出前館 支払通知書 PDF を解析中"
      :result-title="`解析結果の確認（取り込み可能 ${validItems.length} / ${previewItems.length} 件）`"
      :current="parseCurrent"
      :total="parseTotal"
      :current-file-name="parseCurrentFile"
      @cancel="cancelParsing"
    >
      <p v-if="importMessage" class="import-msg ok" role="status">{{ importMessage }}</p>
      <div class="dmc-table-wrap modal-table-wrap">
        <table class="dmc-preview-table">
          <thead>
            <tr>
              <th>状態</th>
              <th>期間</th>
              <th>ファイル名</th>
              <th class="num">配達</th>
              <th class="num">売上総額</th>
              <th class="num">現金相殺</th>
              <th class="num">手数料</th>
              <th class="num">振込額</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in previewItems" :key="item.fileName">
              <td>
                <span v-if="item.status === 'valid' && item.statement?.allValidationsPassed" class="status-pill ok">
                  {{ item.willUpdate ? '上書き' : '新規' }}
                </span>
                <span v-else-if="item.status === 'valid'" class="status-pill pending">
                  検算要確認
                </span>
                <span v-else class="status-pill error">
                  {{ item.status === 'other-year' ? '別年度' : 'エラー' }}
                </span>
              </td>
              <td>{{ item.statement?.period ? `${item.statement.period.month}月${item.statement.period.half === 'early' ? '前半' : '後半'}` : '—' }}</td>
              <td class="file-col" :title="item.error ?? item.fileName">
                <div>{{ item.fileName }}</div>
                <small v-if="item.error" class="error-text">{{ item.error }}</small>
                <button
                  v-if="item.file && (item.status === 'error' || (item.status === 'valid' && !item.statement?.allValidationsPassed))"
                  type="button"
                  class="tiny-button report-trigger-btn"
                  @click="openReportModal(item.file, item.error ?? '出前館 支払通知書の検算要確認')"
                >
                  このファイルを報告
                </button>
              </td>
              <td class="num">{{ item.statement ? `${item.statement.deliveries.length}件` : '—' }}</td>
              <td class="num">{{ item.statement ? formatMoney(grossSalesOf(item.statement)) : '—' }}</td>
              <td class="num">{{ item.statement ? formatMoney(Math.abs(item.statement.cashOffset)) : '—' }}</td>
              <td class="num">{{ item.statement ? formatMoney(Math.abs(item.statement.transferFee)) : '—' }}</td>
              <td class="num">{{ item.statement ? formatMoney(item.statement.totalPayout) : '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <template #actions>
        <button type="button" class="button button-secondary" @click="clearPreview">キャンセル</button>
        <button type="button" class="button" :disabled="validItems.length === 0" @click="commitImport">
          {{ validItems.length }} 件を取り込む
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
      <ImportGuideBar kind="demaekan-pdf" layout="card" />

      <FileDropZone
        accept=".pdf,application/pdf"
        drop-label="出前館 支払通知書 PDF をアップロード"
        :title="parsing ? 'PDF を解析中…' : '支払通知書 PDF をここにドロップ、またはクリックして選択'"
        :note="`${year}年度の PDF を複数まとめて選択可`"
        :disabled="parsing"
        @files="handleFiles"
      />
    </div>

    <p v-if="importMessage && previewItems.length === 0" class="import-msg ok" role="status">{{ importMessage }}</p>
  </div>
</template>

<style scoped>
.dmc-table-wrap {
  overflow: auto;
  max-height: 12.5rem;
}
.dmc-table-wrap.modal-table-wrap {
  max-height: none;
}
.dmc-preview-table {
  width: 100%;
  border-collapse: collapse;
  background: var(--paper);
}
.dmc-preview-table th,
.dmc-preview-table td {
  padding: .3rem .5rem;
  border: 1px solid var(--line);
  text-align: left;
  white-space: nowrap;
}
.dmc-preview-table th {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--surface-subtle);
}
.dmc-preview-table th.num,
.dmc-preview-table td.num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.file-col {
  max-width: 16rem;
  overflow: hidden;
  text-overflow: ellipsis;
}
.error-text {
  display: block;
  color: var(--danger);
  white-space: normal;
}
.report-trigger-btn { margin-top: .25rem; }
</style>
