import { expect } from 'vitest'
import {
  buildPeriodTrialBalance,
  type Journal,
  type TrialBalanceGranularity,
} from '../../../src/domain/ledger/index.ts'
import {
  createExportContext,
  defaultFreewayAccountCodes,
  getExportFormat,
  runExport,
} from '../../../src/export/index.ts'

export function assertJournalDoubleEntryInvariants(journal: Journal): void {
  for (const entry of journal.entries) {
    let debitSum = 0n
    let creditSum = 0n
    for (const line of entry.debit) {
      expect(line.amount > 0n, `entry ${entry.seq} (${entry.description}) debit > 0`).toBe(true)
      debitSum += line.amount
    }
    for (const line of entry.credit) {
      expect(line.amount > 0n, `entry ${entry.seq} (${entry.description}) credit > 0`).toBe(true)
      creditSum += line.amount
    }
    expect(debitSum, `entry ${entry.seq} (${entry.description}) debit === credit`).toBe(creditSum)
  }
}

export function assertNormalTimelineBalances(journal: Journal): void {
  expect(journal.issues).toEqual([])
  expect(journal.entries.every(e => !e.needsReview)).toBe(true)
  expect(journal.closingBalances.receivable >= 0n).toBe(true)
  expect(journal.closingBalances.depositsHeld >= 0n).toBe(true)
  expect(journal.closingBalances.advance >= 0n).toBe(true)
  expect(journal.closingBalances.settlementReceipts).toBe(0n)
}

export function assertTrialBalanceContinuity(
  journal: Journal,
  granularity: TrialBalanceGranularity,
): void {
  const tb = buildPeriodTrialBalance(journal, granularity)
  const keys = tb.rows.map(r => r.key)
  expect(new Set(keys).size, 'trial balance row keys must be unique').toBe(keys.length)
  if (tb.rows.length > 0) {
    expect(tb.rows[0].opening).toEqual(tb.opening)
    for (let i = 1; i < tb.rows.length; i++) {
      expect(tb.rows[i].opening).toEqual(tb.rows[i - 1].closing)
    }
    expect(tb.rows[tb.rows.length - 1].closing).toEqual(tb.closing)
  }
  expect(tb.closing.receivable).toBe(journal.closingBalances.receivable)
  expect(tb.closing.depositsHeld).toBe(journal.closingBalances.depositsHeld)
  expect(tb.closing.advance).toBe(journal.closingBalances.advance)
  expect(tb.closing.settlementReceipts).toBe(journal.closingBalances.settlementReceipts)
  expect(tb.closing.bankTransit).toBe(journal.closingBalances.bankTransit)
  expect(tb.closing.bankReturnTransit).toBe(journal.closingBalances.bankReturnTransit)
}

export function assertFourSoftwareExports(
  journal: Journal,
  year: number,
  useIntermediateAccount: boolean,
): void {
  for (const formatId of ['yayoi', 'freee', 'moneyforward', 'freeway'] as const) {
    const format = getExportFormat(formatId)
    const ctx = createExportContext({
      year,
      monthTag: 'all',
      accounts: journal.accounts,
      excludeBank: useIntermediateAccount,
      taxMode: 'taxable',
      simplifiedClass: '5',
      bankAccountName: formatId === 'freeway' ? '' : '普通預金',
      useSubAccounts: false,
      accountAliases:
        formatId === 'yayoi'
          ? { bankTransit: '未収金', sales: '売上高' }
          : formatId === 'freeway'
            ? {}
            : { sales: '売上高' },
      subAccounts: {},
      freewayCompanyCode: '0',
      freewayAccountCodes: defaultFreewayAccountCodes,
    })
    const result = runExport(format, journal.entries, ctx)
    expect(result.issues, `${formatId} export issues`).toEqual([])
    expect(result.warnings, `${formatId} export warnings`).toEqual([])
    expect(result.rows.length, `${formatId} export row count`).toBeGreaterThan(0)
    expect(result.excludedEntryCount, `${formatId} excluded entries`).toBe(0)
  }
}
