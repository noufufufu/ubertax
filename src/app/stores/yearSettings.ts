import { initialCommonLedgerSettings, type CommonLedgerSettings } from '../../domain/ledger/index.ts'
import type { UberPdfYearBoundaryMode } from '../../domain/uberPdf/index.ts'
import { serviceIds, type ServiceId } from '../services.ts'
import { initialYearExportSettings, saveExportSettings, type YearExportSettings } from '../storage/exportStorage.ts'
import { nextWorkflowTimestamp, saveWorkflowStates } from '../storage/workflowStorage.ts'
import {
  initialBankSettings,
  initialEnabledServices,
  initialOpeningSettings,
  initialServiceYearSettings,
  saveYears,
  type BankSettings,
  type OpeningBalanceSettings,
  type ServiceYearSettings,
} from '../storage/yearsStorage.ts'
import type { YearStoreContext } from './yearState.ts'

export function createYearSettingsActions(ctx: YearStoreContext) {
  const {
    years,
    workflowStates,
    exportSettings,
    ensureWorkflow,
    ensureServiceWorkflow,
    ensureServiceSettings,
    rebuildLoadedLedgers,
    maxWorkflowTimestamp,
    touchWorkflow,
  } = ctx

  function updateEnabledServices(year: number, selectedServices: readonly ServiceId[]): void {
    years.enabledServices[year] = initialEnabledServices(selectedServices)
    saveYears(years)
    rebuildLoadedLedgers(year)
  }

  function updateCommonLedgerSettings(
    year: number,
    common: Partial<CommonLedgerSettings>,
    bankSettings?: BankSettings,
  ): void {
    years.commonLedgerSettings[year] = initialCommonLedgerSettings(common)
    const wf = ensureWorkflow(year)
    const ts = nextWorkflowTimestamp(maxWorkflowTimestamp(wf))
    for (const sid of serviceIds) {
      ensureServiceWorkflow(year, sid).settingsUpdatedAt = ts
    }
    if (bankSettings) {
      years.bankSettings[year] = initialBankSettings(bankSettings)
    }
    saveYears(years)
    saveWorkflowStates(workflowStates)
    rebuildLoadedLedgers(year)
  }

  function updateServiceLedgerSettings(
    year: number,
    serviceId: ServiceId,
    patch: Partial<ServiceYearSettings>,
  ): void {
    const current = ensureServiceSettings(year, serviceId)
    years.serviceSettings[year]![serviceId] = initialServiceYearSettings(
      { ...current, ...patch },
      { serviceId },
    )
    const wf = ensureWorkflow(year)
    const swf = ensureServiceWorkflow(year, serviceId)
    swf.settingsUpdatedAt = nextWorkflowTimestamp(maxWorkflowTimestamp(wf))
    saveYears(years)
    saveWorkflowStates(workflowStates)
    rebuildLoadedLedgers(year)
  }

  /** Step 2「記帳ルール」の一括保存 */
  function updateAllLedgerRules(
    year: number,
    payload: {
      common: Partial<CommonLedgerSettings>
      bankSettings: BankSettings
      serviceSettings: Partial<Record<ServiceId, Partial<ServiceYearSettings>>>
    },
  ): void {
    years.commonLedgerSettings[year] = initialCommonLedgerSettings(payload.common)
    years.bankSettings[year] = initialBankSettings(payload.bankSettings)
    if (!years.serviceSettings[year]) years.serviceSettings[year] = {}

    const wf = ensureWorkflow(year)
    const ts = nextWorkflowTimestamp(maxWorkflowTimestamp(wf))

    for (const sid of serviceIds) {
      const patch = payload.serviceSettings[sid]
      if (patch) {
        const current = ensureServiceSettings(year, sid)
        years.serviceSettings[year]![sid] = initialServiceYearSettings(
          { ...current, ...patch },
          { serviceId: sid },
        )
      }
      ensureServiceWorkflow(year, sid).settingsUpdatedAt = ts
    }

    saveYears(years)
    saveWorkflowStates(workflowStates)
    rebuildLoadedLedgers(year)
  }

  /** 非破壊で期首残高設定のみを更新する */
  function updateOpeningBalances(
    year: number,
    serviceId: ServiceId,
    patch: Partial<OpeningBalanceSettings>,
  ): void {
    const current = ensureServiceSettings(year, serviceId)
    const defaultMode = serviceId === 'demaekan' || serviceId === 'rocketnow' ? 'manual' : 'auto'
    years.serviceSettings[year]![serviceId] = {
      ...current,
      openingSettings: initialOpeningSettings({ ...current.openingSettings, ...patch }, defaultMode),
    }
    const wf = ensureWorkflow(year)
    ensureServiceWorkflow(year, serviceId).settingsUpdatedAt = nextWorkflowTimestamp(maxWorkflowTimestamp(wf))
    saveYears(years)
    saveWorkflowStates(workflowStates)
    rebuildLoadedLedgers(year)
  }

  function updateUberPdfYearBoundaryMode(year: number, mode: UberPdfYearBoundaryMode): void {
    const svc = ensureServiceSettings(year, 'uber')
    if (svc.uberPdfYearBoundaryMode === mode) return
    svc.uberPdfYearBoundaryMode = mode
    touchWorkflow(year, (_wf, ts) => {
      ensureServiceWorkflow(year, 'uber').settingsUpdatedAt = ts
    })
    saveYears(years)
    rebuildLoadedLedgers(year)
  }

  function updateExportSettings(year: number, next: YearExportSettings, bankSettings?: BankSettings): void {
    exportSettings[year] = initialYearExportSettings(next)
    const wf = ensureWorkflow(year)
    const ts = nextWorkflowTimestamp(maxWorkflowTimestamp(wf))
    wf.exportSettingsUpdatedAt = ts

    if (bankSettings) {
      const prevBank = years.bankSettings[year]
      const nextBank = initialBankSettings(bankSettings)
      years.bankSettings[year] = nextBank
      if (prevBank?.useIntermediateAccount !== nextBank.useIntermediateAccount) {
        for (const sid of serviceIds) {
          ensureServiceWorkflow(year, sid).settingsUpdatedAt = ts
        }
      }
      saveYears(years)
      rebuildLoadedLedgers(year)
    }

    saveExportSettings(exportSettings)
    saveWorkflowStates(workflowStates)
  }

  return {
    updateEnabledServices,
    updateCommonLedgerSettings,
    updateServiceLedgerSettings,
    updateAllLedgerRules,
    updateOpeningBalances,
    updateUberPdfYearBoundaryMode,
    updateExportSettings,
  }
}
