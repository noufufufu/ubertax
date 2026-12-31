<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { monthOfCustomJournalEntry } from '../../../domain/customJournal/index.ts'
import { accounts as defaultAccounts } from '../../../domain/ledger/index.ts'
import {
  getExportFormat,
  type ExportFilePart,
  type ExportFormatDefinition,
  type ExportFormatId,
  type ExportResult,
} from '../../../export/index.ts'
import { formatMoney } from '../../../util/formatters.ts'
import { calendarMonths, formatPeriodRange } from '../../../util/periods.ts'
import { useUnsavedChangesGuard } from '../../composables/useUnsavedChangesGuard.ts'
import { useYearContext } from '../../composables/useYearContext.ts'
import {
  initialSoftwareExportSettings,
  initialYearExportSettings,
  type SoftwareExportSettings,
} from '../../storage/exportStorage.ts'
import { getMonthExportFreshness } from '../../storage/workflowStorage.ts'
import { getEnabledServices, getServiceTagsMap } from '../../storage/yearsStorage.ts'
import { downloadExportFile, executeSoftwareExport } from '../../workflow/exportRunner.ts'
import ExportPeriodSelector, { type ExportPeriodMode } from './ExportPeriodSelector.vue'
import ExportResultPanel from './ExportResultPanel.vue'
import SoftwareExportSettingsPanel from './SoftwareExportSettingsPanel.vue'

export interface ExportCompletedPayload {
  message: string
  encoding: ExportFormatDefinition['encoding']
  parts: readonly ExportFilePart[]
  hasWarnings: boolean
}

const props = withDefaults(defineProps<{
  year: number
  format: ExportFormatId
  embedded?: boolean
}>(), {
  embedded: false,
})

const emit = defineEmits<{
  exported: [payload: ExportCompletedPayload]
}>()

const { store, activeData, commonLedgerSettings, bankSettings, workflow } = useYearContext(() => props.year)

const periodMode = ref<ExportPeriodMode>('all')
const selectedMonths = ref<number[]>([...calendarMonths])
const includeCustomJournal = ref(true)
const yearExport = ref(initialYearExportSettings(store.ensureExportSettings(props.year)))
const settingsSavedMessage = ref('')
const exportResult = shallowRef<ExportResult | null>(null)
const exportedMessage = ref('')

function setPeriodMode(mode: ExportPeriodMode): void {
  periodMode.value = mode
  if (mode === 'all') {
    selectedMonths.value = [...calendarMonths]
  }
}

watch(
  () => [props.year, props.format],
  () => {
    yearExport.value = initialYearExportSettings(store.ensureExportSettings(props.year))
    settingsSavedMessage.value = ''
    exportResult.value = null
    exportedMessage.value = ''
  },
)

watch(
  selectedMonths,
  () => {
    exportResult.value = null
    exportedMessage.value = ''
  },
  { deep: true },
)

const selectedFormat = computed(() => getExportFormat(props.format))
const activeSettings = computed<SoftwareExportSettings>(() => yearExport.value.perFormat[props.format])
const isSettingsDirty = computed(() => {
  const saved = initialSoftwareExportSettings(
    props.format,
    store.ensureExportSettings(props.year).perFormat[props.format],
  )
  const current = initialSoftwareExportSettings(props.format, activeSettings.value)
  return JSON.stringify(current) !== JSON.stringify(saved)
})

useUnsavedChangesGuard(isSettingsDirty)
const enabledServices = computed(() => getEnabledServices(store.years, props.year))
const serviceTags = computed(() => getServiceTagsMap(store.years, props.year))
const intermediateAccountName = computed(
  () => commonLedgerSettings.value.accountNames.bankTransit?.trim() || defaultAccounts.bankTransit.name,
)
const rangeLabel = computed(() => formatPeriodRange(selectedMonths.value))

const allCustomEntries = computed(() => {
  const entries = activeData.value?.customJournalEntries ?? []
  const sheets = activeData.value?.customJournalSheets
  if (!sheets || sheets.length === 0) return entries
  const enabledSheetIds = new Set(sheets.filter(s => s.includeInExport).map(s => s.id))
  return entries.filter(e => enabledSheetIds.has(e.sheetId))
})
const customEntriesForPeriod = computed(() => {
  const monthSet = new Set(selectedMonths.value)
  return allCustomEntries.value.filter((entry) => {
    const m = monthOfCustomJournalEntry(entry)
    return m !== null && monthSet.has(m)
  })
})
const customEntriesTotalAmount = computed(() =>
  customEntriesForPeriod.value.reduce((sum, e) => sum + e.amount, 0),
)

watch(includeCustomJournal, () => {
  exportResult.value = null
  exportedMessage.value = ''
})

const allExportValid = computed(() => {
  if (!selectedMonths.value.length) return false
  return selectedMonths.value.every(m => getMonthExportFreshness(workflow.value, m).status === 'valid')
})

function persistSettings(showMessage = true): void {
  activeSettings.value.configured = true
  activeSettings.value.useSubAccounts = activeSettings.value.subAccountMode !== 'none'
  store.updateExportSettings(props.year, yearExport.value)
  exportResult.value = null
  exportedMessage.value = ''
  settingsSavedMessage.value = showMessage ? '書き出し設定を保存しました。' : ''
}

