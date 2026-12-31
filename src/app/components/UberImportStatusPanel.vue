<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  generateUberPdfYearWeeks,
  type UberPdfWeekSlot,
  type UberWeeklyStatement,
} from '../../domain/uberPdf/index.ts'
import { calendarMonths, type CalendarMonth } from '../../util/periods.ts'
import { useActiveYearData } from '../composables/useActiveYearData.ts'
import { getServiceWorkflow, isUberWeekInactive } from '../storage/workflowStorage.ts'
import { useYearsStore } from '../stores/years.ts'

const props = defineProps<{
  year: number
}>()

const store = useYearsStore()
const { uberStatements } = useActiveYearData(() => props.year, () => 'uber')
const workflow = computed(() => getServiceWorkflow(store.workflowStates[props.year], 'uber'))
const statusMessage = ref('')
const selectedDetailMonth = ref<CalendarMonth | null>(null)

watch(
  () => props.year,
  () => {
    statusMessage.value = ''
    selectedDetailMonth.value = null
  },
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
    const hasWarn = weeks.some(w => Boolean(w.statement && !w.statement.allValidationsPassed))
    const allDone = weeks.every(w => Boolean(w.statement) || w.inactive)
    const status = allDone ? (importedCount > 0 ? 'imported' : 'inactive') : 'missing'
    const allInactive = importedCount === 0 && status === 'inactive'
    const isFullyImported = importedCount === weeks.length
    const isPartial = importedCount > 0 && importedCount < weeks.length
    return {
      month,
      weeks,
      importedCount,
      totalWeeks: weeks.length,
      hasWarn,
      status,
      allInactive,
      isFullyImported,
      isPartial,
    }
  })
})

const detailCard = computed(() => {
  if (selectedDetailMonth.value === null) return null
  const found = monthCards.value.find(c => c.month === selectedDetailMonth.value)
  return found && found.isPartial ? found : null
})

const hasMissingWeeks = computed(() =>
  monthCards.value.some(card => card.status === 'missing'),
)

function tileSubLabel(card: (typeof monthCards.value)[number]): string {
  if (card.importedCount === 0) {
    return card.allInactive ? '稼働なし' : '未取込'
  }
  if (card.isFullyImported) {
    return card.hasWarn ? '⚠ 要訂正' : `✅ ${card.importedCount}/${card.totalWeeks}週`
  }
  const arrow = selectedDetailMonth.value === card.month ? '▴' : '▾'
  if (card.status === 'imported') {
    return `${card.importedCount}/${card.totalWeeks}週・済 ${arrow}`
  }
  return `${card.importedCount}/${card.totalWeeks}週 ${arrow}`
}

function tileTitle(card: (typeof monthCards.value)[number]): string {
  if (card.importedCount === 0) {
    return card.allInactive
      ? `${card.month}月: 稼働なし（クリックで解除）`
      : `${card.month}月: 未取込（クリックで月まるごと「稼働なし」に設定）`
  }
  if (card.isPartial) {
    return `${card.month}月: クリックして週別の稼働なしを設定`
  }
  return `${card.month}月: 全${card.totalWeeks}週取り込み済み`
}

function onTileClick(card: (typeof monthCards.value)[number]): void {
  statusMessage.value = ''
  if (card.importedCount === 0) {
    if (selectedDetailMonth.value === card.month) {
      selectedDetailMonth.value = null
    }
    store.setMonthInactive(props.year, card.month, !card.allInactive, 'uber')
    return
  }
  if (card.isPartial) {
    selectedDetailMonth.value = selectedDetailMonth.value === card.month ? null : card.month
  }
}

function toggleWeekInactive(slot: UberPdfWeekSlot, event: Event): void {
  const checked = (event.target as HTMLInputElement).checked
  store.setUberWeekInactive(props.year, slot.weekStart, checked, slot.month)
}

function markMissingWeeksInactive(): void {
  store.markMissingPeriodsInactive(props.year, 'uber')
  statusMessage.value = '未取込の週をすべて「稼働なし」として記録しました。'
}
</script>

<template>
  <div class="status-panel">
    <div v-if="hasMissingWeeks" class="bulk-inactive-bar">
      <span class="bulk-inactive-note">0件の月はクリックで「稼働なし」に切替、一部取込月はクリックで週別を設定できます。</span>
      <button type="button" class="mini-button" @click="markMissingWeeksInactive">
        未取込の週をまとめて「稼働なし」にする
      </button>
    </div>

    <p v-if="statusMessage" class="import-msg ok" role="status">{{ statusMessage }}</p>

    <div class="compact-months-grid">
      <button
        v-for="card in monthCards"
        :key="card.month"
        type="button"
        class="compact-month-tile"
        :class="{
          'is-imported': card.status === 'imported' && !card.hasWarn,
          'is-partial': card.isPartial && card.status === 'missing' && !card.hasWarn,
          'is-warn': card.hasWarn,
          'is-inactive': card.allInactive,
          'is-selected': detailCard?.month === card.month,
        }"
        :disabled="card.isFullyImported"
        :title="tileTitle(card)"
        @click="onTileClick(card)"
      >
        <strong>{{ card.month }}月</strong>
        <small>{{ tileSubLabel(card) }}</small>
      </button>
    </div>

    <div v-if="detailCard" class="month-detail-drawer">
      <div class="month-detail-head">
        <strong>{{ detailCard.month }}月の週別状況（稼働しなかった週をチェック）</strong>
        <button type="button" class="tiny-button" @click="selectedDetailMonth = null">閉じる</button>
      </div>
      <div class="period-chips">
        <div
          v-for="row in detailCard.weeks"
          :key="row.slot.weekStart"
          class="period-chip"
          :class="{
            filled: Boolean(row.statement && row.statement.allValidationsPassed),
            warn: Boolean(row.statement && !row.statement.allValidationsPassed),
            inactive: row.inactive,
          }"
        >
          <span :title="`${row.slot.weekStart} 〜 ${row.slot.weekEnd}`">{{ row.slot.shortLabel }}</span>
          <span v-if="row.statement && row.statement.allValidationsPassed" aria-label="取込済">✅</span>
          <span v-else-if="row.statement" title="検算不一致（要訂正）">⚠</span>
          <label v-else class="inactive-check">
            <input
              type="checkbox"
              :checked="row.inactive"
              @change="toggleWeekInactive(row.slot, $event)"
            >
            <span>稼働なし</span>
          </label>
        </div>
      </div>
    </div>
  </div>
</template>
