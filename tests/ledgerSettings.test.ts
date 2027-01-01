import { describe, expect, it } from 'vitest'
import { initialCommonLedgerSettings, ledgerAccounts } from '../src/domain/ledger/index.ts'

describe('ledgerSettings', () => {
  it('builds default common ledger settings when previous is missing', () => {
    const settings = initialCommonLedgerSettings(undefined)
    expect(settings).toEqual({
      taxMode: 'exempt',
      simplifiedClass: '5',
      descriptionTag: '',
      accountNames: {},
    })
  })

  it('keeps single bank account when bankIn and bankOut match', () => {
    const result = ledgerAccounts({ bankIn: '楽天銀行', bankOut: '楽天銀行' })
    expect(result.bankIn).toBe('bank')
    expect(result.bankOut).toBe('bank')
    expect(result.accounts.bank.name).toBe('楽天銀行')
    expect(result.accounts.bankIn).toBeUndefined()
    expect(result.accounts.bankOut).toBeUndefined()
  })

  it('creates separate bankIn and bankOut accounts with appropriate normal sides', () => {
    const result = ledgerAccounts({ bankIn: '事業主貸', bankOut: '事業主借' })
    expect(result.bankIn).toBe('bankIn')
    expect(result.bankOut).toBe('bankOut')
    expect(result.accounts.bankIn).toEqual({ name: '事業主貸', normalSide: 'debit' })
    expect(result.accounts.bankOut).toEqual({ name: '事業主借', normalSide: 'credit' })

    const ownerVariant = ledgerAccounts({ bankIn: '店主貸', bankOut: '店主借' })
    expect(ownerVariant.bankIn).toBe('bankIn')
    expect(ownerVariant.bankOut).toBe('bankOut')
    expect(ownerVariant.accounts.bankIn).toEqual({ name: '店主貸', normalSide: 'debit' })
    expect(ownerVariant.accounts.bankOut).toEqual({ name: '店主借', normalSide: 'credit' })
  })
})
