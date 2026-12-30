import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ChartOfAccounts, type LedgerAccountsMap } from '../../domain/ledger/index.ts'
import { calendarMonths, type CalendarMonth } from '../../util/periods.ts'
import type { SegmentedTabOption } from '../components/SegmentedTabs.vue'
import type { ServiceId } from '../services.ts'
import type { ServiceLedger } from '../stores/years.ts'
import { useViewingMonth } from './useViewingMonth.ts'
import { useYearContext } from './useYearContext.ts'

export function useLedgerViewContext(options: {
  year: MaybeRefOrGetter<number>
  month: MaybeRefOrGetter<CalendarMonth | null>
  serviceFilter: MaybeRefOrGetter<ServiceId | 'all'>
}) {
  const route = useRoute()
  const router = useRouter()
  const {
    store,
    year,
    activeData,
    loadFailed,
    enabledServiceIds,
    visibleServices,
    commonLedgerSettings,
    workflow,
  } = useYearContext(options.year)
  const { rangeLabel: monthLabel, selectMonth } = useViewingMonth(options.month)

  const effectiveFilter = computed<ServiceId | 'all'>(() => {
    const filter = toValue(options.serviceFilter)
    if (filter !== 'all' && enabledServiceIds.value.includes(filter)) {
      return filter
    }
    if (enabledServiceIds.value.length === 1) {
      return enabledServiceIds.value[0]
    }
    return 'all'
  })

  const serviceFilterOptions = computed<SegmentedTabOption<ServiceId | 'all'>[]>(() => [
    { value: 'all', label: 'すべて' },
    ...visibleServices.value.map(svc => ({ value: svc.id, label: svc.shortLabel })),
  ])

  function selectServiceFilter(next: ServiceId | 'all'): void {
    const query = { ...route.query }
    if (next === 'all') delete query.service
    else query.service = next
    void router.replace({ name: 'ledger', params: { year: year.value }, query })
  }

  const targetServiceIds = computed<ServiceId[]>(() =>
    effectiveFilter.value === 'all' ? enabledServiceIds.value : [effectiveFilter.value],
  )

  const activeBooks = computed<{ serviceId: ServiceId; book: ServiceLedger }[]>(() => {
    const data = activeData.value
    if (!data || data.loading) return []
    const list: { serviceId: ServiceId; book: ServiceLedger }[] = []
    for (const sid of targetServiceIds.value) {
      const b = data.services[sid]?.ledger
      if (b) list.push({ serviceId: sid, book: b })
    }
    return list
  })

  const singleBook = computed<ServiceLedger | null>(() =>
    activeBooks.value.length === 1 ? activeBooks.value[0].book : null,
  )

  const chart = computed<ChartOfAccounts>(() => {
    if (singleBook.value) return singleBook.value.chart
    return new ChartOfAccounts(commonLedgerSettings.value.accountNames)
  })
  const accounts = computed<LedgerAccountsMap>(() => chart.value.accounts)

  const selectedMonths = computed<readonly CalendarMonth[]>(() => {
    const m = toValue(options.month)
    return m === null ? calendarMonths : [m]
  })

  return {
    store,
    route,
    year,
    activeData,
    loadFailed,
    monthLabel,
    selectMonth,
    visibleServices,
    effectiveFilter,
    serviceFilterOptions,
    selectServiceFilter,
    targetServiceIds,
    activeBooks,
    singleBook,
    chart,
    accounts,
    selectedMonths,
    workflow,
  }
}
