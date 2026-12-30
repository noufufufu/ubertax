import type { AccountId } from './accounts.ts'
import type { ChartOfAccounts } from './chartOfAccounts.ts'
import { Journal, JournalEntry } from './journal.ts'
import type { BalanceMap, LedgerAccountsMap } from './types.ts'

export interface LedgerBookSource {
  readonly openingBalances: BalanceMap
  readonly journal: Journal
}

export interface AccountBalanceRow {
  readonly id: AccountId
  readonly name: string
  readonly normalSide: '借方' | '貸方'
  readonly opening: bigint
  readonly closing: bigint
  readonly netChange: bigint
}

export interface MonthlyBalanceTrendRow {
  readonly id: AccountId
  readonly name: string
  readonly opening: bigint
  readonly months: readonly bigint[]
}

const ALL_CALENDAR_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const

export function combinedOpeningBalance(
  books: readonly LedgerBookSource[],
  accountId: AccountId,
): bigint {
  let sum = 0n
  for (const book of books) {
    sum += book.openingBalances[accountId] ?? 0n
  }
  return sum
}

/**
 * 複数サービスの仕訳を日付順マージし、指定科目のランニング残高を再計算したエントリ列を返す。
 * 単一サービスの場合は原本 Journal のエントリをそのまま返す。
 */
export function mergedAccountEntries(
  books: readonly LedgerBookSource[],
  accountId: AccountId,
  chart: ChartOfAccounts,
): JournalEntry[] {
  if (books.length === 0) return []
  if (books.length === 1) {
    return books[0].journal.entriesForMonths(ALL_CALENDAR_MONTHS, accountId)
  }

  const raw: JournalEntry[] = []
  for (const book of books) {
    raw.push(...book.journal.entriesForMonths(ALL_CALENDAR_MONTHS, accountId))
  }
  raw.sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq)

  let running = combinedOpeningBalance(books, accountId)
  return raw.map((e, idx) => {
    for (const line of e.debit) {
      if (line.account === accountId) running += chart.signedDelta(accountId, 'debit', line.amount)
    }
    for (const line of e.credit) {
      if (line.account === accountId) running += chart.signedDelta(accountId, 'credit', line.amount)
    }
    const projected = new JournalEntry(
      idx + 1,
      {
        id: e.recordId,
        serviceId: e.serviceId,
        date: e.date,
        businessDate: e.businessDate,
        timestamp: e.timestamp,
        week: e.week,
        weekClose: e.weekClose,
        periodEnd: e.periodEnd,
        selectionDate: e.selectionDate,
      },
      e.description,
      e.debit,
      e.credit,
      { ...e.balancesAfter, [accountId]: running },
    )
    if (e.needsReview) projected.needsReview = true
    return projected
  })
}

export function filterMergedEntriesByMonths(
  entries: readonly JournalEntry[],
  months: readonly number[],
): JournalEntry[] {
  if (months.length === 12) return [...entries]
  const set = new Set(months)
  return entries.filter((entry) => {
    const primary = entry.selectionDate ?? entry.businessDate ?? entry.date
    const m1 = Number(primary.slice(5, 7))
    const m2 = entry.periodEnd ? Number(entry.periodEnd.slice(5, 7)) : 0
    return set.has(m1) || (m2 > 0 && set.has(m2))
  })
}

export function buildAccountBalanceRows(
  books: readonly LedgerBookSource[],
  chart: ChartOfAccounts,
  accounts: LedgerAccountsMap,
): AccountBalanceRow[] {
  if (books.length === 0) return []
  return chart.order.map((id) => {
    const def = accounts[id]
    let opening = 0n
    let closing = 0n
    for (const book of books) {
      opening += book.openingBalances[id] ?? 0n
      closing += book.journal.closingBalances[id] ?? 0n
    }
    return {
      id,
      name: def?.name ?? id,
      normalSide: def?.normalSide === 'credit' ? '貸方' : '借方',
      opening,
      closing,
      netChange: closing - opening,
    }
  })
}

export function buildMonthlyBalanceTrendRows(
  books: readonly LedgerBookSource[],
  chart: ChartOfAccounts,
  accounts: LedgerAccountsMap,
): MonthlyBalanceTrendRow[] {
  if (books.length === 0) return []
  return chart.order.map((id) => {
    const def = accounts[id]
    const perBookCurrent = books.map(book => book.openingBalances[id] ?? 0n)
    const months = ALL_CALENDAR_MONTHS.map((m) => {
      let sum = 0n
      books.forEach((book, idx) => {
        const entries = book.journal.entriesForMonths([m], id)
        if (entries.length) {
          const last = entries[entries.length - 1]
          perBookCurrent[idx] = last.balancesAfter[id] ?? perBookCurrent[idx]
        }
        sum += perBookCurrent[idx]
      })
      return sum
    })
    return {
      id,
      name: def?.name ?? id,
      opening: combinedOpeningBalance(books, id),
      months,
    }
  })
}
