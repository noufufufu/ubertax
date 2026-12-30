import { defineStore } from 'pinia'
import { createYearCustomJournalActions } from './yearCustomJournal.ts'
import { createYearLedgerQueryActions } from './yearLedgerQueries.ts'
import { createYearLifecycleActions } from './yearLifecycle.ts'
import { createYearRecordActions } from './yearRecords.ts'
import { createYearSettingsActions } from './yearSettings.ts'
import { createYearStoreContext } from './yearState.ts'
import { createYearWorkflowActions } from './yearWorkflow.ts'

export type { ServiceDataState, ServiceLedger, YearDataState } from '../services/types.ts'

export const useYearsStore = defineStore('years', () => {
  const ctx = createYearStoreContext()

  return {
    years: ctx.years,
    workflowStates: ctx.workflowStates,
    exportSettings: ctx.exportSettings,
    yearData: ctx.yearData,
    ensureExportSettings: ctx.ensureExportSettings,
    ensureServiceSettings: ctx.ensureServiceSettings,
    ...createYearLifecycleActions(ctx),
    ...createYearRecordActions(ctx),
    ...createYearCustomJournalActions(ctx),
    ...createYearSettingsActions(ctx),
    ...createYearWorkflowActions(ctx),
    ...createYearLedgerQueryActions(ctx),
  }
})
