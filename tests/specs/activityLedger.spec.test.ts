import { describe, expect, it } from 'vitest'
import {
  analyzeJournalPatterns,
  ChartOfAccounts,
  initialCommonLedgerSettings,
  Journal,
  posting,
  runPeriodBookkeeping,
  type Activity,
  type BalanceMap,
  type GenericOffsetMode,
  type JournalEntry,
} from '../../src/domain/ledger/index.ts'
import {
  assertFourSoftwareExports,
  assertJournalDoubleEntryInvariants,
} from './support/assertions.ts'
import { loadSyntheticDataset } from './support/datasetLoader.ts'
import {
  buildLedgerActivities,
  type LedgerCaseDataset,
  type LedgerDatasetsFile,
} from './support/ledgerBuilder.ts'

const ledgerData = loadSyntheticDataset<LedgerDatasetsFile>('ledger_datasets.json')

function getCase(id: string): LedgerCaseDataset {
  const found = ledgerData.cases.find(c => c.id === id)
  if (!found) throw new Error(`Missing ledger case: ${id}`)
  return found
}

function runCase(
  c: LedgerCaseDataset,
  overrides?: { offsetMode?: GenericOffsetMode; cashSale?: boolean; useIntermediateAccount?: boolean },
) {
  const { activities, oracle } = buildLedgerActivities(c.periods, c.year, c.openingBalances)
  return runPeriodBookkeeping(
    {
      year: c.year,
      settings: initialCommonLedgerSettings({
        descriptionTag: '',
        accountNames: c.accountNames ?? {},
      }),
      defaultDescriptionTag: '',
      openingBalances: oracle.openingBalances,
    },
    () => ({ activities, issues: [] }),
    {
      offsetMode: overrides?.offsetMode ?? c.offsetMode,
      omissions: {
        cashSale: overrides?.cashSale ?? c.cashSale,
        useIntermediateAccount: overrides?.useIntermediateAccount ?? c.useIntermediateAccount,
      },
      cutoff: c.cutoff,
      unsettledOpeningPeriodKey: c.unsettledOpeningPeriodKey,
    },
  )
}

interface BoundarySpecCase {
  specId: string
  opening?: Partial<BalanceMap>
  events: Array<{
    date: string
    label: string
    sales?: bigint
    cashReceived?: bigint
    bankDeposit?: bigint
    transferFee?: bigint
    bankReturn?: bigint
  }>
  expectedClosing: Partial<Record<keyof BalanceMap, bigint>>
  expectedLastEntry: {
    debit: Array<[string, bigint]>
    credit: Array<[string, bigint]>
    needsReview?: boolean
  }
}

function runBoundarySpec(spec: BoundarySpecCase) {
  const period = { key: spec.specId, start: '2025-04-01', end: '2025-04-07', label: spec.specId }
  const activities: Activity[] = spec.events.map((ev, idx) => ({
    id: `${spec.specId}:${idx}`,
    date: ev.date,
    period,
    label: ev.label,
    amounts: {
      sales: ev.sales ?? 0n,
      cashReceived: ev.cashReceived ?? 0n,
      bankDeposit: ev.bankDeposit ?? 0n,
      transferFee: ev.transferFee ?? 0n,
      bankReturn: ev.bankReturn ?? 0n,
    },
  }))
  return runPeriodBookkeeping(
    {
      year: 2025,
      settings: initialCommonLedgerSettings({ descriptionTag: '' }),
      defaultDescriptionTag: '',
      openingBalances: spec.opening,
    },
    () => ({ activities, issues: [] }),
    {
      offsetMode: 'period',
      omissions: { cashSale: false, useIntermediateAccount: false },
    },
  )
}

