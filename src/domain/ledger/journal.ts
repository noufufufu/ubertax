import { monthOfDate, yearOfDate } from '../../util/date.ts'
import type { AccountId, CommonLedgerSettings } from './accounts.ts'
import { AccountBalances } from './balances.ts'
import type { ChartOfAccounts } from './chartOfAccounts.ts'
import type {
  BalanceMap,
  BusinessWeek,
  JournalContext,
  JournalIssue,
  LedgerAccountsMap,
  PostingLine,
} from './types.ts'

export const posting = (account: AccountId, amount: bigint): PostingLine => ({ account, amount })
export const positivePostings = (lines: readonly PostingLine[]): PostingLine[] => lines.filter(({ amount }) => amount > 0n)
export const minBigInt = (left: bigint, right: bigint): bigint => (left < right ? left : right)

export interface JournalInit {
  year: number
  serviceId?: string
  chart: ChartOfAccounts
  settings: CommonLedgerSettings
  openingBalances: BalanceMap
  issues: readonly JournalIssue[]
}

/**
 * 1件の仕訳エントリ。残高計算の副作用を持たず、確定済みスナップショットのみを保持する。
 */
export class JournalEntry {
  readonly seq: number
  readonly recordId?: string
  readonly serviceId?: string
  readonly date: string
  readonly businessDate?: string
  readonly timestamp?: number
  readonly week?: BusinessWeek
  readonly weekClose?: number
  readonly periodEnd?: string
  readonly selectionDate?: string
  readonly description: string
  readonly debit: readonly PostingLine[]
  readonly credit: readonly PostingLine[]
  readonly balancesAfter: Partial<Record<AccountId, bigint>>
  needsReview?: boolean

  constructor(
    seq: number,
    context: JournalContext,
    description: string,
    debit: readonly PostingLine[],
    credit: readonly PostingLine[],
    balancesAfter: Partial<Record<AccountId, bigint>>,
  ) {
    this.seq = seq
    this.recordId = context.id
    this.serviceId = context.serviceId
    this.date = context.date
    this.businessDate = context.businessDate
    this.timestamp = context.timestamp
    this.week = context.week
    this.weekClose = context.weekClose
    this.periodEnd = context.periodEnd
    this.selectionDate = context.selectionDate
    this.description = description
    this.debit = debit
    this.credit = credit
    this.balancesAfter = balancesAfter
  }
}

export class Journal {
  readonly year: number
  readonly serviceId?: string
  readonly chart: ChartOfAccounts
  readonly settings: CommonLedgerSettings
  readonly openingBalances: BalanceMap
  balances: AccountBalances
  readonly entries: JournalEntry[] = []
  readonly issues: JournalIssue[]
  private monthIndex: Map<number, JournalEntry[]> | null = null

  constructor(init: JournalInit) {
    this.year = init.year
    this.serviceId = init.serviceId
    this.chart = init.chart
    this.settings = init.settings
    this.openingBalances = { ...init.openingBalances }
    this.balances = new AccountBalances(init.chart, init.openingBalances)
    this.issues = [...init.issues]
  }

  get accounts(): LedgerAccountsMap {
    return this.chart.accounts
  }

  get bankIn(): 'bank' | 'bankIn' {
    return this.chart.bankIn
  }

  get bankOut(): 'bank' | 'bankOut' {
    return this.chart.bankOut
  }

  get closingBalances(): BalanceMap {
    return this.balances.toRecord()
  }

  post(context: JournalContext, description: string, debit: readonly PostingLine[], credit: readonly PostingLine[]): JournalEntry {
    const balancesAfter = this.balances.apply(debit, credit)
    const tag = this.settings.descriptionTag.trim()
    const taggedDescription = tag && !description.startsWith(`${tag} `) ? `${tag} ${description}` : description
    const entryContext = context.serviceId !== undefined || this.serviceId === undefined
      ? context
      : { ...context, serviceId: this.serviceId }
    const entry = new JournalEntry(this.entries.length + 1, entryContext, taggedDescription, debit, credit, balancesAfter)
    this.entries.push(entry)
    this.monthIndex = null
    return entry
  }

  transfer(context: JournalContext, description: string, debit: AccountId, credit: AccountId, amount: bigint): void {
    if (amount > 0n) {
      this.post(context, description, [posting(debit, amount)], [posting(credit, amount)])
    }
  }

  /** 期間バケット横断で前後した仕訳を日付順に並べ替え、各行の残高スナップショットを再計算する */
  reorderByDate(): void {
    const sorted = [...this.entries].sort((left, right) => left.date.localeCompare(right.date) || left.seq - right.seq)
    const replayed = new AccountBalances(this.chart, this.openingBalances)
    this.entries.length = 0
    for (const old of sorted) {
      const balancesAfter = replayed.apply(old.debit, old.credit)
      const next = new JournalEntry(
        this.entries.length + 1,
        {
          id: old.recordId,
          serviceId: old.serviceId ?? this.serviceId,
          date: old.date,
          businessDate: old.businessDate,
          timestamp: old.timestamp,
          week: old.week,
          weekClose: old.weekClose,
          periodEnd: old.periodEnd,
          selectionDate: old.selectionDate,
        },
        old.description,
        old.debit,
        old.credit,
        balancesAfter,
      )
      if (old.needsReview) next.needsReview = true
      this.entries.push(next)
    }
    this.balances = replayed
    this.monthIndex = null
  }

  private getMonthIndex(): Map<number, JournalEntry[]> {
    if (this.monthIndex) return this.monthIndex
    const index = new Map<number, JournalEntry[]>()
    for (let m = 1; m <= 12; m++) index.set(m, [])

    for (const entry of this.entries) {
      const primary = entry.selectionDate ?? entry.businessDate ?? entry.date
      const m1 = yearOfDate(primary) === this.year ? monthOfDate(primary) : 0
      const m2 = entry.periodEnd && yearOfDate(entry.periodEnd) === this.year ? monthOfDate(entry.periodEnd) : 0
      if (m1 >= 1 && m1 <= 12) index.get(m1)!.push(entry)
      if (m2 >= 1 && m2 <= 12 && m2 !== m1) index.get(m2)!.push(entry)
    }
    this.monthIndex = index
    return index
  }

  entriesForMonths(months: readonly number[], account?: AccountId): JournalEntry[] {
    if (months.length === 0) return []
    const index = this.getMonthIndex()

    if (months.length === 1) {
      const bucket = index.get(months[0]) ?? []
      if (!account) return bucket
      return bucket.filter(entry => Object.hasOwn(entry.balancesAfter, account))
    }

    const selected = new Set(months)
    if (selected.size === 12) {
      return this.entries.filter((entry) => {
        const primary = entry.selectionDate ?? entry.businessDate ?? entry.date
        const inYear = yearOfDate(primary) === this.year
          || Boolean(entry.periodEnd && yearOfDate(entry.periodEnd) === this.year)
        return inYear && (!account || Object.hasOwn(entry.balancesAfter, account))
      })
    }

    const seen = new Set<number>()
    const result: JournalEntry[] = []
    for (const m of selected) {
      for (const entry of index.get(m) ?? []) {
        if (seen.has(entry.seq)) continue
        if (account && !Object.hasOwn(entry.balancesAfter, account)) continue
        seen.add(entry.seq)
        result.push(entry)
      }
    }
    return result.sort((a, b) => a.seq - b.seq)
  }
}
