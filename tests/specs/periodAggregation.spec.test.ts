import { describe, expect, it } from 'vitest'
import { buildDmcJournal } from '../../src/domain/dmc/index.ts'
import {
  buildMonthlyBalanceTrendRows,
  buildPeriodTrialBalance,
  ChartOfAccounts,
  initialCommonLedgerSettings,
  Journal,
  posting,
  runPeriodBookkeeping,
  type GenericOffsetMode,
} from '../../src/domain/ledger/index.ts'
import { buildRocketNowJournal } from '../../src/domain/rocketnow/index.ts'
import { buildUberPdfJournal } from '../../src/domain/uberPdf/index.ts'
import {
  assertFourSoftwareExports,
  assertJournalDoubleEntryInvariants,
  assertNormalTimelineBalances,
  assertTrialBalanceContinuity,
} from './support/assertions.ts'
import { loadSyntheticDataset } from './support/datasetLoader.ts'
import {
  buildLedgerActivities,
  computeMultiYearLedgerOracle,
  type LedgerCaseDataset,
  type LedgerDatasetsFile,
  type LedgerTimelineDataset,
} from './support/ledgerBuilder.ts'
import {
  buildDmcStatements,
  buildRocketNowStatements,
  buildUberStatements,
  type ServiceDatasetsFile,
} from './support/serviceBuilder.ts'

const ledgerData = loadSyntheticDataset<LedgerDatasetsFile>('ledger_datasets.json')
const serviceData = loadSyntheticDataset<ServiceDatasetsFile>('service_datasets.json')

function getTimeline(id: string): LedgerTimelineDataset {
  const found = ledgerData.timelines.find(t => t.id === id)
  if (!found) throw new Error(`Missing timeline: ${id}`)
  return found
}

function getCase(id: string): LedgerCaseDataset {
  const found = ledgerData.cases.find(c => c.id === id)
  if (!found) throw new Error(`Missing case: ${id}`)
  return found
}

const MODES: readonly { offsetMode: GenericOffsetMode; cashSale: boolean }[] = [
  { offsetMode: 'period', cashSale: false },
  { offsetMode: 'immediate', cashSale: false },
  { offsetMode: 'immediate', cashSale: true },
]

