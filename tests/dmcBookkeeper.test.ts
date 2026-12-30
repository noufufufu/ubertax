import { describe, expect, it } from 'vitest'
import { buildDmcJournal, parseDmcPeriod } from '../src/domain/dmc/index.ts'
import type { DmcPaymentStatement } from '../src/domain/dmc/types.ts'
import { createExportContext, defaultFreewayAccountCodes, getExportFormat, runExport } from '../src/export/index.ts'

function makeDummyStatement(
  periodKey: string,
  overrides: Partial<DmcPaymentStatement>,
): DmcPaymentStatement {
  return {
    sourceFileName: `${periodKey}.pdf`,
    pageCount: 2,
    statementDate: '',
    period: parseDmcPeriod('', `${periodKey}.pdf`),
    regularReward: 0,
    baseReward: 0,
    baseRewardCount: 0,
    boostReward: 0,
    itemCompensation: 0,
    itemCompensationCount: 0,
    campaignReward: 0,
    cashOffset: 0,
    adjustmentTotal: 0,
    rewardOffsetAdjustment: 0,
    seizureAdjustment: 0,
    otherAdjustment: 0,
    transferFee: 0,
    transferFeeCount: 0,
    subtotal: 0,
    consumptionTax: 0,
    nonTaxableSubtotal: 0,
    totalPayout: 0,
    cashCollectedTotal: 0,
    cashDepositBalance: 0,
    deliveries: [],
    transformed: null,
    validations: [],
    allValidationsPassed: true,
    score: 100,
    ...overrides,
  }
}

const DUMMY_STATEMENTS: DmcPaymentStatement[] = [
  // 2025年4月前半: 売上 20,000円（通常18,000 + 補填1,000 + CP1,000）、現金相殺 -6,000円、振込手数料 -220円、振込 13,780円
  makeDummyStatement('202504early', {
    regularReward: 18000,
    baseReward: 15000,
    baseRewardCount: 20,
    boostReward: 3000,
    itemCompensation: 1000,
    itemCompensationCount: 1,
    campaignReward: 1000,
    cashOffset: -6000,
    transferFee: -220,
    transferFeeCount: 1,
    totalPayout: 13780,
  }),
  // 2025年12月後半: 売上 10,000円、現金相殺 -4,000円、振込手数料 -220円、振込 5,780円（翌年1月着金のため期末売掛金 6,000円）
  makeDummyStatement('202512late', {
    regularReward: 10000,
    baseReward: 10000,
    baseRewardCount: 12,
    cashOffset: -4000,
    transferFee: -220,
    transferFeeCount: 1,
    totalPayout: 5780,
  }),
]

describe('dmc bookkeeper (合成ダミー明細によるロジック検証)', () => {
  it('売上高・現金・期末売掛金・振込手数料・預り金が総額主義で正しく計上される', () => {
    const { journal, bankEvents } = buildDmcJournal(DUMMY_STATEMENTS, { year: 2025 })
    expect(journal.issues).toEqual([])

    // 売上高合計 = 20,000 + 10,000 = 30,000円
    expect(journal.closingBalances.sales).toBe(30000n)
    // 現金相殺累計 = 6,000 + 4,000 = 10,000円
    expect(journal.closingBalances.cash).toBe(10000n)
    // 12月後半の翌年1月着金分 = 6,000円（振込 5,780 + 振込手数料 220）
    expect(journal.closingBalances.receivable).toBe(6000n)
    // 2025年内の振込は4月前半の1回のみ（振込手数料 220円）
    expect(bankEvents).toHaveLength(1)
    expect(journal.closingBalances.transferFee).toBe(220n)
    // 預り金は毎期相殺されて期末残高 0 円
    expect(journal.closingBalances.depositsHeld).toBe(0n)
  })

  it('省略記帳モード (omitCashOffsetAsCashSale=true) でも全科目の期末残高が原則記帳と1円単位で一致する', () => {
    const standard = buildDmcJournal(DUMMY_STATEMENTS, { year: 2025, dmcSettings: { omitCashOffsetAsCashSale: false } })
    const omitted = buildDmcJournal(DUMMY_STATEMENTS, { year: 2025, dmcSettings: { omitCashOffsetAsCashSale: true } })

    expect(omitted.journal.closingBalances).toEqual(standard.journal.closingBalances)
    expect(omitted.journal.entries.length).toBeLessThan(standard.journal.entries.length)
    const usesDepositsHeld = omitted.journal.entries.some(
      e => e.debit.some(l => l.account === 'depositsHeld') || e.credit.some(l => l.account === 'depositsHeld'),
    )
    expect(usesDepositsHeld).toBe(false)
  })

  it('中間仕訳 ON 時に未収入金で計上され、4会計ソフトへエラー0でCSV書き出しできる', () => {
    const { journal } = buildDmcJournal(DUMMY_STATEMENTS, {
      year: 2025,
      useIntermediateAccount: true,
    })

    expect(journal.closingBalances.bankTransit).toBe(13780n)
    expect(journal.closingBalances.receivable).toBe(6000n)

    for (const formatId of ['yayoi', 'freee', 'moneyforward', 'freeway'] as const) {
      const format = getExportFormat(formatId)
      const ctx = createExportContext({
        year: 2025,
        monthTag: 'all',
        accounts: journal.accounts,
        excludeBank: true,
        taxMode: 'taxable',
        simplifiedClass: '5',
        bankAccountName: '普通預金',
        useSubAccounts: false,
        accountAliases: formatId === 'yayoi' ? { bankTransit: '未収金', sales: '売上高' } : formatId === 'freeway' ? {} : { sales: '売上高' },
        subAccounts: {},
        freewayCompanyCode: '0',
        freewayAccountCodes: defaultFreewayAccountCodes,
      })
      const result = runExport(format, journal.entries, ctx)

      expect(result.issues, `${formatId} export issues`).toEqual([])
      expect(result.warnings, `${formatId} export warnings`).toEqual([])
      expect(result.rows.length).toBeGreaterThan(0)
      expect(result.excludedEntryCount).toBe(0)
    }
  })
})
