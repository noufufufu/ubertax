import {
  buildDmcJournal,
  type DmcPaymentStatement,
} from '../../domain/dmc/index.ts'
import { calendarMonths } from '../../util/periods.ts'
import {
  getServiceDefinition,
  serviceBankKey,
  type BankTransactionEvent,
} from '../services.ts'
import {
  halfPeriodKey,
  isHalfPeriodInactive,
  isServiceMonthLedgerCheckValid,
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

export function buildDmcServiceData(
  ctx: ServiceBuildContext,
  statements: DmcPaymentStatement[],
  lastModified: number,
): ServiceDataState {
  const mergedSettings = buildServiceCommonSettings(ctx.commonSettings)
  const { journal, bankEvents: dmcEvents } = buildDmcJournal(statements, {
    year: ctx.year,
    settings: mergedSettings,
    dmcSettings: { omitCashOffsetAsCashSale: ctx.serviceSettings.omitCashOffsetAsCashSale },
    openingBalances: toOpeningBigInt(ctx.openingBalances),
    useIntermediateAccount: ctx.useIntermediateAccount,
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

  const def = getServiceDefinition('demaekan')
  const bankEvents: BankTransactionEvent[] = dmcEvents.map(ev => ({
    key: serviceBankKey('demaekan', ev.periodKey),
    serviceId: 'demaekan',
    serviceLabel: def.label,
    recordId: ev.periodKey,
    settlementDate: ev.settlementDate,
    kind: '入金',
    amount: ev.amount,
    breakdown: buildPeriodBankEventBreakdown(
      journal,
      ev.recordId,
      '入金',
      ev.amount,
      ctx.useIntermediateAccount,
    ),
  }))

  return {
    serviceId: 'demaekan',
    uberStatements: [],
    dmcStatements: statements,
    rocketNowStatements: [],
    lastModified,
    ledger,
    bankEvents,
  }
}

export function analyzeDmcMonthsWorkflow(
  year: number,
  dmcStatements: readonly DmcPaymentStatement[] | undefined,
  serviceWorkflow: ServiceWorkflowState | undefined,
): MonthWorkflowStatus[] {
  const earlySet = new Set<number>()
  const lateSet = new Set<number>()
  const counts = new Map<number, number>()
  for (const stmt of dmcStatements ?? []) {
    if (stmt.period?.year !== year) continue
    const month = stmt.period.month
    counts.set(month, (counts.get(month) ?? 0) + 1)
    if (stmt.period.half === 'early') earlySet.add(month)
    else lateSet.add(month)
  }
  return calendarMonths.map((month) => {
    const recordCount = counts.get(month) ?? 0
    const earlyInactive = isHalfPeriodInactive(serviceWorkflow, month, 'early')
    const lateInactive = isHalfPeriodInactive(serviceWorkflow, month, 'late')
    const earlyDone = earlySet.has(month) || earlyInactive
    const lateDone = lateSet.has(month) || lateInactive
    const inactive = recordCount === 0 && earlyInactive && lateInactive
    const importStatus = earlyDone && lateDone
      ? (recordCount > 0 ? 'imported' : 'inactive')
      : 'missing'
    return {
      month,
      recordCount,
      inactive,
      ledgerCheckValid: isServiceMonthLedgerCheckValid(serviceWorkflow, month),
      importStatus,
    }
  })
}

export function markDmcMissingPeriodsInactive(
  year: number,
  serviceData: ServiceDataState | undefined,
  swf: ServiceWorkflowState,
): void {
  const importedKeys = new Set<string>()
  for (const stmt of serviceData?.dmcStatements ?? []) {
    if (stmt.period?.year === year) {
      importedKeys.add(halfPeriodKey(stmt.period.month, stmt.period.half))
    }
  }
  for (const month of calendarMonths) {
    for (const half of ['early', 'late'] as const) {
      const key = halfPeriodKey(month, half)
      if (!importedKeys.has(key)) {
        swf.inactivePeriods[key] = true
      }
    }
  }
}

export function summarizeDmcHomeStat(
  serviceData: ServiceDataState | undefined,
): { label: string; valueText: string; sales: bigint } {
  const sales = serviceData?.ledger.journal.closingBalances.sales ?? 0n
  return {
    label: '取込期間',
    valueText: `${(serviceData?.dmcStatements.length ?? 0).toLocaleString()} / 24 期間`,
    sales,
  }
}
