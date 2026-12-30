import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { services, type ServiceId } from '../services.ts'
import {
  getCommonLedgerSettings,
  getEnabledServices,
  getServiceSettings,
  initialBankSettings,
} from '../storage/yearsStorage.ts'
import { useYearsStore } from '../stores/years.ts'
import { buildYearSuiteChecklist } from '../workflow/summary.ts'
import { useActiveYearData } from './useActiveYearData.ts'

/**
 * 指定年度の設定・有効サービス・ワークフロー・進捗サマリを一括で提供するコンポーザブル。
 */
export function useYearContext(year: MaybeRefOrGetter<number>) {
  const store = useYearsStore()
  const yearRef = computed(() => toValue(year))
  const { activeData, loading, loadFailed, bankEvents } = useActiveYearData(yearRef)

  const enabledServiceIds = computed<ServiceId[]>(() => getEnabledServices(store.years, yearRef.value))
  const visibleServices = computed(() =>
    services.filter(svc => enabledServiceIds.value.includes(svc.id)),
  )
  const uberSettings = computed(() => getServiceSettings(store.years, yearRef.value, 'uber'))
  const uberBoundaryMode = computed(() => uberSettings.value.uberPdfYearBoundaryMode ?? 'split')
  const commonLedgerSettings = computed(() => getCommonLedgerSettings(store.years, yearRef.value))
  const bankSettings = computed(() => initialBankSettings(store.years.bankSettings[yearRef.value]))
  const workflow = computed(() => store.workflowStates[yearRef.value])

  const suiteSummary = computed(() =>
    buildYearSuiteChecklist(
      yearRef.value,
      activeData.value?.services ?? {},
      bankEvents.value,
      workflow.value,
      enabledServiceIds.value,
    ),
  )

  return {
    store,
    year: yearRef,
    activeData,
    loading,
    loadFailed,
    bankEvents,
    enabledServiceIds,
    visibleServices,
    uberBoundaryMode,
    commonLedgerSettings,
    bankSettings,
    workflow,
    suiteSummary,
  }
}
