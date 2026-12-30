import { describe, expect, it } from 'vitest'
import {
  buildPeriodTrialBalance,
  ChartOfAccounts,
  initialCommonLedgerSettings,
  Journal,
  posting,
} from '../src/domain/ledger/index.ts'

describe('buildPeriodTrialBalance', () => {
  it('computes weekly opening/flow/closing continuity across bank payouts', () => {
    const chart = new ChartOfAccounts()
    const opening = chart.createZeroBalances()
    opening.receivable = 5000n

    const journal = new Journal({
      year: 2025,
      chart,
      settings: initialCommonLedgerSettings(),
      openingBalances: opening,
      issues: [],
    })

    // Week 1 (2025-01-06..2025-01-12): 前週繰越5,000円が銀行入金され、今週の売上12,000円・現金2,000円が発生
    const week1 = { start: '2025-01-06', end: '2025-01-12', close: 0, number: 2 }
    journal.post(
      { date: '2025-01-07', week: week1 },
      '銀行入金',
      [posting('bank', 5000n)],
      [posting('receivable', 5000n)],
    )
    journal.post(
      { date: '2025-01-10', week: week1 },
      '配達報酬',
      [posting('receivable', 12000n)],
      [posting('sales', 12000n)],
    )
    journal.post(
      { date: '2025-01-11', week: week1 },
      '現金受取',
      [posting('cash', 2000n)],
      [posting('receivable', 2000n)],
    )

    // Week 2 (2025-01-13..2025-01-19): 前週週末残高10,000円が銀行入金されて売掛金0になる
    const week2 = { start: '2025-01-13', end: '2025-01-19', close: 0, number: 3 }
    journal.post(
      { date: '2025-01-14', week: week2 },
      '銀行入金',
      [posting('bank', 10000n)],
      [posting('receivable', 10000n)],
    )

    const tb = buildPeriodTrialBalance(journal, 'week')
    expect(tb.rows).toHaveLength(2)

    expect(tb.rows[0].opening.receivable).toBe(5000n)
    expect(tb.rows[0].sales).toBe(12000n)
    expect(tb.rows[0].cashDelta).toBe(2000n)
    expect(tb.rows[0].bankIn).toBe(5000n)
    expect(tb.rows[0].closing.receivable).toBe(10000n)

    expect(tb.rows[1].opening.receivable).toBe(10000n)
    expect(tb.rows[1].bankIn).toBe(10000n)
    expect(tb.rows[1].closing.receivable).toBe(0n)

    expect(tb.closing.receivable).toBe(0n)
    expect(tb.totals.sales).toBe(12000n)
    expect(tb.totals.bankIn).toBe(15000n)
  })

  it('groups entries by half-month for demaekan and flags special balances', () => {
    const chart = new ChartOfAccounts()
    const journal = new Journal({
      year: 2025,
      chart,
      settings: initialCommonLedgerSettings(),
      openingBalances: chart.createZeroBalances(),
      issues: [],
    })

    journal.post(
      { date: '2025-12-15', periodEnd: '2025-12-15' },
      '12月前半売上',
      [posting('receivable', 30000n)],
      [posting('sales', 30000n)],
    )
    journal.post(
      { date: '2025-12-31', periodEnd: '2025-12-31' },
      '12月後半売上',
      [posting('receivable', 25000n)],
      [posting('sales', 25000n)],
    )
    journal.post(
      { date: '2025-12-31', periodEnd: '2025-12-31' },
      '現金預り',
      [posting('cash', 3000n)],
      [posting('depositsHeld', 3000n)],
    )

    const tb = buildPeriodTrialBalance(journal, 'half-month')
    expect(tb.rows).toHaveLength(2)
    expect(tb.rows[0].label).toBe('12月前半')
    expect(tb.rows[0].closing.receivable).toBe(30000n)
    expect(tb.rows[0].hasSpecialBalance).toBe(false)

    expect(tb.rows[1].label).toBe('12月後半')
    expect(tb.rows[1].opening.receivable).toBe(30000n)
    expect(tb.rows[1].closing.receivable).toBe(55000n)
    expect(tb.rows[1].closing.depositsHeld).toBe(3000n)
    expect(tb.rows[1].hasSpecialBalance).toBe(true)
  })
})
