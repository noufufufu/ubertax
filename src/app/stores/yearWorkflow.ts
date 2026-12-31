import { generateUberPdfYearWeeks, uberPdfWeekInactiveKey } from '../../domain/uberPdf/index.ts'
import { defaultServiceId, type ServiceId } from '../services.ts'
import { markServiceMissingPeriodsInactive } from '../services/index.ts'
import {
  halfPeriodKey,
  nextWorkflowTimestamp,
  saveWorkflowStates,
  type HalfPeriod,
} from '../storage/workflowStorage.ts'
import type { YearStoreContext } from './yearState.ts'

export function createYearWorkflowActions(ctx: YearStoreContext) {
  const {
    workflowStates,
    yearData,
    ensureWorkflow,
    ensureServiceWorkflow,
  } = ctx

  function markMonthLedgerChecked(
    year: number,
    month: number,
    checked = true,
    serviceId: ServiceId = defaultServiceId,
  ): void {
    const swf = ensureServiceWorkflow(year, serviceId)
    if (checked) {
      const prevMax = Math.max(
        swf.settingsUpdatedAt,
        ...Object.values(swf.recordsUpdatedAt),
        swf.ledgerCheckedAt[month] ?? 0,
      )
      swf.ledgerCheckedAt[month] = nextWorkflowTimestamp(prevMax)
    } else {
      delete swf.ledgerCheckedAt[month]
    }
    saveWorkflowStates(workflowStates)
  }

  function markMonthsExported(year: number, months: readonly number[]): void {
    const wf = ensureWorkflow(year)
    const ts = nextWorkflowTimestamp(ctx.maxWorkflowTimestamp(wf))
    for (const month of months) {
      wf.exportedAt[month] = ts
    }
    saveWorkflowStates(workflowStates)
  }

  function setMonthInactive(
    year: number,
    month: number,
    inactive: boolean,
    serviceId: ServiceId = defaultServiceId,
  ): void {
    const swf = ensureServiceWorkflow(year, serviceId)
    if (inactive) {
      swf.inactiveMonths[month] = true
    } else {
      delete swf.inactiveMonths[month]
      if (serviceId === 'uber') {
        for (const slot of generateUberPdfYearWeeks(year).filter(w => w.month === month)) {
          delete swf.inactivePeriods[uberPdfWeekInactiveKey(slot.weekStart)]
        }
      } else if (serviceId === 'demaekan') {
        delete swf.inactivePeriods[halfPeriodKey(month, 'early')]
        delete swf.inactivePeriods[halfPeriodKey(month, 'late')]
      }
    }
    saveWorkflowStates(workflowStates)
  }

  function setUberWeekInactive(
    year: number,
    weekStart: string,
    inactive: boolean,
    month?: number,
  ): void {
    const swf = ensureServiceWorkflow(year, 'uber')
    if (month !== undefined && swf.inactiveMonths[month]) {
      delete swf.inactiveMonths[month]
      for (const slot of generateUberPdfYearWeeks(year).filter(w => w.month === month)) {
        swf.inactivePeriods[uberPdfWeekInactiveKey(slot.weekStart)] = true
      }
    }
    const key = uberPdfWeekInactiveKey(weekStart)
    if (inactive) {
      swf.inactivePeriods[key] = true
    } else {
      delete swf.inactivePeriods[key]
    }
    saveWorkflowStates(workflowStates)
  }

  function setHalfPeriodInactive(
    year: number,
    month: number,
    half: HalfPeriod,
    inactive: boolean,
    serviceId: ServiceId = 'demaekan',
  ): void {
    const swf = ensureServiceWorkflow(year, serviceId)
    const key = halfPeriodKey(month, half)
    const otherHalf: HalfPeriod = half === 'early' ? 'late' : 'early'
    if (swf.inactiveMonths[month]) {
      delete swf.inactiveMonths[month]
      swf.inactivePeriods[halfPeriodKey(month, otherHalf)] = true
    }
    if (inactive) swf.inactivePeriods[key] = true
    else delete swf.inactivePeriods[key]
    saveWorkflowStates(workflowStates)
  }

  function setBankReconciliation(
    year: number,
    bankEventKey: string,
    checked: boolean,
    snapshot = '',
  ): void {
    const wf = ensureWorkflow(year)
    if (checked) {
      wf.bankReconciliations[bankEventKey] = true
      wf.bankReconciliationMeta[bankEventKey] = {
        reconciledAt: Date.now(),
        snapshot,
      }
    } else {
      delete wf.bankReconciliations[bankEventKey]
      delete wf.bankReconciliationMeta[bankEventKey]
    }
    saveWorkflowStates(workflowStates)
  }

  function setEdgeCaseCheck(
    year: number,
    patternKey: string,
    checked: boolean,
    snapshot = '',
  ): void {
    const wf = ensureWorkflow(year)
    if (checked) {
      wf.edgeCaseChecks[patternKey] = {
        checkedAt: Date.now(),
        snapshot,
      }
    } else {
      delete wf.edgeCaseChecks[patternKey]
    }
    saveWorkflowStates(workflowStates)
  }

  function markMissingPeriodsInactive(year: number, serviceId: ServiceId): void {
    const swf = ensureServiceWorkflow(year, serviceId)
    const serviceData = yearData.value.year === year ? yearData.value.services[serviceId] : undefined
    markServiceMissingPeriodsInactive(year, serviceId, serviceData, swf)
    saveWorkflowStates(workflowStates)
  }

  return {
    markMonthLedgerChecked,
    markMonthsExported,
    setMonthInactive,
    setHalfPeriodInactive,
    setUberWeekInactive,
    setBankReconciliation,
    setEdgeCaseCheck,
    markMissingPeriodsInactive,
  }
}
