<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import type { DmcPaymentStatement } from '../../domain/dmc/index.ts'
import { loadDmcPdf } from '../../domain/dmc/pdfLoader.ts'
import { pad2 } from '../../util/date.ts'
import { formatMoney } from '../../util/formatters.ts'
import { calendarMonths } from '../../util/periods.ts'
import { useActiveYearData } from '../composables/useActiveYearData.ts'
import { usePdfBatchImport } from '../composables/usePdfBatchImport.ts'
import { getServiceWorkflow, isHalfPeriodInactive, type HalfPeriod } from '../storage/workflowStorage.ts'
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

const workflow = computed(() => getServiceWorkflow(store.workflowStates[props.year], 'demaekan'))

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

const monthCards = computed(() =>
  calendarMonths.map((month) => {
    const mm = pad2(month)
    const early = existingByKey.value.get(`${props.year}${mm}early`)
    const late = existingByKey.value.get(`${props.year}${mm}late`)
    const earlyInactive = isHalfPeriodInactive(workflow.value, month, 'early')
    const lateInactive = isHalfPeriodInactive(workflow.value, month, 'late')
    const earlyDone = Boolean(early) || earlyInactive
    const lateDone = Boolean(late) || lateInactive
    const hasAny = Boolean(early || late)
    const status: 'imported' | 'inactive' | 'missing' = earlyDone && lateDone
      ? (hasAny ? 'imported' : 'inactive')
      : 'missing'
    return {
      month,
      early,
      late,
      earlyInactive,
      lateInactive,
      status,
    }
  }),
)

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

function toggleHalfInactive(month: number, half: HalfPeriod, event: Event): void {
  const checked = (event.target as HTMLInputElement).checked
  store.setHalfPeriodInactive(props.year, month, half, checked, 'demaekan')
}

const hasMissingHalves = computed(() =>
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

function markMissingHalvesInactive(): void {
  store.markMissingPeriodsInactive(props.year, 'demaekan')
  importMessage.value = '未取込の半月をすべて「稼働なし」として記録しました。'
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

    <ImportGuideBar kind="demaekan-pdf" />

    <FileDropZone
      accept=".pdf,application/pdf"
      drop-label="出前館 支払通知書 PDF をアップロード"
      :title="parsing ? 'PDF を解析中…' : '支払通知書 PDF をここにドロップ、またはクリックして選択'"
      :note="`${year}年度の PDF を複数まとめて選択可`"
      :disabled="parsing"
      @files="handleFiles"
    />

    <div v-if="hasMissingHalves" class="bulk-inactive-bar">
      <span class="bulk-inactive-note">稼働しなかった期間が残っている場合は、まとめて「稼働なし」にできます。</span>
      <button type="button" class="mini-button" @click="markMissingHalvesInactive">
        未取込の半月をまとめて「稼働なし」にする
      </button>
    </div>

    <div class="months-grid">
      <div
        v-for="card in monthCards"
        :key="card.month"
        class="month-card"
        :class="card.status"
      >
        <strong class="month-title">{{ card.month }}月</strong>
        <div class="half-rows">
          <div class="half-row" :class="{ filled: Boolean(card.early), inactive: !card.early && card.earlyInactive }">
            <span class="half-tag">前</span>
            <span v-if="card.early" class="half-count">✅{{ card.early.deliveries.length }}件</span>
            <label v-else class="inactive-check">
              <input
                type="checkbox"
                :checked="card.earlyInactive"
                @change="toggleHalfInactive(card.month, 'early', $event)"
              >
              <span>稼働なし</span>
            </label>
          </div>
          <div class="half-row" :class="{ filled: Boolean(card.late), inactive: !card.late && card.lateInactive }">
            <span class="half-tag">後</span>
            <span v-if="card.late" class="half-count">✅{{ card.late.deliveries.length }}件</span>
            <label v-else class="inactive-check">
              <input
                type="checkbox"
                :checked="card.lateInactive"
                @change="toggleHalfInactive(card.month, 'late', $event)"
              >
              <span>稼働なし</span>
            </label>
          </div>
        </div>
      </div>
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
.month-card {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: .35rem;
  padding: .26rem .42rem;
}
.month-title {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.half-rows {
  display: grid;
  gap: .14rem;
  min-width: 0;
}
.half-row {
  display: flex;
  align-items: center;
  gap: .25rem;
  white-space: nowrap;
  font-size: var(--text-2xs);
}
.half-tag {
  color: var(--muted);
  font-weight: 600;
}
.half-count {
  color: var(--accent-dark);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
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
.report-trigger-btn { margin-top: .25rem; }
</style>