function exportAndDownload(): void {
  if (!activeData.value || !selectedMonths.value.length) {
    exportResult.value = null
    return
  }
  const result = executeSoftwareExport({
    year: props.year,
    months: selectedMonths.value,
    format: selectedFormat.value,
    entries: store.getCombinedExportEntries(props.year, selectedMonths.value),
    customEntries: includeCustomJournal.value ? customEntriesForPeriod.value : [],
    common: commonLedgerSettings.value,
    settings: activeSettings.value,
    serviceTags: serviceTags.value,
  })
  exportResult.value = result
  exportedMessage.value = ''

  if (result.issues.length > 0 || result.rows.length === 0 || result.parts.length === 0) {
    return
  }

  for (const part of result.parts) {
    downloadExportFile(part, result.encoding)
  }
  store.markMonthsExported(props.year, selectedMonths.value)
  const fileNote = result.parts.length > 1
    ? `${result.parts.length}ファイルに分割して作成`
    : `${result.parts[0].filename} を作成`
  const message = `${selectedFormat.value.label} 形式で ${rangeLabel.value}（${result.rows.length}行・${fileNote}）し、書き出し済みとして記録しました。`
  exportedMessage.value = message
  emit('exported', {
    message,
    encoding: result.encoding,
    parts: result.parts,
    hasWarnings: result.warnings.length > 0,
  })
}

function downloadSinglePart(part: ExportFilePart): void {
  const result = exportResult.value
  if (!result || result.issues.length > 0) return
  downloadExportFile(part, result.encoding)
}

function markExportedOnly(): void {
  if (!selectedMonths.value.length) return
  store.markMonthsExported(props.year, selectedMonths.value)
  exportedMessage.value = `${rangeLabel.value} を書き出し済みとして記録しました。`
}
</script>

<template>
  <div class="export-main-panel" :class="embedded ? 'export-embedded' : 'detail-panel'">
    <header v-if="!embedded" class="export-head">
      <div>
        <h2 class="panel-title">
          {{ selectedFormat.label }} 向け CSV 書き出し
        </h2>
        <p class="format-spec">
          <span>形式：{{ selectedFormat.formatDescription }}</span>
          <span>
            中間仕訳：{{
              bankSettings?.useIntermediateAccount
                ? `使用（${intermediateAccountName}）`
                : '使用しない'
            }}
          </span>
        </p>
      </div>
    </header>

    <ExportPeriodSelector
      :period-mode="periodMode"
      :selected-months="selectedMonths"
      :workflow="workflow"
      @update:period-mode="setPeriodMode"
      @update:selected-months="selectedMonths = $event"
    />

    <div v-if="allCustomEntries.length > 0" class="custom-merge-bar">
      <label class="custom-merge-check">
        <input v-model="includeCustomJournal" type="checkbox">
        <span>
          追加仕訳シート（有効シート計 {{ customEntriesForPeriod.length }} 件 / ¥{{ formatMoney(customEntriesTotalAmount) }}）を一緒に書き出す
        </span>
      </label>
      <RouterLink class="text-link spec-link" :to="{ name: 'custom-journal', params: { year } }">
        追加仕訳を編集 →
      </RouterLink>
    </div>
    <p v-else class="custom-merge-hint">
      ＋ 配達以外の経費や他社売上も一緒に CSV 変換したい場合は
      <RouterLink class="text-link inline-link" :to="{ name: 'custom-journal', params: { year } }">
        追加仕訳（CSV相乗り）
      </RouterLink>
      から相乗りできます →
    </p>

    <SoftwareExportSettingsPanel
      :format="format"
      :settings="activeSettings"
      :common-ledger-settings="commonLedgerSettings"
      :enabled-services="enabledServices"
      :service-tags="serviceTags"
      :saved-message="settingsSavedMessage"
      :is-dirty="isSettingsDirty"
      @save="persistSettings"
      @clear-saved-message="settingsSavedMessage = ''"
    />

    <ExportResultPanel
      :format="selectedFormat"
      :can-generate="Boolean(activeData && !activeData.loading)"
      :has-selected-months="selectedMonths.length > 0"
      :all-export-valid="allExportValid"
      :export-result="exportResult"
      :exported-message="exportedMessage"
      @export-and-download="exportAndDownload"
      @download-part="downloadSinglePart"
      @mark-exported-only="markExportedOnly"
    />
  </div>
</template>

<style scoped>
.export-main-panel { display: grid; gap: 1.05rem; }
.export-embedded {
  padding: 0;
  border: 0;
  background: transparent;
}
.export-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-start;
  gap: .5rem 1rem;
  padding-bottom: .85rem;
  border-bottom: 1px solid var(--line);
}
.format-spec {
  margin: .3rem 0 0;
  display: flex;
  flex-wrap: wrap;
  gap: .25rem .85rem;
  font-size: var(--text-xs);
  color: var(--muted);
}
.spec-link { min-height: auto; font-size: var(--text-xs); white-space: nowrap; }
.custom-merge-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .5rem 1rem;
  padding: .65rem .85rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--paper);
  font-size: var(--text-sm);
}
.custom-merge-check { display: flex; align-items: center; gap: .55rem; cursor: pointer; }
.custom-merge-check input { accent-color: var(--accent); inline-size: 1rem; block-size: 1rem; }
.custom-merge-hint {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--muted);
}
.inline-link { min-height: auto; font-size: inherit; }
</style>
