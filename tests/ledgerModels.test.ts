import { describe, expect, it } from 'vitest'
import { AccountBalances, ChartOfAccounts } from '../src/domain/ledger/index.ts'

describe('ledger domain models', () => {
  it('ChartOfAccounts resolves names, normal sides, and signed deltas', () => {
    const chart = new ChartOfAccounts({ bankIn: '事業主貸', bankOut: '事業主借' })
    expect(chart.bankIn).toBe('bankIn')
    expect(chart.bankOut).toBe('bankOut')
    expect(chart.nameOf('bankIn')).toBe('事業主貸')
    expect(chart.nameOf('bankOut')).toBe('事業主借')
    expect(chart.signedDelta('bankIn', 'debit', 1000n)).toBe(1000n)
    expect(chart.signedDelta('bankOut', 'credit', 1000n)).toBe(1000n)
    expect(chart.signedDelta('sales', 'credit', 500n)).toBe(500n)
    expect(chart.signedDelta('sales', 'debit', 500n)).toBe(-500n)
  })

  it('AccountBalances tracks applied postings and payout exclusions', () => {
    const chart = new ChartOfAccounts()
    const balances = new AccountBalances(chart, { receivable: 1000n, advance: 200n })
    const payout = balances.payoutSnapshot()

    const after = balances.apply(
      [{ account: 'receivable', amount: 500n }],
      [{ account: 'sales', amount: 500n }],
    )
    expect(after).toEqual({ receivable: 1500n, sales: 500n })
    expect(balances.availableReceivable(payout)).toBe(500n)
    expect(balances.availableAdvance(payout)).toBe(0n)

    balances.apply([{ account: 'cash', amount: 300n }], [{ account: 'depositsHeld', amount: 300n }])
    expect(balances.clearDepositsHeld()).toBe(300n)
    expect(balances.get('depositsHeld')).toBe(0n)
  })
})
