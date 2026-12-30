import {
  buildRocketNowJournal,
  monthOfRocketNowStatement,
  yearOfRocketNowStatement,
  type RocketNowStatement,
} from '../../domain/rocketnow/index.ts'
import { calendarMonths } from '../../util/periods.ts'
import {
  getServiceDefinition,
  serviceBankKey,
  type BankTransactionEvent,
} from '../services.ts'
import {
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

export function buildRocketNowServiceData(
  ctx: ServiceBuildContext,
  statements: RocketNowStatement[],
  lastModified: number,
): ServiceDataState {
  const mergedSettings = buildServiceCommonSettings(ctx.commonSettings)
  const { journal, bankEvents: rnEvents } = buildRocketNowJournal(statements, {
    year: ctx.year,
    settings: mergedSettings,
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

  const def = getServiceDefinition('rocketnow')
  const bankEvents: BankTransactionEvent[] = rnEvents.map(ev => ({
    key: serviceBankKey('rocketnow', ev.periodKey),
    serviceId: 'rocketnow',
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
    serviceId: 'rocketnow',
    uberStatements: [],
    dmcStatements: [],
    rocketNowStatements: statements,
    lastModified,
    ledger,
    bankEvents,
  }
}

export function analyzeRocketNowMonthsWorkflow(
  year: number,
  statements: readonly RocketNowStatement[] | undefined,
  serviceWorkflow: ServiceWorkflowState | undefined,
): MonthWorkflowStatus[] {
  const counts = new Map<number, number>()
  for (const stmt of statements ?? []) {
    if (yearOfRocketNowStatement(stmt) !== year) continue
    const month = monthOfRocketNowStatement(stmt)
    if (month !== null) counts.set(month, (counts.get(month) ?? 0) + 1)
  }
  return calendarMonths.map((month) => {
    const recordCount = counts.get(month) ?? 0
    const inactive = recordCount === 0 && Boolean(serviceWorkflow?.inactiveMonths[month])
    const importStatus = recordCount > 0 ? 'imported' : inactive ? 'inactive' : 'missing'
    return {
      month,
      recordCount,
      inactive,
      ledgerCheckValid: isServiceMonthLedgerCheckValid(serviceWorkflow, month),
      importStatus,
    }
  })
}

export function markRocketNowMissingPeriodsInactive(
  year: number,
  serviceData: ServiceDataState | undefined,
  swf: ServiceWorkflowState,
): void {
  const importedMonths = new Set<number>()
  for (const stmt of serviceData?.rocketNowStatements ?? []) {
    if (yearOfRocketNowStatement(stmt) === year) {
      const m = monthOfRocketNowStatement(stmt)
      if (m !== null) importedMonths.add(m)
    }
  }
  for (const month of calendarMonths) {
    if (!importedMonths.has(month)) {
      swf.inactiveMonths[month] = true
    }
  }
}

export function summarizeRocketNowHomeStat(
  serviceData: ServiceDataState | undefined,
): { label: string; valueText: string; sales: bigint } {
  const sales = serviceData?.ledger.journal.closingBalances.sales ?? 0n
  return {
    label: '入力済み明細',
    valueText: `${(serviceData?.rocketNowStatements.length ?? 0).toLocaleString()} 件`,
    sales,
  }
}
