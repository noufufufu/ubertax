import { ref, toValue, watch, type MaybeRefOrGetter } from 'vue'

export function useImportDrawer(options: {
  year: MaybeRefOrGetter<number>
  openImport: MaybeRefOrGetter<boolean>
  loading: MaybeRefOrGetter<boolean>
  itemCount: MaybeRefOrGetter<number>
}) {
  const importOpen = ref(toValue(options.openImport))
  const userToggledImport = ref(false)

  watch(
    () => toValue(options.year),
    () => {
      userToggledImport.value = false
      importOpen.value = toValue(options.openImport)
    },
  )

  watch(
    () => toValue(options.openImport),
    (open) => {
      if (open) importOpen.value = true
    },
  )

  watch(
    [() => toValue(options.loading), () => toValue(options.itemCount)],
    ([isLoading, count]) => {
      if (isLoading || userToggledImport.value) return
      importOpen.value = toValue(options.openImport) || count === 0
    },
    { immediate: true },
  )

  function toggleImportPanel(): void {
    userToggledImport.value = true
    importOpen.value = !importOpen.value
  }

  function openImportPanel(): void {
    userToggledImport.value = true
    importOpen.value = true
  }

  return {
    importOpen,
    toggleImportPanel,
    openImportPanel,
  }
}
