import { initialCommonLedgerSettings } from '../../domain/ledger/index.ts'
import type { UberPdfYearBoundaryMode } from '../../domain/uberPdf/index.ts'
import { serviceIds, type ServiceId } from '../services.ts'
import { STORAGE_NAMESPACE } from '../storage/appStorage.ts'
import { deleteCustomJournalYearEntries, loadCustomJournalEntries } from '../storage/customJournalStorage.ts'
import { deleteDmcYearStatements, loadDmcStatements } from '../storage/dmcStorage.ts'
import { initialYearExportSettings, loadExportSettings, saveExportSettings } from '../storage/exportStorage.ts'
import { deleteRocketNowYearStatements, loadRocketNowStatements } from '../storage/rocketNowStorage.ts'
import { deleteUberPdfYearStatements, loadUberPdfStatements } from '../storage/uberPdfStorage.ts'
import { initialYearWorkflowState, loadWorkflowStates, saveWorkflowStates } from '../storage/workflowStorage.ts'
import {
  initialBankSettings,
  initialEnabledServices,
  initialServiceYearSettings,
  loadYears,
  saveYears,
} from '../storage/yearsStorage.ts'
import type { YearStoreContext } from './yearState.ts'

export const MIN_VALID_YEAR = 2000
export const MAX_VALID_YEAR = 2099

export function validateNewYear(year: number, existingYears: readonly number[]): string | null {
  if (!Number.isInteger(year) || year < MIN_VALID_YEAR || year > MAX_VALID_YEAR) {
    return `${MIN_VALID_YEAR}〜${MAX_VALID_YEAR} の西暦を入力してください。`
  }
  if (existingYears.includes(year)) {
    return `${year}年度は作成済みです。`
  }
  return null
}

function syncRecordMap<T>(target: Record<number, T>, saved: Record<number, T>): void {
  for (const key of Object.keys(target)) {
    const y = Number(key)
    if (!saved[y]) delete target[y]
  }
  Object.assign(target, saved)
}

