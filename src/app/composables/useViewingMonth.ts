import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { readViewingMonth, viewingPeriodLabel, type CalendarMonth } from '../../util/periods.ts'
import { loadLastViewingMonth, saveLastViewingMonth } from '../storage/viewingMonthStorage.ts'

export { loadLastViewingMonth, saveLastViewingMonth }

export function resolveViewingMonthParam(queryMonth: unknown): CalendarMonth | null {
  if (queryMonth === 'all') return null
  const parsed = readViewingMonth(queryMonth)
  if (parsed !== null) return parsed
  return loadLastViewingMonth()
}

export function useViewingMonth(month: MaybeRefOrGetter<CalendarMonth | null>) {
  const route = useRoute()
  const router = useRouter()

  const rangeLabel = computed(() => viewingPeriodLabel(toValue(month)))

  function selectMonth(nextMonth: CalendarMonth | null): void {
    saveLastViewingMonth(nextMonth)
    if (nextMonth === toValue(month)) return
    void router.push({
      name: route.name ?? undefined,
      params: route.params,
      query: { ...route.query, month: nextMonth === null ? 'all' : String(nextMonth) },
    })
  }

  return {
    rangeLabel,
    selectMonth,
  }
}
