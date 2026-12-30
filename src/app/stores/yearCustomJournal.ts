import type { CustomJournalEntry, CustomJournalSheet } from '../../domain/customJournal/index.ts'
import {
  saveCustomJournalEntries as persistCustomJournalEntries,
  type LoadedCustomJournalData,
} from '../storage/customJournalStorage.ts'
import type { YearStoreContext } from './yearState.ts'

export function createYearCustomJournalActions(ctx: YearStoreContext) {
  const { yearData, rebuildYearDataPatch } = ctx

  function saveCustomJournalEntries(
    year: number,
    entries: readonly CustomJournalEntry[],
    sheets?: readonly CustomJournalSheet[],
  ): LoadedCustomJournalData {
    const saved = persistCustomJournalEntries(year, entries, sheets)
    if (yearData.value.year === year && !yearData.value.loading && !yearData.value.loadFailed) {
      rebuildYearDataPatch(year, {
        customJournalSheets: saved.sheets,
        customJournalEntries: saved.entries,
        customJournalLastModified: saved.lastModified,
      })
    }
    return saved
  }

  return {
    saveCustomJournalEntries,
  }
}
