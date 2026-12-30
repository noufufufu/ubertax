<script setup lang="ts">
import { computed, ref } from 'vue'
import { calendarMonths, formatPeriodRange } from '../../../util/periods.ts'
import { useDragRangeSelection } from '../../composables/useDragRangeSelection.ts'
import { getMonthExportFreshness, type YearWorkflowState } from '../../storage/workflowStorage.ts'
import { formatShortDate, summarizeExportHistory } from '../../workflow/summary.ts'
import HistorySummaryBar, { type HistoryChipItem } from '../HistorySummaryBar.vue'
import SegmentedTabs, { type SegmentedTabOption } from '../SegmentedTabs.vue'

export type ExportPeriodMode = 'all' | 'custom'

const props = defineProps<{
  periodMode: ExportPeriodMode
  selectedMonths: number[]
  workflow: YearWorkflowState | undefined
}>()

const emit = defineEmits<{
  'update:periodMode': [mode: ExportPeriodMode]
  'update:selectedMonths': [months: number[]]
}>()

const periodModeOptions: readonly SegmentedTabOption<ExportPeriodMode>[] = [
  { value: 'all', label: '年度全体（1〜12月）' },
  { value: 'custom', label: '月を指定' },
]

const monthsModel = computed({
  get: () => props.selectedMonths,
  set: (val: number[]) => emit('update:selectedMonths', val),
})

const disabledDrag = ref(false)
const { toggleItem, startDrag, updateDrag, endDrag } = useDragRangeSelection(monthsModel, disabledDrag)

const rangeLabel = computed(() => formatPeriodRange(props.selectedMonths))

const selectedExportStats = computed(() => {
  let valid = 0
  let stale = 0
  for (const m of props.selectedMonths) {
    const f = getMonthExportFreshness(props.workflow, m)
    if (f.status === 'valid') valid += 1
    else if (f.status === 'stale') stale += 1
  }
  return { valid, stale, total: props.selectedMonths.length }
})

const allExportValid = computed(() =>
  selectedExportStats.value.total > 0 && selectedExportStats.value.valid === selectedExportStats.value.total,
)

interface MonthBadgeInfo {
  kind: 'none' | 'valid' | 'stale'
  text: string
  title?: string
}

const monthBadges = computed<Record<number, MonthBadgeInfo>>(() => {
  const result: Record<number, MonthBadgeInfo> = {}
  for (const month of calendarMonths) {
    const f = getMonthExportFreshness(props.workflow, month)
    if (f.status === 'none' || f.exportedAt === null) {
      result[month] = { kind: 'none', text: '' }
      continue
    }
    const exportedLabel = formatShortDate(f.exportedAt)
    if (f.status === 'valid') {
      result[month] = {
        kind: 'valid',
        text: `${exportedLabel}済`,
        title: `${exportedLabel} に書き出し済み（最新）`,
      }
      continue
    }
    const updatedLabel = f.upstreamUpdatedAt > 0 ? formatShortDate(f.upstreamUpdatedAt) : null
    result[month] = {
      kind: 'stale',
      text: updatedLabel ? `${updatedLabel}更新` : '更新あり',
      title: `${exportedLabel} に書き出し後、データまたは設定が更新されました`,
    }
  }
  return result
})

const historyItems = computed<HistoryChipItem[]>(() =>
  summarizeExportHistory(props.workflow).map(item => ({
    key: item.dateKey,
    dateLabel: item.dateLabel,
    text: item.rangeLabel,
    warnText: item.staleMonths.length ? `（${item.staleRangeLabel}更新あり）` : undefined,
    isStale: item.staleMonths.length > 0,
  })),
)

function selectAllMonths(): void {
  emit('update:selectedMonths', [...calendarMonths])
}
</script>

<template>
  <section class="export-section" aria-labelledby="period-heading">
    <div class="section-row">
      <h3 id="period-heading" class="section-label">対象期間</h3>
      <SegmentedTabs
        :model-value="periodMode"
        :options="periodModeOptions"
        label="書き出し対象期間の指定方法"
        @update:model-value="emit('update:periodMode', $event)"
      />
      <span class="selection-summary">
        選択中：<strong>{{ rangeLabel }}</strong>
      </span>
      <span v-if="allExportValid" class="status-pill ok">書き出し済</span>
      <span v-else-if="selectedExportStats.stale > 0" class="status-pill pending">
        データ更新あり {{ selectedExportStats.stale }}ヶ月
      </span>
      <span v-else-if="selectedExportStats.valid > 0" class="status-pill muted">
        一部書き出し済 {{ selectedExportStats.valid }}/{{ selectedExportStats.total }}ヶ月
      </span>
    </div>

    <div v-if="periodMode === 'custom'" class="custom-months-box">
      <div class="custom-months-head">
        <span class="period-help">月をクリック（またはドラッグ）で選択・解除できます。</span>
        <button class="mini-button" type="button" @click="selectAllMonths">1〜12月を全選択</button>
      </div>
      <ul
        class="month-chip-grid"
        @pointerdown="startDrag"
        @pointermove="updateDrag"
        @pointerup="endDrag"
        @pointercancel="endDrag"
        @lostpointercapture="endDrag"
      >
        <li v-for="month in calendarMonths" :key="month">
          <button
            class="month-chip"
            type="button"
            :data-period="month"
            :aria-pressed="selectedMonths.includes(month)"
            @click="toggleItem(month, $event)"
          >
            <span>{{ month }}月</span>
            <span
              v-if="monthBadges[month]?.kind !== 'none'"
              :class="monthBadges[month].kind === 'valid' ? 'chip-exported' : 'chip-stale'"
              :title="monthBadges[month].title"
            >
              {{ monthBadges[month].text }}
            </span>
          </button>
        </li>
      </ul>
    </div>

    <HistorySummaryBar label="履歴" :items="historyItems" />
  </section>
</template>

<style scoped>
.export-section { display: grid; gap: .7rem; }
.section-row { display: flex; flex-wrap: wrap; align-items: center; gap: .55rem .85rem; }
.section-label { margin: 0; font-size: var(--text-base); font-weight: 700; color: var(--ink); }
.selection-summary { font-size: var(--text-base); color: var(--muted); }
.selection-summary strong { color: var(--ink); }
.custom-months-box {
  display: grid;
  gap: .55rem;
  padding: .7rem .8rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--surface-subtle);
}
.custom-months-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: .4rem;
}
.period-help { font-size: var(--text-xs); color: var(--muted); }
.month-chip-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(6.2rem, 1fr));
  gap: .35rem;
  margin: 0;
  padding: 0;
  list-style: none;
  user-select: none;
}
.month-chip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: .3rem;
  width: 100%;
  min-height: 1.95rem;
  border: 1px solid var(--control-border);
  border-radius: var(--radius-pill);
  padding: .2rem .65rem;
  background: var(--paper);
  color: inherit;
  font-size: var(--text-base);
  cursor: pointer;
}
.month-chip[aria-pressed="true"] {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent-dark);
  font-weight: 700;
}
.chip-exported { font-size: var(--text-2xs); color: var(--accent-dark); font-weight: 600; font-variant-numeric: tabular-nums; }
.chip-stale { font-size: var(--text-2xs); color: var(--warning-text); font-weight: 600; font-variant-numeric: tabular-nums; }
</style>