const BOUNDARY_SPECS: readonly BoundarySpecCase[] = [
  // Activity 1: 売上のみ
  {
    specId: 'L-1-1-1',
    events: [{ date: '2025-04-07', label: '売上', sales: 1200n }],
    expectedClosing: { receivable: 1200n, sales: 1200n },
    expectedLastEntry: { debit: [['receivable', 1200n]], credit: [['sales', 1200n]] },
  },
  {
    specId: 'L-1-2-1',
    opening: { depositsHeld: 500n },
    events: [{ date: '2025-04-07', label: '売上', sales: 1200n }],
    expectedClosing: { receivable: 700n, depositsHeld: 0n },
    expectedLastEntry: { debit: [['depositsHeld', 500n]], credit: [['receivable', 500n]] },
  },
  {
    specId: 'L-1-2-2',
    opening: { depositsHeld: 500n },
    events: [{ date: '2025-04-07', label: '売上', sales: 500n }],
    expectedClosing: { receivable: 0n, depositsHeld: 0n },
    expectedLastEntry: { debit: [['depositsHeld', 500n]], credit: [['receivable', 500n]] },
  },
  {
    specId: 'L-1-2-3',
    opening: { depositsHeld: 1800n },
    events: [{ date: '2025-04-07', label: '売上', sales: 500n }],
    expectedClosing: { receivable: 0n, depositsHeld: 1300n },
    expectedLastEntry: { debit: [['depositsHeld', 500n]], credit: [['receivable', 500n]] },
  },

  // Activity 2: 売上＋現金受取（前提 2-1: 残高なし）
  {
    specId: 'L-2-1-1',
    events: [{ date: '2025-04-07', label: '売上現金', sales: 1800n, cashReceived: 1000n }],
    expectedClosing: { cash: 1000n, receivable: 800n, depositsHeld: 0n },
    expectedLastEntry: { debit: [['depositsHeld', 1000n]], credit: [['receivable', 1000n]] },
  },
  {
    specId: 'L-2-1-2',
    events: [{ date: '2025-04-07', label: '売上現金', sales: 900n, cashReceived: 900n }],
    expectedClosing: { cash: 900n, receivable: 0n, depositsHeld: 0n },
    expectedLastEntry: { debit: [['depositsHeld', 900n]], credit: [['receivable', 900n]] },
  },
  {
    specId: 'L-2-1-3',
    events: [{ date: '2025-04-07', label: '売上現金', sales: 700n, cashReceived: 2500n }],
    expectedClosing: { cash: 2500n, receivable: 0n, depositsHeld: 1800n },
    expectedLastEntry: { debit: [['depositsHeld', 700n]], credit: [['receivable', 700n]] },
  },

  // Activity 2: 前提 2-2（当期売掛金あり）
  {
    specId: 'L-2-2-1',
    events: [
      { date: '2025-04-03', label: '当期売掛', sales: 1200n },
      { date: '2025-04-07', label: '現金超過', sales: 700n, cashReceived: 1500n },
    ],
    expectedClosing: { cash: 1500n, receivable: 400n, depositsHeld: 0n },
    expectedLastEntry: { debit: [['depositsHeld', 1500n]], credit: [['receivable', 1500n]] },
  },
  {
    specId: 'L-2-2-2',
    events: [
      { date: '2025-04-03', label: '当期売掛', sales: 800n },
      { date: '2025-04-07', label: '現金超過', sales: 700n, cashReceived: 1500n },
    ],
    expectedClosing: { cash: 1500n, receivable: 0n, depositsHeld: 0n },
    expectedLastEntry: { debit: [['depositsHeld', 1500n]], credit: [['receivable', 1500n]] },
  },
  {
    specId: 'L-2-2-3',
    events: [
      { date: '2025-04-03', label: '当期売掛', sales: 800n },
      { date: '2025-04-07', label: '現金超過', sales: 700n, cashReceived: 2500n },
    ],
    expectedClosing: { cash: 2500n, receivable: 0n, depositsHeld: 1000n },
    expectedLastEntry: { debit: [['depositsHeld', 1500n]], credit: [['receivable', 1500n]] },
  },

  // Activity 2: 前提 2-3（当期仮払金あり）
  {
    specId: 'L-2-3-1',
    events: [
      { date: '2025-04-02', label: '過剰送金', bankReturn: 5000n },
      { date: '2025-04-07', label: '現金超過', sales: 7000n, cashReceived: 10000n },
    ],
    expectedClosing: { cash: 10000n, receivable: 0n, advance: 2000n, depositsHeld: 0n },
    expectedLastEntry: { debit: [['depositsHeld', 3000n]], credit: [['advance', 3000n]] },
  },
  {
    specId: 'L-2-3-2',
    events: [
      { date: '2025-04-02', label: '過剰送金', bankReturn: 3000n },
      { date: '2025-04-07', label: '現金超過', sales: 7000n, cashReceived: 10000n },
    ],
    expectedClosing: { cash: 10000n, receivable: 0n, advance: 0n, depositsHeld: 0n },
    expectedLastEntry: { debit: [['depositsHeld', 3000n]], credit: [['advance', 3000n]] },
  },
  {
    specId: 'L-2-3-3',
    events: [
      { date: '2025-04-02', label: '過剰送金', bankReturn: 2000n },
      { date: '2025-04-07', label: '現金超過', sales: 7000n, cashReceived: 10000n },
    ],
    expectedClosing: { cash: 10000n, receivable: 0n, advance: 0n, depositsHeld: 1000n },
    expectedLastEntry: { debit: [['depositsHeld', 2000n]], credit: [['advance', 2000n]] },
  },

  // Activity 2: 前提 2-4（当期売掛金＋仮払金あり：売掛金 → 仮払金 順）
  {
    specId: 'L-2-4-1',
    events: [
      { date: '2025-04-02', label: '過剰送金', bankReturn: 500n },
      { date: '2025-04-03', label: '当期売掛', sales: 800n },
      { date: '2025-04-07', label: '余剰現金', sales: 700n, cashReceived: 1600n },
    ],
    expectedClosing: { cash: 1600n, receivable: 0n, advance: 400n, depositsHeld: 0n },
    expectedLastEntry: { debit: [['depositsHeld', 100n]], credit: [['advance', 100n]] },
  },
  {
    specId: 'L-2-4-2',
    events: [
      { date: '2025-04-02', label: '過剰送金', bankReturn: 500n },
      { date: '2025-04-03', label: '当期売掛', sales: 800n },
      { date: '2025-04-07', label: '余剰現金', sales: 700n, cashReceived: 2500n },
    ],
    expectedClosing: { cash: 2500n, receivable: 0n, advance: 0n, depositsHeld: 500n },
    expectedLastEntry: { debit: [['depositsHeld', 500n]], credit: [['advance', 500n]] },
  },

  // Activity 2: 前提 2-5（預り金あり）
  {
    specId: 'L-2-5-1',
    opening: { depositsHeld: 300n },
    events: [{ date: '2025-04-07', label: '報酬余剰', sales: 1800n, cashReceived: 1000n }],
    expectedClosing: { receivable: 500n, depositsHeld: 0n },
    expectedLastEntry: { debit: [['depositsHeld', 1300n]], credit: [['receivable', 1300n]] },
  },
  {
    specId: 'L-2-5-2',
    opening: { depositsHeld: 800n },
    events: [{ date: '2025-04-07', label: '報酬余剰', sales: 1800n, cashReceived: 1000n }],
    expectedClosing: { receivable: 0n, depositsHeld: 0n },
    expectedLastEntry: { debit: [['depositsHeld', 1800n]], credit: [['receivable', 1800n]] },
  },
  {
    specId: 'L-2-5-3',
    opening: { depositsHeld: 1200n },
    events: [{ date: '2025-04-07', label: '報酬余剰', sales: 1800n, cashReceived: 1000n }],
    expectedClosing: { receivable: 0n, depositsHeld: 400n },
    expectedLastEntry: { debit: [['depositsHeld', 1800n]], credit: [['receivable', 1800n]] },
  },

  // Activity 3: 銀行入金
  {
    specId: 'L-3-1-1',
    events: [{ date: '2025-04-07', label: '過入金', bankDeposit: 500n }],
    expectedClosing: { bank: 500n, settlementReceipts: 500n },
    expectedLastEntry: { debit: [['bank', 500n]], credit: [['settlementReceipts', 500n]], needsReview: true },
  },
  {
    specId: 'L-3-2-1',
    opening: { receivable: 2000n },
    events: [{ date: '2025-04-07', label: '一部回収', bankDeposit: 1200n }],
    expectedClosing: { bank: 1200n, receivable: 800n },
    expectedLastEntry: { debit: [['bank', 1200n]], credit: [['receivable', 1200n]] },
  },
  {
    specId: 'L-3-2-2',
    opening: { receivable: 2000n },
    events: [{ date: '2025-04-07', label: '全額回収', bankDeposit: 2000n }],
    expectedClosing: { bank: 2000n, receivable: 0n },
    expectedLastEntry: { debit: [['bank', 2000n]], credit: [['receivable', 2000n]] },
  },
  {
    specId: 'L-3-2-3',
    opening: { receivable: 2000n },
    events: [{ date: '2025-04-07', label: '差額過入金', bankDeposit: 2500n }],
    expectedClosing: { bank: 2500n, receivable: 0n, settlementReceipts: 500n },
    expectedLastEntry: {
      debit: [['bank', 2500n]],
      credit: [['receivable', 2000n], ['settlementReceipts', 500n]],
      needsReview: true,
    },
  },
  {
    specId: 'L-3-3-1',
    opening: { receivable: 1500n, advance: 500n },
    events: [{ date: '2025-04-07', label: '複合一部回収', bankDeposit: 1800n }],
    expectedClosing: { bank: 1800n, receivable: 0n, advance: 200n },
    expectedLastEntry: { debit: [['bank', 1800n]], credit: [['receivable', 1500n], ['advance', 300n]] },
  },
  {
    specId: 'L-3-3-2',
    opening: { receivable: 1500n, advance: 500n },
    events: [{ date: '2025-04-07', label: '複合全額回収', bankDeposit: 2000n }],
    expectedClosing: { bank: 2000n, receivable: 0n, advance: 0n },
    expectedLastEntry: { debit: [['bank', 2000n]], credit: [['receivable', 1500n], ['advance', 500n]] },
  },
  {
    specId: 'L-3-3-3',
    opening: { receivable: 3000n, advance: 2000n },
    events: [{ date: '2025-04-07', label: '複合過入金', bankDeposit: 7000n }],
    expectedClosing: { bank: 7000n, receivable: 0n, advance: 0n, settlementReceipts: 2000n },
    expectedLastEntry: {
      debit: [['bank', 7000n]],
      credit: [['receivable', 3000n], ['advance', 2000n], ['settlementReceipts', 2000n]],
      needsReview: true,
    },
  },

  // Activity 4: 返還送金
  {
    specId: 'L-4-1-1',
    opening: { depositsHeld: 1800n },
    events: [{ date: '2025-04-07', label: '一部返済', bankReturn: 1000n }],
    expectedClosing: { depositsHeld: 800n },
    expectedLastEntry: { debit: [['depositsHeld', 1000n]], credit: [['bank', 1000n]] },
  },
  {
    specId: 'L-4-1-2',
    opening: { depositsHeld: 1800n },
    events: [{ date: '2025-04-07', label: '全額返済', bankReturn: 1800n }],
    expectedClosing: { depositsHeld: 0n },
    expectedLastEntry: { debit: [['depositsHeld', 1800n]], credit: [['bank', 1800n]] },
  },
  {
    specId: 'L-4-1-3',
    opening: { depositsHeld: 1300n },
    events: [{ date: '2025-04-07', label: '過剰送金', bankReturn: 1800n }],
    expectedClosing: { depositsHeld: 0n, advance: 500n },
    expectedLastEntry: {
      debit: [['depositsHeld', 1300n], ['advance', 500n]],
      credit: [['bank', 1800n]],
    },
  },
  {
    specId: 'L-4-2-1',
    events: [{ date: '2025-04-07', label: '全額過剰送金', bankReturn: 500n }],
    expectedClosing: { advance: 500n },
    expectedLastEntry: { debit: [['advance', 500n]], credit: [['bank', 500n]] },
  },

  // Activity 5: 振込手数料
  {
    specId: 'L-5-1-1',
    opening: { receivable: 220n },
    events: [{ date: '2025-04-07', label: '手数料ちょうど', transferFee: 220n }],
    expectedClosing: { receivable: 0n, transferFee: 220n, settlementReceipts: 0n },
    expectedLastEntry: { debit: [['transferFee', 220n]], credit: [['receivable', 220n]] },
  },
  {
    specId: 'L-5-1-2',
    opening: { receivable: 100n },
    events: [{ date: '2025-04-07', label: '手数料部分不足', transferFee: 220n }],
    expectedClosing: { receivable: 0n, transferFee: 220n, settlementReceipts: 120n },
    expectedLastEntry: {
      debit: [['transferFee', 220n]],
      credit: [['receivable', 100n], ['settlementReceipts', 120n]],
      needsReview: true,
    },
  },
  {
    specId: 'L-5-1-3',
    events: [{ date: '2025-04-07', label: '手数料全額不足', transferFee: 220n }],
    expectedClosing: { receivable: 0n, transferFee: 220n, settlementReceipts: 220n },
    expectedLastEntry: {
      debit: [['transferFee', 220n]],
      credit: [['settlementReceipts', 220n]],
      needsReview: true,
    },
  },
]

