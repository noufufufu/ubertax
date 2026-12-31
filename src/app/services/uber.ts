import {
  buildUberPdfJournal,
  generateUberPdfYearWeeks,
  monthOfUberPdfStatement,
  uberPdfWeekInactiveKey,
  type UberWeeklyStatement,
} from '../../domain/uberPdf/index.ts'
import { calendarMonths } from '../../util/periods.ts'
import {
  getServiceDefinition,
  serviceBankKey,
  type BankTransactionEvent,
} from '../services.ts'
import {
  isServiceMonthLedgerCheckValid,
  isUberWeekInactive,
  type ServiceWorkflowState,
} from '../storage/workflowStorage.ts'
import {
  buildPeriodBankEventBreakdown,
  buildServiceCommonSettings,
  toOpeningBigInt,
  type MonthWorkflowStatus,
  type ServiceBuildContext,
  type ServiceDataState,
  type ServiceLedger,
} from './types.ts'

export function buildUberServiceData(
  ctx: ServiceBuildContext,
  uberStatements: UberWeeklyStatement[],
  lastModified: number,
): ServiceDataState {
  const mergedSettings = buildServiceCommonSettings(ctx.commonSettings)
  const { journal, bankEvents: pdfEvents } = buildUberPdfJournal(uberStatements, {
    year: ctx.year,
    settings: mergedSettings,
    openingBalances: toOpeningBigInt(ctx.openingBalances),
    useIntermediateAccount: ctx.useIntermediateAccount,
    omitCashOffsetAsCashSale: ctx.serviceSettings.omitCashOffsetAsCashSale,
    yearBoundaryMode: ctx.serviceSettings.uberPdfYearBoundaryMode ?? 'split',
  })

  const ledger: ServiceLedger = {
    year: ctx.year,
    settings: mergedSettings,
    chart: journal.chart,
    accounts: journal.accounts,
    bankIn: journal.bankIn,
    bankOut: journal.bankOut,
    openingBalances: journal.openingBalances,
    journal,
  }

  const def = getServiceDefinition('uber')
  const seenKeyCounts = new Map<string, number>()
  const bankEvents: BankTransactionEvent[] = pdfEvents.map((ev) => {
    const baseSuffix = ev.kind === '入金' ? ev.periodKey : `${ev.periodKey}:return`
    const count = seenKeyCounts.get(baseSuffix) ?? 0
    seenKeyCounts.set(baseSuffix, count + 1)
    const uniqueSuffix = count === 0 ? baseSuffix : `${baseSuffix}:${count}`
    return {
      key: serviceBankKey('uber', uniqueSuffix),
      serviceId: 'uber',
      serviceLabel: def.label,
      recordId: ev.periodKey,
      settlementDate: ev.settlementDate,
      kind: ev.kind,
      amount: ev.amount,
      breakdown: buildPeriodBankEventBreakdown(
        journal,
        ev.recordId,
        ev.kind,
        ev.amount,
        ctx.useIntermediateAccount,
      ),
    }
  })

  return {
    serviceId: 'uber',
    uberStatements,
    dmcStatements: [],
    rocketNowStatements: [],
    lastModified,
    ledger,
    bankEvents,
  }
}

export function analyzeUberMonthsWorkflow(
  year: number,
  uberStatements: readonly UberWeeklyStatement[] | undefined,
  serviceWorkflow: ServiceWorkflowState | undefined,
): MonthWorkflowStatus[] {
  const importedStarts = new Set<string>()
  const counts = new Map<number, number>()
  for (const stmt of uberStatements ?? []) {
    if (!stmt.period) continue
    const targetMonth = monthOfUberPdfStatement(stmt, year)
    if (!targetMonth) continue
    importedStarts.add(stmt.period.startDate)
    counts.set(targetMonth, (counts.get(targetMonth) ?? 0) + 1)
  }
  const allWeeks = generateUberPdfYearWeeks(year)
  return calendarMonths.map((month) => {
    const monthWeeks = allWeeks.filter(w => w.month === month)
    const recordCount = counts.get(month) ?? 0
    const allDone = monthWeeks.every(
      w => importedStarts.has(w.weekStart) || isUberWeekInactive(serviceWorkflow, w.weekStart, month),
    )
    const allInactive = recordCount === 0 && monthWeeks.every(
      w => isUberWeekInactive(serviceWorkflow, w.weekStart, month),
    )
    const importStatus = allDone
      ? (recordCount > 0 ? 'imported' : 'inactive')
      : 'missing'
    return {
      month,
      recordCount,
      inactive: allInactive,
      ledgerCheckValid: isServiceMonthLedgerCheckValid(serviceWorkflow, month),
      importStatus,
    }
  })
}

export function markUberMissingPeriodsInactive(
  year: number,
  serviceData: ServiceDataState | undefined,
  swf: ServiceWorkflowState,
): void {
  const importedStarts = new Set<string>()
  for (const stmt of serviceData?.uberStatements ?? []) {
    if (stmt.period?.startDate) {
      importedStarts.add(stmt.period.startDate)
    }
  }
  for (const slot of generateUberPdfYearWeeks(year)) {
    if (!importedStarts.has(slot.weekStart)) {
      swf.inactivePeriods[uberPdfWeekInactiveKey(slot.weekStart)] = true
    }
  }
}

export function summarizeUberHomeStat(
  year: number,
  serviceData: ServiceDataState | undefined,
): { label: string; valueText: string; sales: bigint } {
  const sales = serviceData?.ledger.journal.closingBalances.sales ?? 0n
  const totalWeeks = generateUberPdfYearWeeks(year).length
  return {
    label: '取込週数',
    valueText: `${(serviceData?.uberStatements.length ?? 0).toLocaleString()} / ${totalWeeks} 週`,
    sales,
  }
}
