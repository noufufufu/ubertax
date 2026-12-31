import type {
  BalanceMap,
  ChartOfAccounts,
  CommonLedgerSettings,
  Journal,
  LedgerAccountsMap,
  OpeningBalancesInput,
} from '../../domain/ledger/index.ts'
import type { CustomJournalEntry, CustomJournalSheet } from '../../domain/customJournal/index.ts'
import type { DmcPaymentStatement } from '../../domain/dmc/index.ts'
import type { RocketNowStatement } from '../../domain/rocketnow/index.ts'
import type { UberWeeklyStatement } from '../../domain/uberPdf/index.ts'
import type { CalendarMonth } from '../../util/periods.ts'
import {
  serviceIds,
  type BankBreakdownItem,
  type BankTransactionEvent,
  type ServiceId,
} from '../services.ts'
import type { ServiceYearSettings } from '../storage/yearsStorage.ts'

export interface ServiceLedger {
  readonly year: number
  readonly settings: CommonLedgerSettings
  readonly chart: ChartOfAccounts
  readonly accounts: LedgerAccountsMap
  readonly bankIn: 'bank' | 'bankIn'
  readonly bankOut: 'bank' | 'bankOut'
  readonly openingBalances: BalanceMap
  readonly journal: Journal
}

export interface ServiceDataState {
  serviceId: ServiceId
  uberStatements: UberWeeklyStatement[]
  dmcStatements: DmcPaymentStatement[]
  rocketNowStatements: RocketNowStatement[]
  lastModified: number
  ledger: ServiceLedger
  bankEvents: BankTransactionEvent[]
}

export interface YearDataState {
  year: number | null
  services: Partial<Record<ServiceId, ServiceDataState>>
  bankEvents: BankTransactionEvent[]
  customJournalSheets?: CustomJournalSheet[]
  customJournalEntries?: CustomJournalEntry[]
  customJournalLastModified?: number
  loading: boolean
  loadFailed: boolean
  stale?: boolean
}

export interface YearDataPatch {
  uberStatements?: UberWeeklyStatement[]
  uberPdfLastModified?: number
  dmcStatements?: DmcPaymentStatement[]
  dmcLastModified?: number
  rocketNowStatements?: RocketNowStatement[]
  rocketNowLastModified?: number
  customJournalSheets?: CustomJournalSheet[]
  customJournalEntries?: CustomJournalEntry[]
  customJournalLastModified?: number
}

export interface ServiceBuildContext {
  year: number
  commonSettings: CommonLedgerSettings
  serviceSettings: ServiceYearSettings
  openingBalances: OpeningBalancesInput
  useIntermediateAccount: boolean
}

export interface MonthWorkflowStatus {
  month: CalendarMonth
  recordCount: number
  inactive: boolean
  ledgerCheckValid: boolean
  importStatus: 'imported' | 'inactive' | 'missing'
}

export interface ServiceHomeStat {
  serviceId: ServiceId
  label: string
  valueText: string
  sales: bigint
  ledgerIssueCount: number
}

export function buildServiceCommonSettings(
  common: CommonLedgerSettings,
): CommonLedgerSettings {
  return {
    ...common,
    // 摘要先頭タグは書き出し設定側で付与し、帳簿データ本体の摘要はクリーンに保つ
    descriptionTag: '',
    accountNames: { ...common.accountNames },
  }
}

export function toOpeningBigInt(opening: OpeningBalancesInput): Partial<BalanceMap> {
  const result: Partial<BalanceMap> = {}
  if (opening.receivable) result.receivable = BigInt(opening.receivable)
  if (opening.advance) result.advance = BigInt(opening.advance)
  if (opening.depositsHeld) result.depositsHeld = BigInt(opening.depositsHeld)
  return result
}

export function buildPeriodBankEventBreakdown(
  journal: Journal,
  recordPrefix: string,
  kind: '入金' | '返還送金',
  amount: number,
  useIntermediateAccount: boolean,
): BankBreakdownItem[] {
  if (useIntermediateAccount) {
    const accountName = kind === '入金'
      ? (journal.accounts.bankTransit?.name ?? '未収入金')
      : (journal.accounts.bankReturnTransit?.name ?? '未払金')
    return [{ accountName, amount: BigInt(amount) }]
  }

  const amountBig = BigInt(amount)
  const matchesKind = (e: (typeof journal.entries)[number]) =>
    e.recordId?.startsWith(`${recordPrefix}:`)
    && (kind === '入金'
      ? e.debit.some(l => l.account === journal.bankIn)
      : e.credit.some(l => l.account === journal.bankOut))
  const matchesAmount = (e: (typeof journal.entries)[number]) =>
    (kind === '入金' ? e.debit : e.credit).reduce((acc, l) => acc + l.amount, 0n) === amountBig

  const entry =
    journal.entries.find(e => matchesKind(e) && matchesAmount(e))
    ?? journal.entries.find(matchesKind)
  if (entry) {
    const counterLines = kind === '入金' ? entry.credit : entry.debit
    if (counterLines.length > 0) {
      return counterLines.map(line => ({
        accountName: journal.accounts[line.account]?.name ?? line.account,
        amount: line.amount,
      }))
    }
  }

  const fallbackName = kind === '入金'
    ? (journal.accounts.receivable?.name ?? '売掛金')
    : (journal.accounts.depositsHeld?.name ?? '預り金')
  return [{ accountName: fallbackName, amount: BigInt(amount) }]
}

export function collectAllBankEvents(
  servicesMap: Partial<Record<ServiceId, ServiceDataState>>,
  enabledIds: readonly ServiceId[] = serviceIds,
): BankTransactionEvent[] {
  const all: BankTransactionEvent[] = []
  for (const sid of enabledIds) {
    const s = servicesMap[sid]
    if (s) all.push(...s.bankEvents)
  }
  return all.sort((a, b) => a.settlementDate.localeCompare(b.settlementDate) || a.key.localeCompare(b.key))
}
