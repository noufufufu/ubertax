import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { defaultServiceId, type ServiceId } from '../services.ts'
import { useYearsStore } from '../stores/years.ts'

export function useActiveYearData(
  year: MaybeRefOrGetter<number>,
  serviceId: MaybeRefOrGetter<ServiceId> = defaultServiceId,
) {
  const store = useYearsStore()

  const activeData = computed(() => {
    const current = store.yearData
    return current.year === toValue(year) ? current : null
  })
  const serviceData = computed(() => activeData.value?.services[toValue(serviceId)] ?? null)
  const loading = computed(() => !activeData.value || activeData.value.loading)
  const loadFailed = computed(() => Boolean(activeData.value?.loadFailed))
  const uberStatements = computed(() => serviceData.value?.uberStatements ?? [])
  const dmcStatements = computed(() => serviceData.value?.dmcStatements ?? [])
  const rocketNowStatements = computed(() => serviceData.value?.rocketNowStatements ?? [])
  const ledger = computed(() => serviceData.value?.ledger)
  const bankEvents = computed(() => activeData.value?.bankEvents ?? [])

  return {
    activeData,
    serviceData,
    loading,
    loadFailed,
    uberStatements,
    dmcStatements,
    rocketNowStatements,
    ledger,
    bankEvents,
  }
}
