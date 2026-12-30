import { reactive, shallowRef, type ShallowRef } from 'vue'
import type { OpeningBalancesInput } from '../../domain/ledger/index.ts'
import {
  createDefaultCustomSheet,
  type CustomJournalEntry,
  type CustomJournalSheet,
} from '../../domain/customJournal/index.ts'
import type { DmcPaymentStatement } from '../../domain/dmc/index.ts'
import type { RocketNowStatement } from '../../domain/rocketnow/index.ts'
import type { UberWeeklyStatement } from '../../domain/uberPdf/index.ts'
import {
  defaultServiceId,
  type ServiceId,
} from '../services.ts'
import {
  buildDmcServiceData,
  buildRocketNowServiceData,
  buildUberServiceData,
  collectAllBankEvents,
  type ServiceBuildContext,
  type ServiceDataState,
  type YearDataPatch,
  type YearDataState,
} from '../services/index.ts'
import {
  initialYearExportSettings,
  loadExportSettings,
  type ExportSettingsByYear,
  type YearExportSettings,
} from '../storage/exportStorage.ts'
import {
  initialServiceWorkflowState,
  initialYearWorkflowState,
  loadWorkflowStates,
  nextWorkflowTimestamp,
  saveWorkflowStates,
  type ServiceWorkflowState,
  type WorkflowStatesByYear,
  type YearWorkflowState,
} from '../storage/workflowStorage.ts'
import {
  getCommonLedgerSettings,
  getEnabledServices,
  getServiceSettings,
  initialBankSettings,
  initialServiceYearSettings,
  loadYears,
  type ServiceYearSettings,
  type YearsState,
} from '../storage/yearsStorage.ts'

export interface YearStoreContext {
  years: YearsState
  workflowStates: WorkflowStatesByYear
  exportSettings: ExportSettingsByYear
  yearData: ShallowRef<YearDataState>
  ensureExportSettings(year: number): YearExportSettings
  ensureWorkflow(year: number): YearWorkflowState
  ensureServiceWorkflow(year: number, serviceId?: ServiceId): ServiceWorkflowState
  ensureServiceSettings(year: number, serviceId?: ServiceId): ServiceYearSettings
  buildYearData(
    year: number,
    uberStatements: UberWeeklyStatement[],
    uberPdfLastModified: number,
    dmcStatements: DmcPaymentStatement[],
    dmcLastModified: number,
    rocketNowStatements: RocketNowStatement[],
    rocketNowLastModified: number,
    customJournalSheets?: CustomJournalSheet[],
    customJournalEntries?: CustomJournalEntry[],
    customJournalLastModified?: number,
  ): YearDataState
  rebuildYearDataPatch(year: number, patch?: YearDataPatch, preserveSnapshotFlags?: boolean): void
  rebuildLoadedLedgers(year: number): void
  maxWorkflowTimestamp(wf: YearWorkflowState): number
  touchWorkflow(year: number, mutate: (wf: YearWorkflowState, ts: number) => void): void
  pruneBankReconciliations(wf: YearWorkflowState, serviceId: ServiceId, remainingKeys: ReadonlySet<string>): void
}

