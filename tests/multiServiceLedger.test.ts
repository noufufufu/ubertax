import { describe, expect, it } from 'vitest'
import {
  buildAccountBalanceRows,
  buildMonthlyBalanceTrendRows,
  ChartOfAccounts,
  filterMergedEntriesByMonths,
  initialCommonLedgerSettings,
  Journal,
  mergedAccountEntries,
  type LedgerBookSource,
} from '../src/domain/ledger/index.ts'

function makeBook(
  year: number,
  openingReceivable: bigint,
  postFn: (journal: Journal) => void,
): LedgerBookSource {
  const chart = new ChartOfAccounts()
  const settings = initialCommonLedgerSettings()
  const openingBalances = { ...chart.createZeroBalances(), receivable: openingReceivable }
  const journal = new Journal({ year, chart, settings, openingBalances, issues: [] })
  postFn(journal)
  return {
    openingBalances,
    journal,
  }
}

describe('multiService ledger aggregation', () => {
  it('merges multiple service books and recomputes running balance and monthly trends', () => {
    const chart = new ChartOfAccounts()
    const bookA = makeBook(2025, 1000n, (j) => {
      j.transfer({ date: '2025-01-10', businessDate: '2025-01-10' }, 'A売上', 'receivable', 'sales', 2000n)
      j.transfer({ date: '2025-02-05', businessDate: '2025-02-05' }, 'A入金', 'bank', 'receivable', 1500n)
    })
    const bookB = makeBook(2025, 500n, (j) => {
      j.transfer({ date: '2025-01-15', businessDate: '2025-01-15' }, 'B売上', 'receivable', 'sales', 3000n)
    })

    const merged = mergedAccountEntries([bookA, bookB], 'receivable', chart)
    expect(merged).toHaveLength(3)
    expect(merged.map(e => e.balancesAfter.receivable)).toEqual([3500n, 6500n, 5000n])

    const janOnly = filterMergedEntriesByMonths(merged, [1])
    expect(janOnly).toHaveLength(2)

    const rows = buildAccountBalanceRows([bookA, bookB], chart, chart.accounts)
    const receivableRow = rows.find(r => r.id === 'receivable')!
    expect(receivableRow.opening).toBe(1500n)
    expect(receivableRow.closing).toBe(5000n)
    expect(receivableRow.netChange).toBe(3500n)

    const trends = buildMonthlyBalanceTrendRows([bookA, bookB], chart, chart.accounts)
    const receivableTrend = trends.find(r => r.id === 'receivable')!
    expect(receivableTrend.opening).toBe(1500n)
    expect(receivableTrend.months[0]).toBe(6500n) // 1月末
    expect(receivableTrend.months[1]).toBe(5000n) // 2月末
    expect(receivableTrend.months[11]).toBe(5000n) // 12月末まで維持
  })
})
