import { describe, expect, it } from 'vitest'
import { buildDmcJournal } from '../../src/domain/dmc/index.ts'
import { buildRocketNowJournal } from '../../src/domain/rocketnow/index.ts'
import { buildUberPdfJournal } from '../../src/domain/uberPdf/index.ts'
import { assertJournalDoubleEntryInvariants } from './support/assertions.ts'
import { loadSyntheticDataset } from './support/datasetLoader.ts'
import {
  buildDmcStatements,
  buildRocketNowStatements,
  buildUberStatements,
  type DmcDatasetSpec,
  type RocketNowDatasetSpec,
  type ServiceDatasetsFile,
  type UberDatasetSpec,
} from './support/serviceBuilder.ts'

const data = loadSyntheticDataset<ServiceDatasetsFile>('service_datasets.json')

function uberSet(id: string): UberDatasetSpec {
  const found = data.uber.find(u => u.id === id)
  if (!found) throw new Error(`Missing uber dataset: ${id}`)
  return found
}

function dmcSet(id: string): DmcDatasetSpec {
  const found = data.dmc.find(d => d.id === id)
  if (!found) throw new Error(`Missing dmc dataset: ${id}`)
  return found
}

function rnSet(id: string): RocketNowDatasetSpec {
  const found = data.rocketnow.find(r => r.id === id)
  if (!found) throw new Error(`Missing rocketnow dataset: ${id}`)
  return found
}