export function createYearStoreContext(): YearStoreContext {
  const years = reactive<YearsState>(loadYears())
  const workflowStates = reactive<WorkflowStatesByYear>(loadWorkflowStates())
  const exportSettings = reactive<ExportSettingsByYear>(loadExportSettings())
  const yearData = shallowRef<YearDataState>({
    year: null,
    services: {},
    bankEvents: [],
    loading: false,
    loadFailed: false,
  })

  function ensureExportSettings(year: number): YearExportSettings {
    if (!exportSettings[year]) {
      exportSettings[year] = initialYearExportSettings()
    }
    return exportSettings[year]
  }

  function ensureWorkflow(year: number): YearWorkflowState {
    if (!workflowStates[year]) {
      workflowStates[year] = initialYearWorkflowState()
    }
    return workflowStates[year]
  }

  function ensureServiceWorkflow(year: number, serviceId: ServiceId = defaultServiceId): ServiceWorkflowState {
    const wf = ensureWorkflow(year)
    if (!wf.services[serviceId]) {
      wf.services[serviceId] = initialServiceWorkflowState()
    }
    return wf.services[serviceId]!
  }

  function ensureServiceSettings(year: number, serviceId: ServiceId = defaultServiceId): ServiceYearSettings {
    if (!years.serviceSettings[year]) {
      years.serviceSettings[year] = {}
    }
    if (!years.serviceSettings[year][serviceId]) {
      years.serviceSettings[year][serviceId] = initialServiceYearSettings(undefined, { serviceId })
    }
    return years.serviceSettings[year][serviceId]!
  }

  function resolveOpeningBalances(year: number, serviceId: ServiceId): OpeningBalancesInput {
    const { openingSettings } = getServiceSettings(years, year, serviceId)
    if (openingSettings.mode !== 'manual') return {}
    return {
      receivable: openingSettings.receivable,
      advance: openingSettings.advance,
      depositsHeld: openingSettings.depositsHeld,
    }
  }

  function makeBuildContext(year: number, serviceId: ServiceId): ServiceBuildContext {
    return {
      year,
      commonSettings: getCommonLedgerSettings(years, year),
      serviceSettings: getServiceSettings(years, year, serviceId),
      openingBalances: resolveOpeningBalances(year, serviceId),
      useIntermediateAccount: initialBankSettings(years.bankSettings[year]).useIntermediateAccount,
    }
  }

  function buildYearData(
    year: number,
    uberStatements: UberWeeklyStatement[],
    uberPdfLastModified: number,
    dmcStatements: DmcPaymentStatement[],
    dmcLastModified: number,
    rocketNowStatements: RocketNowStatement[],
    rocketNowLastModified: number,
    customJournalSheets: CustomJournalSheet[] = [createDefaultCustomSheet()],
    customJournalEntries: CustomJournalEntry[] = [],
    customJournalLastModified = 0,
  ): YearDataState {
    const enabled = getEnabledServices(years, year)
    const uberData = buildUberServiceData(
      makeBuildContext(year, 'uber'),
      uberStatements,
      uberPdfLastModified,
    )
    const dmcData = buildDmcServiceData(makeBuildContext(year, 'demaekan'), dmcStatements, dmcLastModified)
    const rocketNowData = buildRocketNowServiceData(
      makeBuildContext(year, 'rocketnow'),
      rocketNowStatements,
      rocketNowLastModified,
    )

    const servicesMap: Partial<Record<ServiceId, ServiceDataState>> = {
      uber: uberData,
      demaekan: dmcData,
      rocketnow: rocketNowData,
    }
    return {
      year,
      services: servicesMap,
      bankEvents: collectAllBankEvents(servicesMap, enabled),
      customJournalSheets,
      customJournalEntries,
      customJournalLastModified,
      loading: false,
      loadFailed: false,
    }
  }

  function rebuildYearDataPatch(year: number, patch: YearDataPatch = {}, preserveSnapshotFlags = false): void {
    const snapshot = yearData.value
    if (snapshot.year !== year || snapshot.loading || snapshot.loadFailed) return
    const uber = snapshot.services.uber
    const dmc = snapshot.services.demaekan
    const rocketnow = snapshot.services.rocketnow
    if (!uber && Object.keys(patch).length === 0) return

    const next = buildYearData(
      year,
      patch.uberStatements ?? uber?.uberStatements ?? [],
      patch.uberPdfLastModified ?? uber?.lastModified ?? 0,
      patch.dmcStatements ?? dmc?.dmcStatements ?? [],
      patch.dmcLastModified ?? dmc?.lastModified ?? 0,
      patch.rocketNowStatements ?? rocketnow?.rocketNowStatements ?? [],
      patch.rocketNowLastModified ?? rocketnow?.lastModified ?? 0,
      patch.customJournalSheets ?? snapshot.customJournalSheets ?? [createDefaultCustomSheet()],
      patch.customJournalEntries ?? snapshot.customJournalEntries ?? [],
      patch.customJournalLastModified ?? snapshot.customJournalLastModified ?? 0,
    )
    yearData.value = preserveSnapshotFlags ? { ...snapshot, ...next } : next
  }

  function rebuildLoadedLedgers(year: number): void {
    rebuildYearDataPatch(year, {}, true)
  }

  function maxWorkflowTimestamp(wf: YearWorkflowState): number {
    let max = Math.max(wf.exportSettingsUpdatedAt, ...Object.values(wf.exportedAt))
    for (const s of Object.values(wf.services)) {
      if (!s) continue
      max = Math.max(
        max,
        s.settingsUpdatedAt,
        ...Object.values(s.recordsUpdatedAt),
        ...Object.values(s.ledgerCheckedAt),
      )
    }
    return max
  }

  function touchWorkflow(year: number, mutate: (wf: YearWorkflowState, ts: number) => void): void {
    const wf = ensureWorkflow(year)
    const ts = nextWorkflowTimestamp(maxWorkflowTimestamp(wf))
    mutate(wf, ts)
    saveWorkflowStates(workflowStates)
  }

  function pruneBankReconciliations(wf: YearWorkflowState, serviceId: ServiceId, remainingKeys: ReadonlySet<string>): void {
    const prefix = `${serviceId}:`
    for (const key of Object.keys(wf.bankReconciliations)) {
      if (key.startsWith(prefix) && !remainingKeys.has(key)) {
        delete wf.bankReconciliations[key]
      }
    }
  }

  return {
    years,
    workflowStates,
    exportSettings,
    yearData,
    ensureExportSettings,
    ensureWorkflow,
    ensureServiceWorkflow,
    ensureServiceSettings,
    buildYearData,
    rebuildYearDataPatch,
    rebuildLoadedLedgers,
    maxWorkflowTimestamp,
    touchWorkflow,
    pruneBankReconciliations,
  }
}