describe('締め・集計単位仕様 (docs/締め・集計単位仕様.md)', () => {
  it('P-CLOSE-1: 10期間タイムラインの全6モードで独立オラクル一致・残高一致・4ソフトCSV出力成功', () => {
    const scenario = getTimeline('ledger-2025-weekly-10p')
    const { activities, oracle } = buildLedgerActivities(
      scenario.periods,
      scenario.year,
      scenario.openingBalances,
    )

    const snapshots: Record<string, bigint>[] = []

    for (const mode of MODES) {
      for (const useIntermediateAccount of [false, true]) {
        const { journal, bankEvents } = runPeriodBookkeeping(
          {
            year: scenario.year,
            settings: initialCommonLedgerSettings({ descriptionTag: '' }),
            defaultDescriptionTag: '',
            openingBalances: oracle.openingBalances,
          },
          () => ({ activities, issues: [] }),
          {
            offsetMode: mode.offsetMode,
            omissions: { cashSale: mode.cashSale, useIntermediateAccount },
          },
        )

        assertJournalDoubleEntryInvariants(journal)
        assertNormalTimelineBalances(journal)
        expect(journal.closingBalances.sales).toBe(oracle.sales)
        expect(journal.closingBalances.cash).toBe(oracle.cash)
        expect(journal.closingBalances.transferFee).toBe(oracle.transferFee)

        const actualBankIn = BigInt(bankEvents.filter(e => e.kind === '入金').reduce((a, e) => a + e.amount, 0))
        const actualBankOut = BigInt(bankEvents.filter(e => e.kind === '返還送金').reduce((a, e) => a + e.amount, 0))
        expect(actualBankIn).toBe(oracle.bankIn)
        expect(actualBankOut).toBe(oracle.bankOut)

        const actualNet =
          journal.closingBalances.receivable
          + journal.closingBalances.advance
          - journal.closingBalances.depositsHeld
        expect(actualNet).toBe(oracle.expectedNetBalance)

        assertFourSoftwareExports(journal, scenario.year, useIntermediateAccount)
        snapshots.push({
          sales: journal.closingBalances.sales,
          cash: journal.closingBalances.cash,
          transferFee: journal.closingBalances.transferFee,
          receivable: journal.closingBalances.receivable,
          depositsHeld: journal.closingBalances.depositsHeld,
          advance: journal.closingBalances.advance,
        })
      }
    }

    for (const snap of snapshots) {
      expect(snap).toEqual(snapshots[0])
    }
  })

  it('P-CLOSE-2: payoutSnapshot() により前期間の売掛金・仮払金は当期間の現金超過で相殺されない', () => {
    const cRec = getCase('payout-lock-prevents-cross-period-offset')
    const dRec = buildLedgerActivities(cRec.periods, cRec.year, cRec.openingBalances)
    const rRec = runPeriodBookkeeping(
      {
        year: cRec.year,
        settings: initialCommonLedgerSettings({ descriptionTag: '' }),
        defaultDescriptionTag: '',
        openingBalances: dRec.oracle.openingBalances,
      },
      () => ({ activities: dRec.activities, issues: [] }),
      {
        offsetMode: cRec.offsetMode,
        omissions: { cashSale: cRec.cashSale, useIntermediateAccount: cRec.useIntermediateAccount },
      },
    )
    assertJournalDoubleEntryInvariants(rRec.journal)
    expect(rRec.journal.entries.every(e => !e.needsReview)).toBe(true)
    expect(rRec.journal.closingBalances.receivable).toBe(0n)
    expect(rRec.journal.closingBalances.depositsHeld).toBe(3000n)

    const cAdv = getCase('advance-lock-across-periods')
    const dAdv = buildLedgerActivities(cAdv.periods, cAdv.year, cAdv.openingBalances)
    const rAdv = runPeriodBookkeeping(
      {
        year: cAdv.year,
        settings: initialCommonLedgerSettings({ descriptionTag: '' }),
        defaultDescriptionTag: '',
        openingBalances: dAdv.oracle.openingBalances,
      },
      () => ({ activities: dAdv.activities, issues: [] }),
      {
        offsetMode: cAdv.offsetMode,
        omissions: { cashSale: cAdv.cashSale, useIntermediateAccount: cAdv.useIntermediateAccount },
      },
    )
    assertJournalDoubleEntryInvariants(rAdv.journal)
    expect(rAdv.journal.closingBalances.advance).toBe(4000n)
    expect(rAdv.journal.closingBalances.depositsHeld).toBe(3000n)
  })

  it('P-CLOSE-3: cutoff 境界（close > cutoff 保留、close === cutoff 実行、immediate 非影響）', () => {
    const c = getCase('cutoff-defers-period-offset')
    const { activities, oracle } = buildLedgerActivities(c.periods, c.year, c.openingBalances)

    // close(2000) > cutoff(1000): 保留
    const deferred = runPeriodBookkeeping(
      {
        year: c.year,
        settings: initialCommonLedgerSettings({ descriptionTag: '' }),
        defaultDescriptionTag: '',
        openingBalances: oracle.openingBalances,
      },
      () => ({ activities, issues: [] }),
      {
        offsetMode: 'period',
        omissions: { cashSale: false, useIntermediateAccount: false },
        cutoff: 1000,
      },
    )
    expect(deferred.journal.closingBalances.receivable).toBe(10000n)
    expect(deferred.journal.closingBalances.depositsHeld).toBe(4000n)

    // close(2000) === cutoff(2000): 相殺実行
    const exact = runPeriodBookkeeping(
      {
        year: c.year,
        settings: initialCommonLedgerSettings({ descriptionTag: '' }),
        defaultDescriptionTag: '',
        openingBalances: oracle.openingBalances,
      },
      () => ({ activities, issues: [] }),
      {
        offsetMode: 'period',
        omissions: { cashSale: false, useIntermediateAccount: false },
        cutoff: 2000,
      },
    )
    expect(exact.journal.closingBalances.receivable).toBe(6000n)
    expect(exact.journal.closingBalances.depositsHeld).toBe(0n)

    // immediate モード時は cutoff の影響を受けない
    const imm = runPeriodBookkeeping(
      {
        year: c.year,
        settings: initialCommonLedgerSettings({ descriptionTag: '' }),
        defaultDescriptionTag: '',
        openingBalances: oracle.openingBalances,
      },
      () => ({ activities, issues: [] }),
      {
        offsetMode: 'immediate',
        omissions: { cashSale: false, useIntermediateAccount: false },
        cutoff: 1000,
      },
    )
    expect(imm.journal.closingBalances.receivable).toBe(6000n)
    expect(imm.journal.closingBalances.depositsHeld).toBe(0n)
  })

  it('P-CLOSE-4: unsettledOpeningPeriodKey 指定期間のみ期首売掛金・仮払金のロックを解除して相殺する', () => {
    const c = getCase('unsettled-opening-period-unlock')
    const { activities, oracle } = buildLedgerActivities(c.periods, c.year, c.openingBalances)
    const { journal } = runPeriodBookkeeping(
      {
        year: c.year,
        settings: initialCommonLedgerSettings({ descriptionTag: '' }),
        defaultDescriptionTag: '',
        openingBalances: oracle.openingBalances,
      },
      () => ({ activities, issues: [] }),
      {
        offsetMode: c.offsetMode,
        omissions: { cashSale: c.cashSale, useIntermediateAccount: c.useIntermediateAccount },
        unsettledOpeningPeriodKey: c.unsettledOpeningPeriodKey,
      },
    )
    assertJournalDoubleEntryInvariants(journal)
    expect(journal.closingBalances.receivable).toBe(6000n)
    expect(journal.closingBalances.depositsHeld).toBe(0n)

    // 仮払金の期首ロック解除
    const advUnlock = runPeriodBookkeeping(
      {
        year: 2025,
        settings: initialCommonLedgerSettings({ descriptionTag: '' }),
        defaultDescriptionTag: '',
        openingBalances: { advance: 4000n },
      },
      () => ({
        activities: [
          {
            id: 'au-1',
            date: '2025-01-04',
            period: { key: 'AU1', start: '2025-01-01', end: '2025-01-05', label: 'AU1' },
            label: '期首仮払相殺',
            amounts: { sales: 0n, cashReceived: 3000n, bankDeposit: 0n, transferFee: 0n, bankReturn: 0n },
          },
        ],
        issues: [],
      }),
      {
        offsetMode: 'period',
        omissions: { cashSale: false, useIntermediateAccount: false },
        unsettledOpeningPeriodKey: 'AU1',
      },
    )
    expect(advUnlock.journal.closingBalances.advance).toBe(1000n)
    expect(advUnlock.journal.closingBalances.depositsHeld).toBe(0n)
  })

  it('P-MONTH-1: 12ヶ月の月次売上合計 === 年間売上、月別残高推移の12月末 === 期末残高', () => {
    const scenario = getTimeline('ledger-2025-weekly-10p')
    const { activities, oracle } = buildLedgerActivities(
      scenario.periods,
      scenario.year,
      scenario.openingBalances,
    )
    const { journal } = runPeriodBookkeeping(
      {
        year: scenario.year,
        settings: initialCommonLedgerSettings({ descriptionTag: '' }),
        defaultDescriptionTag: '',
        openingBalances: oracle.openingBalances,
      },
      () => ({ activities, issues: [] }),
      { offsetMode: 'period', omissions: { cashSale: false, useIntermediateAccount: true } },
    )

    let monthlySalesSum = 0n
    for (let m = 1; m <= 12; m++) {
      for (const entry of journal.entriesForMonths([m])) {
        for (const line of entry.credit) {
          if (line.account === 'sales') monthlySalesSum += line.amount
        }
      }
    }
    expect(monthlySalesSum).toBe(journal.closingBalances.sales)

    const chart = new ChartOfAccounts()
    const trends = buildMonthlyBalanceTrendRows(
      [{ openingBalances: journal.openingBalances, journal }],
      chart,
      chart.accounts,
    )
    for (const accountId of chart.order) {
      expect(trends.find(r => r.id === accountId)?.months[11], `12月末残高 ${accountId}`).toBe(
        journal.closingBalances[accountId],
      )
    }
    // 取引空白月（4〜11月）でも前月末残高が維持される
    const recMonths = trends.find(r => r.id === 'receivable')!.months
    expect(recMonths[3]).toBe(recMonths[2])
    expect(recMonths[10]).toBe(recMonths[2])

    // periodEnd が月を跨ぐ仕訳でも単一月に帰属し、1〜12月合計で二重計上されない
    const crossMonthJournal = new Journal({
      year: 2025,
      chart,
      settings: initialCommonLedgerSettings({ descriptionTag: '' }),
      openingBalances: chart.createZeroBalances(),
      issues: [],
    })
    crossMonthJournal.post(
      { date: '2025-08-25', periodEnd: '2025-09-01' },
      '期間末帰属テスト',
      [posting('receivable', 5000n)],
      [posting('sales', 5000n)],
    )
    expect(crossMonthJournal.entriesForMonths([8])).toHaveLength(0)
    expect(crossMonthJournal.entriesForMonths([9])).toHaveLength(1)
    let crossSum = 0n
    for (let m = 1; m <= 12; m++) {
      for (const e of crossMonthJournal.entriesForMonths([m])) {
        for (const l of e.credit) {
          if (l.account === 'sales') crossSum += l.amount
        }
      }
    }
    expect(crossSum).toBe(crossMonthJournal.closingBalances.sales)
  })

  it('P-TB-1: 週次・半月次試算表の連続性・key一意性・インターリーブ集約・特殊残高/家計口座整合', () => {
    const weekly = getTimeline('ledger-2025-weekly-10p')
    const halfMonth = getTimeline('ledger-2025-half-month')

    for (const [scenario, granularity] of [
      [weekly, 'week'],
      [halfMonth, 'half-month'],
    ] as const) {
      const { activities, oracle } = buildLedgerActivities(
        scenario.periods,
        scenario.year,
        scenario.openingBalances,
      )
      for (const useIntermediateAccount of [false, true]) {
        const { journal } = runPeriodBookkeeping(
          {
            year: scenario.year,
            settings: initialCommonLedgerSettings({ descriptionTag: '' }),
            defaultDescriptionTag: '',
            openingBalances: oracle.openingBalances,
          },
          () => ({ activities, issues: [] }),
          { offsetMode: 'period', omissions: { cashSale: false, useIntermediateAccount } },
        )

        assertTrialBalanceContinuity(journal, granularity)
        const tb = buildPeriodTrialBalance(journal, granularity)
        if (useIntermediateAccount) {
          expect(tb.totals.bankIn).toBe(0n)
          expect(tb.totals.bankOut).toBe(0n)
          expect(tb.closing.bankTransit).toBe(oracle.bankIn)
          expect(tb.closing.bankReturnTransit).toBe(oracle.bankOut)
        } else {
          expect(tb.totals.bankIn).toBe(oracle.bankIn)
          expect(tb.totals.bankOut).toBe(oracle.bankOut)
        }
      }
    }

    // インターリーブする仕訳列＋要確認アラート＋家計口座（bankIn/bankOut分離）でも期間キーが分裂せず集計される
    const householdChart = new ChartOfAccounts({ bankIn: '事業主貸', bankOut: '事業主借' })
    const interleaved = new Journal({
      year: 2025,
      chart: householdChart,
      settings: initialCommonLedgerSettings({
        descriptionTag: '',
        accountNames: { bankIn: '事業主貸', bankOut: '事業主借' },
      }),
      openingBalances: householdChart.createZeroBalances(),
      issues: [],
    })
    interleaved.post(
      { date: '2025-04-10', periodEnd: '2025-04-15' },
      '4月前半売上',
      [posting('receivable', 10000n)],
      [posting('sales', 10000n)],
    )
    const alertEntry = interleaved.post(
      { date: '2025-04-12', periodEnd: '2025-04-30' },
      '4月後半過入金',
      [posting('bankIn', 12000n)],
      [posting('receivable', 10000n), posting('settlementReceipts', 2000n)],
    )
    alertEntry.needsReview = true
    interleaved.post(
      { date: '2025-04-14', periodEnd: '2025-04-15' },
      '4月前半返還送金',
      [posting('advance', 1500n)],
      [posting('bankOut', 1500n)],
    )

    assertTrialBalanceContinuity(interleaved, 'half-month')
    const tb = buildPeriodTrialBalance(interleaved, 'half-month')
    expect(tb.rows.map(r => r.key)).toEqual(['2025-04-early', '2025-04-late'])
    expect(tb.totals.bankIn).toBe(12000n)
    expect(tb.totals.bankOut).toBe(1500n)
    expect(tb.totals.reviewCount).toBe(1)
    expect(tb.rows[0].hasSpecialBalance).toBe(true) // advance > 0
    expect(tb.rows[0].hasAlert).toBe(false)
    expect(tb.rows[1].hasAlert).toBe(true) // needsReview & settlementReceipts > 0
  })

  it('P-YEAR-1: 対象年度以外のイベントは記帳しない', () => {
    const c = getCase('out-of-year-events-ignored')
    const { activities, oracle } = buildLedgerActivities(c.periods, c.year, c.openingBalances)
    const { journal } = runPeriodBookkeeping(
      {
        year: c.year,
        settings: initialCommonLedgerSettings({ descriptionTag: '' }),
        defaultDescriptionTag: '',
        openingBalances: oracle.openingBalances,
      },
      () => ({ activities, issues: [] }),
      { offsetMode: c.offsetMode, omissions: { cashSale: c.cashSale, useIntermediateAccount: c.useIntermediateAccount } },
    )
    expect(journal.entries).toHaveLength(0)
    expect(journal.closingBalances.sales).toBe(0n)
    expect(journal.closingBalances.receivable).toBe(0n)
  })

  describe('P-YEAR-2: 2年度連続不変条件（前年度期末残高 === 次年度期首残高・通算一致）', () => {
    it('Pure ledger: 2024期末残高（advance/receivable）を引き継いで2025を処理し、2年通算が一致', () => {
      const scenario = getTimeline('ledger-2024-2025-two-year')
      const y2024 = buildLedgerActivities(scenario.periods, 2024, scenario.openingBalances)
      const r2024 = runPeriodBookkeeping(
        {
          year: 2024,
          settings: initialCommonLedgerSettings({ descriptionTag: '' }),
          defaultDescriptionTag: '',
          openingBalances: y2024.oracle.openingBalances,
        },
        () => ({ activities: y2024.activities, issues: [] }),
        { offsetMode: 'period', omissions: { cashSale: false, useIntermediateAccount: true } },
      )
      assertNormalTimelineBalances(r2024.journal)

      const y2025 = buildLedgerActivities(scenario.periods, 2025, {})
      const r2025 = runPeriodBookkeeping(
        {
          year: 2025,
          settings: initialCommonLedgerSettings({ descriptionTag: '' }),
          defaultDescriptionTag: '',
          openingBalances: {
            receivable: r2024.journal.closingBalances.receivable,
            depositsHeld: r2024.journal.closingBalances.depositsHeld,
            advance: r2024.journal.closingBalances.advance,
          },
        },
        () => ({ activities: y2025.activities, issues: [] }),
        { offsetMode: 'period', omissions: { cashSale: false, useIntermediateAccount: true } },
      )
      assertNormalTimelineBalances(r2025.journal)

      const twoYearOracle = computeMultiYearLedgerOracle(scenario.periods, [2024, 2025], scenario.openingBalances)
      expect(r2024.journal.closingBalances.sales + r2025.journal.closingBalances.sales).toBe(twoYearOracle.sales)
      expect(r2024.journal.closingBalances.cash + r2025.journal.closingBalances.cash).toBe(twoYearOracle.cash)
      expect(
        r2025.journal.closingBalances.receivable
        + r2025.journal.closingBalances.advance
        - r2025.journal.closingBalances.depositsHeld,
      ).toBe(twoYearOracle.expectedNetBalance)
    })

    it('Pure ledger (マイナス純残高繰越): 2024期末にdepositsHeldが残る場合も2025へ引き継いで通算一致', () => {
      const scenario = getTimeline('two-year-negative-net-carryover')
      const y2024 = buildLedgerActivities(scenario.periods, 2024, scenario.openingBalances)
      const r2024 = runPeriodBookkeeping(
        {
          year: 2024,
          settings: initialCommonLedgerSettings({ descriptionTag: '' }),
          defaultDescriptionTag: '',
          openingBalances: y2024.oracle.openingBalances,
        },
        () => ({ activities: y2024.activities, issues: [] }),
        { offsetMode: 'period', omissions: { cashSale: false, useIntermediateAccount: true } },
      )
      expect(r2024.journal.closingBalances.depositsHeld).toBe(4000n)

      const y2025 = buildLedgerActivities(scenario.periods, 2025, {})
      const r2025 = runPeriodBookkeeping(
        {
          year: 2025,
          settings: initialCommonLedgerSettings({ descriptionTag: '' }),
          defaultDescriptionTag: '',
          openingBalances: {
            receivable: r2024.journal.closingBalances.receivable,
            depositsHeld: r2024.journal.closingBalances.depositsHeld,
            advance: r2024.journal.closingBalances.advance,
          },
        },
        () => ({ activities: y2025.activities, issues: [] }),
        { offsetMode: 'period', omissions: { cashSale: false, useIntermediateAccount: true } },
      )
      assertNormalTimelineBalances(r2025.journal)

      const twoYearOracle = computeMultiYearLedgerOracle(scenario.periods, [2024, 2025], scenario.openingBalances)
      expect(r2024.journal.closingBalances.sales + r2025.journal.closingBalances.sales).toBe(twoYearOracle.sales)
      expect(r2024.journal.closingBalances.cash + r2025.journal.closingBalances.cash).toBe(twoYearOracle.cash)
      expect(r2025.journal.closingBalances.receivable).toBe(0n)
      expect(r2025.journal.closingBalances.depositsHeld).toBe(0n)
    })

    it('Uber PDF (split): 2024期末純残高 === 2025自動推定期首純残高 かつ 2年通算一致', () => {
      const ds = serviceData.uber.find(u => u.id === 'two-year-split-continuity')!
      const allStmts = buildUberStatements(ds.weeks, ds.initialOpeningBalance)

      const stmts2024 = allStmts.filter(s => s.period!.startYear === 2024 || s.period!.endYear === 2024)
      const stmts2025 = allStmts.filter(s => s.period!.startYear === 2025 || s.period!.endYear === 2025)

      const r2024 = buildUberPdfJournal(stmts2024, { year: 2024, yearBoundaryMode: 'split', useIntermediateAccount: true })
      const r2025 = buildUberPdfJournal(stmts2025, { year: 2025, yearBoundaryMode: 'split', useIntermediateAccount: true })

      assertNormalTimelineBalances(r2024.journal)
      assertNormalTimelineBalances(r2025.journal)

      const net2024End =
        r2024.journal.closingBalances.receivable
        + r2024.journal.closingBalances.advance
        - r2024.journal.closingBalances.depositsHeld
      const net2025Start =
        r2025.journal.openingBalances.receivable
        + r2025.journal.openingBalances.advance
        - r2025.journal.openingBalances.depositsHeld
      expect(net2025Start).toBe(net2024End)

      expect(r2024.journal.closingBalances.sales + r2025.journal.closingBalances.sales).toBe(37800n)
      expect(r2024.journal.closingBalances.cash + r2025.journal.closingBalances.cash).toBe(10000n)
      expect(r2025.journal.closingBalances.receivable).toBe(0n)
    })

    it('Uber PDF (closing-date): 12/31が日曜の7日週(2023-12-25..2024-01-01)＋12月内振込で二重計上・期首過大推定しない', () => {
      const ds = serviceData.uber.find(u => u.id === 'closing-date-dec31-sunday-2023-2024')!
      const allStmts = buildUberStatements(ds.weeks, ds.initialOpeningBalance)
      const stmts2024 = allStmts.filter(s => s.period!.startYear === 2024 || s.period!.endYear === 2024)

      const r2023 = buildUberPdfJournal(allStmts, { year: 2023, yearBoundaryMode: 'closing-date', useIntermediateAccount: true })
      const r2024 = buildUberPdfJournal(stmts2024, { year: 2024, yearBoundaryMode: 'closing-date', useIntermediateAccount: true })

      // 2023年: 前週売上10,000円が12/25振込10,000円で回収済みとなり期末売掛金0円（年跨ぎ週売上は計上しない）
      expect(r2023.journal.closingBalances.sales).toBe(10000n)
      expect(r2023.journal.closingBalances.cash).toBe(0n)
      expect(r2023.journal.closingBalances.receivable).toBe(0n)

      // 2024年: 年跨ぎ週(openingBalance=10,000)から始まっても12/25振込済分を控除して期首売掛金0円と自動推定する
      expect(r2024.journal.openingBalances.receivable).toBe(r2023.journal.closingBalances.receivable)
      expect(r2024.journal.closingBalances.sales).toBe(23000n)
      expect(r2024.journal.closingBalances.cash).toBe(3000n)
      expect(r2024.journal.closingBalances.receivable).toBe(0n)
      expect(r2023.journal.closingBalances.sales + r2024.journal.closingBalances.sales).toBe(33000n)
    })

    it('DMC: 2024期末売掛金を2025期首へ引き継ぎ、要確認0・2年通算一致', () => {
      const ds = serviceData.dmc.find(d => d.id === 'two-year-carryover-continuity')!
      const stmts = buildDmcStatements(ds.statements)

      const r2024 = buildDmcJournal(stmts, { year: 2024, useIntermediateAccount: true })
      assertNormalTimelineBalances(r2024.journal)
      expect(r2024.journal.closingBalances.receivable).toBe(6000n)

      const r2025 = buildDmcJournal(stmts, {
        year: 2025,
        openingBalances: { receivable: r2024.journal.closingBalances.receivable },
        useIntermediateAccount: true,
      })
      assertNormalTimelineBalances(r2025.journal)
      expect(r2024.journal.closingBalances.sales + r2025.journal.closingBalances.sales).toBe(26000n)
      expect(r2025.journal.closingBalances.receivable).toBe(0n)
    })

    it('RocketNow: 2024期末売掛金を2025期首へ引き継ぎ、要確認0・2年通算一致', () => {
      const ds = serviceData.rocketnow.find(r => r.id === 'two-year-continuity')!
      const stmts = buildRocketNowStatements(ds.statements)

      const r2024 = buildRocketNowJournal(stmts, { year: 2024, useIntermediateAccount: true })
      assertNormalTimelineBalances(r2024.journal)
      expect(r2024.journal.closingBalances.sales).toBe(15000n)
      expect(r2024.journal.closingBalances.receivable).toBe(15000n)

      const r2025 = buildRocketNowJournal(stmts, {
        year: 2025,
        openingBalances: { receivable: r2024.journal.closingBalances.receivable },
        useIntermediateAccount: true,
      })
      assertNormalTimelineBalances(r2025.journal)
      expect(r2024.journal.closingBalances.sales + r2025.journal.closingBalances.sales).toBe(27000n)
      expect(r2025.journal.closingBalances.receivable).toBe(0n)
    })
  })
})
