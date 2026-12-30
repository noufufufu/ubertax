import { toBigIntYen, yearOfDate } from '../../util/date.ts'
import {
  runPeriodBookkeeping,
  type Activity,
  type BalanceMap,
  type CommonLedgerSettings,
  type Journal,
  type JournalIssue,
  type SettlementPeriod,
} from '../ledger/index.ts'
import {
  buildRocketNowPeriodKey,
  formatRocketNowPeriodLabel,
  isValidIsoDate,
  type RocketNowStatement,
} from './types.ts'

export interface RocketNowJournalOptions {
  year: number
  settings?: Partial<CommonLedgerSettings> | null
  openingBalances?: Partial<BalanceMap>
  useIntermediateAccount?: boolean
}

export interface RocketNowBankDepositEvent {
  recordId: string
  periodKey: string
  settlementDate: string
  amount: number
}

export interface RocketNowBookkeepingResult {
  journal: Journal
  bankEvents: RocketNowBankDepositEvent[]
  activities: Activity[]
}

export function toRocketNowActivities(
  statements: readonly RocketNowStatement[],
  year: number,
): { activities: Activity[]; issues: JournalIssue[] } {
  const sorted = [...statements].sort(
    (a, b) => a.endDate.localeCompare(b.endDate) || a.startDate.localeCompare(b.startDate) || a.id.localeCompare(b.id),
  )

  const activities: Activity[] = []
  const issues: JournalIssue[] = []

  for (const stmt of sorted) {
    if (!isValidIsoDate(stmt.startDate) || !isValidIsoDate(stmt.endDate)) {
      issues.push({
        recordId: stmt.id,
        date: null,
        message: `精算期間の日付が不正なため仕訳をスキップしました: ${stmt.startDate}〜${stmt.endDate}`,
      })
      continue
    }
    if (stmt.startDate > stmt.endDate) {
      issues.push({
        recordId: stmt.id,
        date: stmt.endDate,
        message: `精算期間の開始日が終了日より後になっています: ${stmt.startDate}〜${stmt.endDate}`,
      })
      continue
    }

    const salesAmount = toBigIntYen(stmt.amount)
    if (salesAmount <= 0n) continue

    const periodKey = stmt.id || buildRocketNowPeriodKey(stmt.startDate, stmt.endDate)
    const label = formatRocketNowPeriodLabel(stmt.startDate, stmt.endDate)
    const detailSuffix = stmt.detail.trim() && stmt.detail.trim() !== '配達' ? `（${stmt.detail.trim()}）` : ''
    const salesLabel = `${label}${detailSuffix}`

    const period: SettlementPeriod = {
      key: periodKey,
      start: stmt.startDate,
      end: stmt.endDate,
      label: salesLabel,
    }

    // 1. 締め日（売上計上日）: 売掛金 / 売上高
    if (yearOfDate(stmt.endDate) === year) {
      activities.push({
        id: `rocketnow:${periodKey}:closing`,
        date: stmt.endDate,
        period,
        label: salesLabel,
        amounts: {
          sales: salesAmount,
          cashReceived: 0n,
          bankDeposit: 0n,
          transferFee: 0n,
          bankReturn: 0n,
        },
      })
    }

    // 2. 支払日（銀行入金日・当年度内のみ記帳。翌年支払は期末売掛金として繰越）
    if (stmt.payoutDate && isValidIsoDate(stmt.payoutDate) && yearOfDate(stmt.payoutDate) === year) {
      activities.push({
        id: `rocketnow:${periodKey}:payment`,
        date: stmt.payoutDate,
        period,
        label: salesLabel,
        depositLabel: `${salesLabel} 売掛金入金`,
        amounts: {
          sales: 0n,
          cashReceived: 0n,
          bankDeposit: salesAmount,
          transferFee: 0n,
          bankReturn: 0n,
        },
      })
    }
  }

  return { activities, issues }
}

export function buildRocketNowJournal(
  statements: readonly RocketNowStatement[],
  options: RocketNowJournalOptions,
): RocketNowBookkeepingResult {
  const { journal, bankEvents: genericBankEvents, activities } = runPeriodBookkeeping(
    {
      year: options.year,
      serviceId: 'rocketnow',
      settings: options.settings,
      defaultDescriptionTag: '[Rocket]',
      openingBalances: options.openingBalances,
    },
    () => toRocketNowActivities(statements, options.year),
    {
      offsetMode: 'period',
      omissions: {
        cashSale: false,
        useIntermediateAccount: Boolean(options.useIntermediateAccount),
      },
    },
  )

  const bankEvents: RocketNowBankDepositEvent[] = genericBankEvents
    .filter(e => e.kind === '入金')
    .map(e => ({
      recordId: `rocketnow:${e.periodKey}`,
      periodKey: e.periodKey,
      settlementDate: e.settlementDate,
      amount: e.amount,
    }))

  return { journal, bankEvents, activities }
}