describe('サービス別アダプタ契約 (docs/activity別仕訳パターン仕様.md 第2部)', () => {
  describe('Uber PDF adapter contracts (A-UBER-*)', () => {
    it('A-UBER-SPLIT-REFUND: 年跨ぎ split で非未払金 refund（正・負）を売上と前年残高に正しく算入する', () => {
      const ds = uberSet('year-boundary-split-non-arrears-refund')
      const stmts = buildUberStatements(ds.weeks, ds.initialOpeningBalance)

      const r2024 = buildUberPdfJournal(stmts, { year: 2024, yearBoundaryMode: 'split', useIntermediateAccount: true })
      assertJournalDoubleEntryInvariants(r2024.journal)
      expect(r2024.journal.openingBalances.receivable).toBe(1000n)
      expect(r2024.journal.closingBalances.sales).toBe(4300n)
      expect(r2024.bankEvents.filter(e => e.kind === '返還送金').reduce((a, e) => a + e.amount, 0)).toBe(1200)

      const r2025 = buildUberPdfJournal(stmts, { year: 2025, yearBoundaryMode: 'split', useIntermediateAccount: true })
      assertJournalDoubleEntryInvariants(r2025.journal)
      expect(r2025.journal.issues).toEqual([])
      expect(r2025.journal.openingBalances.receivable).toBe(6500n)
      expect(r2025.journal.closingBalances.sales).toBe(6500n)
      expect(r2025.journal.closingBalances.cash).toBe(3000n)
      expect(r2025.bankEvents.filter(e => e.kind === '返還送金').reduce((a, e) => a + e.amount, 0)).toBe(1500)
      expect(r2025.bankEvents.filter(e => e.kind === '入金').reduce((a, e) => a + e.amount, 0)).toBe(11500)
      expect(r2025.journal.closingBalances.receivable).toBe(0n)
    })

    it('A-UBER-CLOSING-DATE: closing-date モードで年跨ぎ週を週終了日の年度へ一括計上する', () => {
      const ds = uberSet('year-boundary-closing-date')
      const stmts = buildUberStatements(ds.weeks, ds.initialOpeningBalance)
      const { journal, bankEvents } = buildUberPdfJournal(stmts, {
        year: 2026,
        yearBoundaryMode: 'closing-date',
        useIntermediateAccount: true,
      })
      assertJournalDoubleEntryInvariants(journal)
      expect(journal.issues).toEqual([])
      expect(journal.closingBalances.sales).toBe(7000n)
      expect(journal.closingBalances.cash).toBe(10000n)
      expect(bankEvents.filter(e => e.kind === '返還送金').reduce((a, e) => a + e.amount, 0)).toBe(3000)
      expect(journal.closingBalances.receivable).toBe(0n)
      expect(journal.closingBalances.depositsHeld).toBe(0n)
    })

    it('A-UBER-NEG-SALES: マイナス売上（通常週・年跨ぎ split 週）で警告を発行し 0 円処理する', () => {
      const reg = uberSet('negative-sales-regular')
      const rReg = buildUberPdfJournal(buildUberStatements(reg.weeks, reg.initialOpeningBalance), { year: 2025 })
      expect(rReg.journal.closingBalances.sales).toBe(0n)
      expect(rReg.journal.issues).toHaveLength(1)
      expect(rReg.journal.issues[0].message).toContain('-1279円')

      const spl = uberSet('negative-sales-split')
      const rSpl = buildUberPdfJournal(buildUberStatements(spl.weeks, spl.initialOpeningBalance), {
        year: 2026,
        yearBoundaryMode: 'split',
      })
      expect(rSpl.journal.closingBalances.sales).toBe(0n)
      expect(rSpl.journal.issues).toHaveLength(1)
      expect(rSpl.journal.issues[0].message).toContain('-1200円')
    })

    it('A-UBER-SUNDAY: 7日スパン月跨ぎ週は日曜営業日の月へ帰属する', () => {
      const ds = uberSet('sunday-closing-month-boundary')
      const { journal } = buildUberPdfJournal(buildUberStatements(ds.weeks, ds.initialOpeningBalance), { year: 2025 })
      const augSales = journal
        .entriesForMonths([8])
        .reduce((a, e) => a + e.credit.filter(l => l.account === 'sales').reduce((s, l) => s + l.amount, 0n), 0n)
      expect(augSales).toBe(37971n)
    })

    it('A-UBER-AUTO-PAYOUT: 欠損週ギャップ・最終週の未振込残高を自動銀行振込補完する', () => {
      const ds = uberSet('auto-payout-missing-week-gap')
      const { journal, bankEvents } = buildUberPdfJournal(
        buildUberStatements(ds.weeks, ds.initialOpeningBalance),
        { year: 2025, useIntermediateAccount: true },
      )
      expect(journal.issues).toEqual([])
      expect(journal.closingBalances.sales).toBe(23000n)
      expect(bankEvents.filter(e => e.kind === '入金').reduce((a, e) => a + e.amount, 0)).toBe(23000)
      expect(journal.closingBalances.receivable).toBe(0n)
    })

    it('A-UBER-NEG-OPENING: マイナス期首残高を期首預り金として自動推定し売上と相殺する', () => {
      const ds = uberSet('negative-opening-balance-auto-estimate')
      const { journal, bankEvents } = buildUberPdfJournal(
        buildUberStatements(ds.weeks, ds.initialOpeningBalance),
        { year: 2025, useIntermediateAccount: true },
      )
      expect(journal.openingBalances.depositsHeld).toBe(2500n)
      expect(journal.closingBalances.sales).toBe(10000n)
      expect(bankEvents.filter(e => e.kind === '入金').reduce((a, e) => a + e.amount, 0)).toBe(7500)
      expect(journal.closingBalances.receivable).toBe(0n)
      expect(journal.closingBalances.depositsHeld).toBe(0n)
    })

    it('A-UBER-LEAP-2024: うるう年・1/1月曜年の週境界を正しく処理する', () => {
      const ds = uberSet('leap-year-2024-monday-jan1')
      const { journal, bankEvents } = buildUberPdfJournal(
        buildUberStatements(ds.weeks, ds.initialOpeningBalance),
        { year: 2024, useIntermediateAccount: true },
      )
      expect(journal.issues).toEqual([])
      expect(journal.closingBalances.sales).toBe(20000n)
      expect(bankEvents.filter(e => e.kind === '入金').reduce((a, e) => a + e.amount, 0)).toBe(20000)
      const marSales = journal
        .entriesForMonths([3])
        .reduce((a, e) => a + e.credit.filter(l => l.account === 'sales').reduce((s, l) => s + l.amount, 0n), 0n)
      expect(marSales).toBe(9000n)
    })

    it('A-UBER-ISSUES: items欠落・重複期間・検算不一致・期間不明でそれぞれ適切な警告を発行する', () => {
      const missItems = uberSet('split-missing-items')
      const r1 = buildUberPdfJournal(buildUberStatements(missItems.weeks, missItems.initialOpeningBalance), {
        year: 2026,
        yearBoundaryMode: 'split',
      })
      expect(r1.journal.issues).toHaveLength(1)
      expect(r1.journal.issues[0].message).toContain('按分できません')

      const dup = uberSet('duplicate-period')
      const r2 = buildUberPdfJournal(buildUberStatements(dup.weeks, dup.initialOpeningBalance), { year: 2025 })
      expect(r2.journal.issues).toHaveLength(1)
      expect(r2.journal.issues[0].message).toContain('重複しています')
      expect(r2.journal.closingBalances.sales).toBe(10000n)

      const valFail = uberSet('validation-failed')
      const r3 = buildUberPdfJournal(buildUberStatements(valFail.weeks, valFail.initialOpeningBalance), { year: 2025 })
      expect(r3.journal.issues).toHaveLength(1)
      expect(r3.journal.issues[0].message).toContain('検算に不一致')

      const missPeriod = uberSet('missing-period')
      const r4 = buildUberPdfJournal(buildUberStatements(missPeriod.weeks, missPeriod.initialOpeningBalance), { year: 2025 })
      expect(r4.journal.issues).toHaveLength(1)
      expect(r4.journal.issues[0].message).toContain('対象期間を特定できない')
      expect(r4.journal.closingBalances.sales).toBe(0n)
    })
  })

  describe('DMC adapter contracts (A-DMC-*)', () => {
    it('A-DMC-AGG-ESTIMATE: 報酬4項目合算・符号変換・支払日推計と12月後半の翌年繰越', () => {
      const ds = dmcSet('reward-aggregation-and-payment-date-estimate')
      const { journal, bankEvents } = buildDmcJournal(buildDmcStatements(ds.statements), {
        year: 2025,
        useIntermediateAccount: true,
      })
      assertJournalDoubleEntryInvariants(journal)
      expect(journal.issues).toEqual([])
      expect(journal.closingBalances.sales).toBe(30000n)
      expect(journal.closingBalances.cash).toBe(10000n)
      expect(journal.closingBalances.transferFee).toBe(220n)
      expect(bankEvents.map(e => [e.settlementDate, e.amount])).toEqual([['2025-04-22', 13780]])
      expect(journal.closingBalances.receivable).toBe(6000n)
    })

    it('A-DMC-STATEMENT-DATE: 明示支払日の優先と不正過去日の推計フォールバック', () => {
      const ds = dmcSet('statement-date-explicit-and-invalid-fallback')
      const { journal, bankEvents } = buildDmcJournal(buildDmcStatements(ds.statements), {
        year: 2025,
        useIntermediateAccount: true,
      })
      expect(journal.issues).toEqual([])
      expect(bankEvents.map(e => e.settlementDate)).toEqual(['2025-04-25', '2025-05-07'])
    })

    it('A-DMC-ZERO-PAYOUT: 売上＝現金相殺ちょうどで振込0円・残高0円になる', () => {
      const ds = dmcSet('zero-payout-exact-cash-offset')
      const { journal, bankEvents } = buildDmcJournal(buildDmcStatements(ds.statements), {
        year: 2025,
        useIntermediateAccount: true,
      })
      expect(journal.issues).toEqual([])
      expect(journal.closingBalances.sales).toBe(5000n)
      expect(journal.closingBalances.cash).toBe(5000n)
      expect(bankEvents).toEqual([])
      expect(journal.closingBalances.receivable).toBe(0n)
    })

    it('A-DMC-LEAP-FEB: うるう年2月後半の締め日(2/29)と推計支払日(3/7)を正しく扱う', () => {
      const ds = dmcSet('leap-year-2024-feb-late')
      const { journal, bankEvents } = buildDmcJournal(buildDmcStatements(ds.statements), {
        year: 2024,
        useIntermediateAccount: true,
      })
      expect(journal.issues).toEqual([])
      expect(journal.closingBalances.sales).toBe(15000n)
      expect(bankEvents.map(e => e.settlementDate)).toEqual(['2024-03-07'])
    })

    it('A-DMC-ISSUES: 特殊調整項目・純粋売掛金差額・重複期間・期間不明の警告を発行する', () => {
      const adj = buildDmcJournal(buildDmcStatements(dmcSet('special-adjustments').statements), { year: 2025 })
      expect(adj.journal.issues).toHaveLength(2)
      expect(adj.journal.issues.some(i => i.message.includes('特殊調整項目'))).toBe(true)

      const mismatch = buildDmcJournal(buildDmcStatements(dmcSet('pure-receivable-mismatch').statements), { year: 2025 })
      expect(mismatch.journal.issues).toHaveLength(1)
      expect(mismatch.journal.issues[0].message).toContain('差額があります')

      const dup = buildDmcJournal(buildDmcStatements(dmcSet('duplicate-period').statements), { year: 2025 })
      expect(dup.journal.issues).toHaveLength(1)
      expect(dup.journal.issues[0].message).toContain('重複しています')
      expect(dup.journal.closingBalances.sales).toBe(10000n)

      const miss = buildDmcJournal(buildDmcStatements(dmcSet('missing-period').statements), { year: 2025 })
      expect(miss.journal.issues).toHaveLength(1)
      expect(miss.journal.issues[0].message).toContain('対象期間を特定できない')
      expect(miss.journal.closingBalances.sales).toBe(0n)
    })
  })

  describe('RocketNow adapter contracts (A-RN-*)', () => {
    it('A-RN-MULTI-AND-BOUNDARY: 同期間複数明細許容・支払日未定・前後年跨ぎを正しく処理する', () => {
      const ds = rnSet('multi-rows-same-period-and-year-boundary')
      const { journal, bankEvents } = buildRocketNowJournal(buildRocketNowStatements(ds.statements), {
        year: 2025,
        openingBalances: { receivable: 15000n },
        useIntermediateAccount: true,
      })
      assertJournalDoubleEntryInvariants(journal)
      expect(journal.issues).toEqual([])
      expect(journal.closingBalances.sales).toBe(44000n)
      expect(bankEvents.reduce((a, e) => a + e.amount, 0)).toBe(36000)
      expect(journal.closingBalances.receivable).toBe(23000n)
    })

    it('A-RN-ISSUES: 不正日付および開始日＞終了日で警告を発行する', () => {
      const ds = rnSet('invalid-dates')
      const { journal } = buildRocketNowJournal(buildRocketNowStatements(ds.statements), { year: 2025 })
      expect(journal.issues).toHaveLength(2)
      expect(journal.closingBalances.sales).toBe(0n)
    })
  })
})
