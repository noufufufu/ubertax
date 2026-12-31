<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { DmcPaymentStatement } from '../../domain/dmc/index.ts'
import { pad2 } from '../../util/date.ts'
import { calendarMonths, type CalendarMonth } from '../../util/periods.ts'
import { useActiveYearData } from '../composables/useActiveYearData.ts'
import { getServiceWorkflow, isHalfPeriodInactive, type HalfPeriod } from '../storage/workflowStorage.ts'
import { useYearsStore } from '../stores/years.ts'

const props = defineProps<{
  year: number
}>()

const store = useYearsStore()
const { dmcStatements } = useActiveYearData(() => props.year, () => 'demaekan')
const workflow = computed(() => getServiceWorkflow(store.workflowStates[props.year], 'demaekan'))
const statusMessage = ref('')
const selectedDetailMonth = ref<CalendarMonth | null>(null)

watch(
  () => props.year,
  () => {
    statusMessage.value = ''
    selectedDetailMonth.value = null
  },
)

const existingByKey = computed(() => {
  const map = new Map<string, DmcPaymentStatement>()
  for (const s of dmcStatements.value) {
    if (s.period?.periodKey) map.set(s.period.periodKey, s)
  }
  return map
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
    const isZero = !early && !late
    const isBothImported = Boolean(early && late)
    const isPartial = Boolean(early) !== Boolean(late)
    const hasWarn = Boolean((early && !early.allValidationsPassed) || (late && !late.allValidationsPassed))
    return {
      month,
      early,
      late,
      earlyInactive,
      lateInactive,
      status,
      isZero,
      isBothImported,
      isPartial,
      allInactive: isZero && status === 'inactive',
      hasWarn,
    }
  }),
)

const detailCard = computed(() => {
  if (selectedDetailMonth.value === null) return null
  const found = monthCards.value.find(c => c.month === selectedDetailMonth.value)
  return found && found.isPartial ? found : null
})

const hasMissingHalves = computed(() =>
  monthCards.value.some(card => card.status === 'missing'),
)

function tileSubLabel(card: (typeof monthCards.value)[number]): string {
  if (card.isZero) {
    return card.allInactive ? '稼働なし' : '未取込'
  }
  if (card.isBothImported) {
    return card.hasWarn ? '⚠ 要確認' : '✅ 前後済'
  }
  const arrow = selectedDetailMonth.value === card.month ? '▴' : '▾'
  if (card.status === 'imported') {
    return `1/2・済 ${arrow}`
  }
  return card.early ? `前半のみ ${arrow}` : `後半のみ ${arrow}`
}

function tileTitle(card: (typeof monthCards.value)[number]): string {
  if (card.isZero) {
    return card.allInactive
      ? `${card.month}月: 稼働なし（クリックで解除）`
      : `${card.month}月: 未取込（クリックで月まるごと「稼働なし」に設定）`
  }
  if (card.isPartial) {
    return `${card.month}月: クリックして前半・後半の稼働なしを設定`
  }
  return `${card.month}月: 前半・後半とも取り込み済み`
}

function onTileClick(card: (typeof monthCards.value)[number]): void {
  statusMessage.value = ''
  if (card.isZero) {
    if (selectedDetailMonth.value === card.month) {
      selectedDetailMonth.value = null
    }
    store.setMonthInactive(props.year, card.month, !card.allInactive, 'demaekan')
    return
  }
  if (card.isPartial) {
    selectedDetailMonth.value = selectedDetailMonth.value === card.month ? null : card.month
  }
}

function toggleHalfInactive(month: number, half: HalfPeriod, event: Event): void {
  const checked = (event.target as HTMLInputElement).checked
  store.setHalfPeriodInactive(props.year, month, half, checked, 'demaekan')
}

function markMissingHalvesInactive(): void {
  store.markMissingPeriodsInactive(props.year, 'demaekan')
  statusMessage.value = '未取込の半月をすべて「稼働なし」として記録しました。'
}
</script>

<template>
  <div class="status-panel">
    <div v-if="hasMissingHalves" class="bulk-inactive-bar">
      <span class="bulk-inactive-note">0件の月はクリックで「稼働なし」に切替、片側のみ取込月はクリックで前半・後半を設定できます。</span>
      <button type="button" class="mini-button" @click="markMissingHalvesInactive">
        未取込の半月をまとめて「稼働なし」にする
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
        :disabled="card.isBothImported"
        :title="tileTitle(card)"
        @click="onTileClick(card)"
      >
        <strong>{{ card.month }}月</strong>
        <small>{{ tileSubLabel(card) }}</small>
      </button>
    </div>

    <div v-if="detailCard" class="month-detail-drawer">
      <div class="month-detail-head">
        <strong>{{ detailCard.month }}月の半月別状況（稼働しなかった期間をチェック）</strong>
        <button type="button" class="tiny-button" @click="selectedDetailMonth = null">閉じる</button>
      </div>
      <div class="period-chips">
        <div
          class="period-chip"
          :class="{
            filled: Boolean(detailCard.early),
            inactive: !detailCard.early && detailCard.earlyInactive,
          }"
        >
          <span>前半</span>
          <span v-if="detailCard.early">✅ {{ detailCard.early.deliveries.length }}件</span>
          <label v-else class="inactive-check">
            <input
              type="checkbox"
              :checked="detailCard.earlyInactive"
              @change="toggleHalfInactive(detailCard.month, 'early', $event)"
            >
            <span>稼働なし</span>
          </label>
        </div>

        <div
          class="period-chip"
          :class="{
            filled: Boolean(detailCard.late),
            inactive: !detailCard.late && detailCard.lateInactive,
          }"
        >
          <span>後半</span>
          <span v-if="detailCard.late">✅ {{ detailCard.late.deliveries.length }}件</span>
          <label v-else class="inactive-check">
            <input
              type="checkbox"
              :checked="detailCard.lateInactive"
              @change="toggleHalfInactive(detailCard.month, 'late', $event)"
            >
            <span>稼働なし</span>
          </label>
        </div>
      </div>
    </div>
  </div>
</template>