describe('Activity 仕訳パターン仕様 (docs/activity別仕訳パターン仕様.md)', () => {
  describe('第1部 L-1〜L-5 全32境界（残高および生成仕訳行の1対1検証）', () => {
    for (const spec of BOUNDARY_SPECS) {
      it(`${spec.specId}: 仕訳明細行・needsReview・期末残高が仕様表と完全一致`, () => {
        const { journal } = runBoundarySpec(spec)
        assertJournalDoubleEntryInvariants(journal)

        for (const [account, expectedBal] of Object.entries(spec.expectedClosing)) {
          expect(journal.closingBalances[account as keyof BalanceMap], `${spec.specId} ${account}`).toBe(expectedBal)
        }

        const last = journal.entries[journal.entries.length - 1]
        expect(last.debit.map(l => [l.account, l.amount])).toEqual(spec.expectedLastEntry.debit)
        expect(last.credit.map(l => [l.account, l.amount])).toEqual(spec.expectedLastEntry.credit)
        expect(Boolean(last.needsReview)).toBe(Boolean(spec.expectedLastEntry.needsReview))
      })
    }
  })

  it('L-VAR-CASH-SALE: 省略記帳時は預り金を経由せず 現金／売上 へ直接圧縮される', () => {
    const period = { key: 'cash-sale', start: '2025-04-01', end: '2025-04-07', label: 'cash-sale' }
    const { journal } = runPeriodBookkeeping(
      {
        year: 2025,
        settings: initialCommonLedgerSettings({ descriptionTag: '' }),
        defaultDescriptionTag: '',
      },
      () => ({
        activities: [
          {
            id: 'cs-1',
            date: '2025-04-07',
            period,
            label: '省略記帳確認',
            amounts: { sales: 1800n, cashReceived: 1000n, bankDeposit: 0n, transferFee: 0n, bankReturn: 0n },
          },
        ],
        issues: [],
      }),
      { offsetMode: 'immediate', omissions: { cashSale: true, useIntermediateAccount: false } },
    )

    assertJournalDoubleEntryInvariants(journal)
    expect(journal.entries).toHaveLength(2)
    expect(journal.entries[0].debit.map(l => [l.account, l.amount])).toEqual([['cash', 1000n]])
    expect(journal.entries[0].credit.map(l => [l.account, l.amount])).toEqual([['sales', 1000n]])
    expect(journal.entries[1].debit.map(l => [l.account, l.amount])).toEqual([['receivable', 800n]])
    expect(journal.entries[1].credit.map(l => [l.account, l.amount])).toEqual([['sales', 800n]])
  })

  it('L-2-3 / L-2-4: 現金預りによる仮払金相殺（売掛金→仮払金順・全モードで期末残高一致）', () => {
    for (const id of ['advance-offset-by-cash', 'receivable-then-advance-cash-offset'] as const) {
      const c = getCase(id)
      const base = runCase(c)
      assertJournalDoubleEntryInvariants(base.journal)
      expect(base.journal.entries.every(e => !e.needsReview)).toBe(true)

      for (const mode of [
        { offsetMode: 'period', cashSale: false },
        { offsetMode: 'immediate', cashSale: false },
        { offsetMode: 'immediate', cashSale: true },
      ] as const) {
        const alt = runCase(c, mode)
        expect(alt.journal.closingBalances).toEqual(base.journal.closingBalances)
      }
    }
  })

  it('L-3-3-1/2: 売掛金＋仮払金の複合銀行回収と4ソフトCSV出力', () => {
    const c = getCase('compound-bank-deposit-receivable-and-advance')
    const { journal } = runCase(c)
    assertJournalDoubleEntryInvariants(journal)
    expect(journal.closingBalances.receivable).toBe(0n)
    expect(journal.closingBalances.advance).toBe(0n)
    assertFourSoftwareExports(journal, c.year, false)
    assertFourSoftwareExports(runCase(c, { useIntermediateAccount: true }).journal, c.year, true)
  })

  it('L-VAR-HOUSEHOLD: 家計口座（事業主貸/事業主借）への分離と4ソフトCSV出力', () => {
    const c = getCase('household-bank-accounts-split')
    const direct = runCase(c)
    assertJournalDoubleEntryInvariants(direct.journal)
    expect(direct.journal.entries.every(e => !e.needsReview)).toBe(true)
    expect(direct.journal.closingBalances.bankIn).toBe(12000n)
    expect(direct.journal.closingBalances.bankOut).toBe(3000n)
    assertFourSoftwareExports(direct.journal, c.year, false)
    assertFourSoftwareExports(runCase(c, { useIntermediateAccount: true }).journal, c.year, true)
  })

  it('EdgeCaseKind coverage: 現行本番の主要5種発火 ＋ overpayment 直接分類確認', () => {
    const allEntries: JournalEntry[] = []
    let accounts = initialCommonLedgerSettings().accountNames

    for (const c of ledgerData.cases) {
      const { journal } = runCase(c)
      allEntries.push(...journal.entries)
      accounts = journal.accounts as never
    }

    const summary = analyzeJournalPatterns(allEntries, accounts as never)
    const detectedKinds = new Set(summary.allPatterns.map(p => p.edgeKind).filter(Boolean))
    for (const required of [
      'needs-review',
      'advance-increase',
      'advance-decrease',
      'deposit-increase',
      'deposit-decrease',
    ]) {
      expect(detectedKinds.has(required as never), `missing EdgeCaseKind ${required}`).toBe(true)
    }

    // overpayment 分類は needsReview=false かつ settlementReceipts を含む仕訳で発火する
    const chart = new ChartOfAccounts()
    const j = new Journal({
      year: 2025,
      chart,
      settings: initialCommonLedgerSettings({ descriptionTag: '' }),
      openingBalances: chart.createZeroBalances(),
      issues: [],
    })
    j.post({ date: '2025-04-07' }, '仮受金直接仕訳', [posting('bank', 500n)], [posting('settlementReceipts', 500n)])
    const manualSummary = analyzeJournalPatterns(j.entries, chart.accounts)
    expect(manualSummary.errorPatterns.some(p => p.edgeKind === 'overpayment')).toBe(true)
  })
})
