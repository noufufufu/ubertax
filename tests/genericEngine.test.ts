import { describe, expect, it } from 'vitest'
import {
  initialCommonLedgerSettings,
  runPeriodBookkeeping,
  type Activity,
} from '../src/domain/ledger/index.ts'

describe('汎用 Activity パイプライン (runPeriodBookkeeping)', () => {
  it('期間ごとの売上・現金相殺・返還送金・複合回収を1円単位で正しく記帳する', () => {
    const activities: Activity[] = [
      {
        id: 'w1:closing',
        date: '2025-01-12',
        period: { key: 'w1', start: '2025-01-06', end: '2025-01-12', label: '1/6〜1/12' },
        label: '第1週',
        amounts: { sales: 10000n, cashReceived: 12000n, bankDeposit: 0n, transferFee: 0n, bankReturn: 0n },
      },
      {
        id: 'w1:bank',
        date: '2025-01-14',
        period: { key: 'w1', start: '2025-01-06', end: '2025-01-12', label: '1/6〜1/12' },
        label: '第1週',
        amounts: { sales: 0n, cashReceived: 0n, bankDeposit: 0n, transferFee: 0n, bankReturn: 2000n },
      },
      {
        id: 'w2:closing',
        date: '2025-01-19',
        period: { key: 'w2', start: '2025-01-13', end: '2025-01-19', label: '1/13〜1/19' },
        label: '第2週',
        amounts: { sales: 15000n, cashReceived: 3000n, bankDeposit: 0n, transferFee: 0n, bankReturn: 0n },
      },
      {
        id: 'w2:bank',
        date: '2025-01-21',
        period: { key: 'w2', start: '2025-01-13', end: '2025-01-19', label: '1/13〜1/19' },
        label: '第2週',
        amounts: { sales: 0n, cashReceived: 0n, bankDeposit: 12000n, transferFee: 0n, bankReturn: 0n },
      },
    ]

    const { journal, bankEvents } = runPeriodBookkeeping(
      {
        year: 2025,
        serviceId: 'uber',
        settings: initialCommonLedgerSettings({ descriptionTag: '[Uber]' }),
        defaultDescriptionTag: '[Uber]',
      },
      () => ({ activities, issues: [] }),
      {
        offsetMode: 'period',
        omissions: { cashSale: false, useIntermediateAccount: false },
      },
    )

    expect(journal.issues).toEqual([])
    expect(journal.closingBalances.sales).toBe(25000n)
    expect(journal.closingBalances.cash).toBe(15000n)
    expect(journal.closingBalances.bank).toBe(10000n)
    expect(journal.closingBalances.receivable).toBe(0n)
    expect(journal.closingBalances.depositsHeld).toBe(0n)
    expect(bankEvents).toHaveLength(2)
  })
})