export function createYearLifecycleActions(ctx: YearStoreContext) {
  const { years, workflowStates, exportSettings, yearData, buildYearData, rebuildLoadedLedgers } = ctx

  async function selectYear(year: number): Promise<void> {
    if (years.selected !== year) {
      years.selected = year
      saveYears(years)
    }
    if (yearData.value.year === year && !yearData.value.loadFailed) return

    try {
      const uberPdf = loadUberPdfStatements(year)
      const dmc = loadDmcStatements(year)
      const rocketnow = loadRocketNowStatements(year)
      const customJournal = loadCustomJournalEntries(year)
      yearData.value = buildYearData(
        year,
        uberPdf.statements,
        uberPdf.lastModified,
        dmc.statements,
        dmc.lastModified,
        rocketnow.statements,
        rocketnow.lastModified,
        customJournal.sheets,
        customJournal.entries,
        customJournal.lastModified,
      )
    } catch {
      yearData.value = { year, services: {}, bankEvents: [], loading: false, loadFailed: true }
    }
  }

  async function createYear(
    year: number,
    sourceYear: number | null,
    selectedServices?: readonly ServiceId[],
    uberPdfYearBoundaryMode?: UberPdfYearBoundaryMode,
  ): Promise<void> {
    if (!Number.isInteger(year) || year < MIN_VALID_YEAR || year > MAX_VALID_YEAR) {
      throw new RangeError(`${MIN_VALID_YEAR}〜${MAX_VALID_YEAR} の西暦を指定してください。`)
    }
    if (sourceYear !== null && (!years.list.includes(sourceYear) || sourceYear >= year)) {
      throw new RangeError('引継ぎ元には作成する年度より前の年度を指定してください。')
    }

    years.list = [...years.list, year].sort((a, b) => b - a)
    years.enabledServices[year] = selectedServices !== undefined
      ? initialEnabledServices(selectedServices)
      : initialEnabledServices(sourceYear !== null ? years.enabledServices[sourceYear] : undefined)
    years.commonLedgerSettings[year] = initialCommonLedgerSettings(
      sourceYear !== null ? years.commonLedgerSettings[sourceYear] : undefined,
    )
    years.bankSettings[year] = initialBankSettings(sourceYear !== null ? years.bankSettings[sourceYear] : undefined)
    years.serviceSettings[year] = {}
    for (const sid of serviceIds) {
      const source = sourceYear !== null ? years.serviceSettings[sourceYear]?.[sid] : undefined
      years.serviceSettings[year][sid] = initialServiceYearSettings(source, { carryOpeningAmounts: false, serviceId: sid })
    }
    if (uberPdfYearBoundaryMode && years.serviceSettings[year].uber) {
      years.serviceSettings[year].uber.uberPdfYearBoundaryMode = uberPdfYearBoundaryMode
    }
    workflowStates[year] = initialYearWorkflowState()
    exportSettings[year] = initialYearExportSettings(sourceYear !== null ? exportSettings[sourceYear] : undefined)
    years.selected = year
    saveYears(years)
    saveWorkflowStates(workflowStates)
    saveExportSettings(exportSettings)
    await selectYear(year)
  }

  async function resetYear(year: number): Promise<void> {
    deleteUberPdfYearStatements(year)
    deleteDmcYearStatements(year)
    deleteRocketNowYearStatements(year)
    deleteCustomJournalYearEntries(year)
    years.list = years.list.filter(value => value !== year)
    delete years.enabledServices[year]
    delete years.commonLedgerSettings[year]
    delete years.bankSettings[year]
    delete years.serviceSettings[year]
    delete workflowStates[year]
    delete exportSettings[year]

    if (years.selected === year && years.list.length) {
      years.selected = years.list[0]
      saveYears(years)
      saveWorkflowStates(workflowStates)
      saveExportSettings(exportSettings)
      await selectYear(years.list[0])
    } else {
      if (years.selected === year) {
        years.selected = null
        yearData.value = { year: null, services: {}, bankEvents: [], loading: false, loadFailed: false }
      }
      saveYears(years)
      saveWorkflowStates(workflowStates)
      saveExportSettings(exportSettings)
    }
  }

  function syncFromStorage(event: StorageEvent): void {
    if (event.key !== STORAGE_NAMESPACE) return

    syncRecordMap(exportSettings, loadExportSettings())
    syncRecordMap(workflowStates, loadWorkflowStates())

    const currentYear = yearData.value.year
    const previousServices = currentYear !== null ? JSON.stringify(years.serviceSettings[currentYear]) : null
    const previousCommon = currentYear !== null ? JSON.stringify(years.commonLedgerSettings[currentYear]) : null
    const previousEnabled = currentYear !== null ? JSON.stringify(years.enabledServices[currentYear]) : null
    const previousBank = currentYear !== null ? JSON.stringify(years.bankSettings[currentYear]) : null
    const saved = loadYears()

    years.list = saved.list
    years.selected = saved.selected
    years.enabledServices = saved.enabledServices
    years.commonLedgerSettings = saved.commonLedgerSettings
    years.bankSettings = saved.bankSettings
    years.serviceSettings = saved.serviceSettings

    if (currentYear === null) return
    if (!saved.list.includes(currentYear)) {
      yearData.value = { ...yearData.value, stale: true }
      return
    }
    if (
      previousServices !== JSON.stringify(saved.serviceSettings[currentYear])
      || previousCommon !== JSON.stringify(saved.commonLedgerSettings[currentYear])
      || previousEnabled !== JSON.stringify(saved.enabledServices[currentYear])
      || previousBank !== JSON.stringify(saved.bankSettings[currentYear])
    ) {
      rebuildLoadedLedgers(currentYear)
    }
  }

  async function initialize(): Promise<void> {
    if (years.selected !== null && years.list.includes(years.selected)) {
      await selectYear(years.selected)
    }
  }

  return {
    selectYear,
    createYear,
    resetYear,
    syncFromStorage,
    initialize,
  }
}
