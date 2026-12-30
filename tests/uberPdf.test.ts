import { describe, expect, it } from 'vitest'
import {
  applyManualUberWeeklyEdit,
  buildUberPdfJournal,
  generateUberPdfYearWeeks,
  normalizeUberStencilResult,
  parseUberWeeklyPeriod,
  type UberPdfRawExtracted,
  type UberPdfTransformedResult,
  type UberWeeklyStatement,
} from '../src/domain/uberPdf/index.ts'

describe('Uber 週明細 PDF 正規化・検算', () => {
  it('通常週の pdfstencil 結果を正規化し、期間・金額・銀行振込日を抽出できる', () => {
    const stmt = normalizeUberStencilResult(
      {
        pageCount: 2,
        score: 1,
        extracted: {
          週ごとの概要: {
            開始日: '1月6日(月)',
            最終日: '1月12日(日)',
            開始残高: 0,
            売り上げ: 25000,
            過去の週のイベント: 0,
            返金と経費: 0,
            支払い: 25000,
            受け取った現金: 5000,
            振込額: 20000,
            最終残高: 0,
          },
          items: [
            { date: '1月8日', event: '2025年1月8日 Delivery', payout: 25000, payin: 0, total: 25000 },
            { date: '1月8日', event: '受け取った現金', payout: 0, payin: -5000, total: 20000 },
            { date: '1月14日', event: '銀行口座に振込', payout: 0, payin: -20000, total: 0 },
          ],
        },
        transformed: {
          summary: [{ date: '2025-01-12', type: '売上', category: '売り上げ', amount: 25000 }],
        },
        validations: [{ expr: 'ok', label: 'ok', ok: true, value: true }],
      },
      'statement.pdf',
    )

    expect(stmt.period).toEqual({
      periodKey: '2025-01-06..2025-01-12',
      startDate: '2025-01-06',
      endDate: '2025-01-12',
      startYear: 2025,
      endYear: 2025,
      crossesYearBoundary: false,
      rawPeriod: '1月6日(月)〜1月12日(日)',
    })
    expect(stmt.sales).toBe(25000)
    expect(stmt.cashReceived).toBe(5000)
    expect(stmt.bankTransfer).toBe(20000)
    expect(stmt.bankTransferDate).toBe('2025-01-14')
    expect(stmt.allValidationsPassed).toBe(true)
  })

  it('年またぎ週を曜日マッチングで正確に特定できる（年末またぎ・年初またぎ）', () => {
    // 2025-12-29 は月曜、2026-01-05 も月曜（hintYear=2025 の年末またぎ）
    const endCross = parseUberWeeklyPeriod('12月29日(月)', '1月5日(月)', { hintYear: 2025 })
    expect(endCross?.startDate).toBe('2025-12-29')
    expect(endCross?.endDate).toBe('2026-01-05')
    expect(endCross?.crossesYearBoundary).toBe(true)

    // 2024-12-30 は月曜、2025-01-06 も月曜（hintYear=2025 の年初またぎ）
    const startCross = parseUberWeeklyPeriod('12月30日(月)', '1月6日(月)', { hintYear: 2025 })
    expect(startCross?.startDate).toBe('2024-12-30')
    expect(startCross?.endDate).toBe('2025-01-06')
    expect(startCross?.crossesYearBoundary).toBe(true)
  })

  it('検算不一致の明細を手動訂正すると再検算が通る', () => {
    const broken = normalizeUberStencilResult(
      {
        pageCount: 1,
        score: 0.5,
        extracted: {
          週ごとの概要: {
            開始日: '2月3日(月)',
            最終日: '2月9日(日)',
            開始残高: 0,
            売り上げ: 10000,
            支払い: 10000,
            受け取った現金: 2000,
            振込額: 7000, // 読み取りミス（正しくは 8000）
            最終残高: 0,
          },
        } as UberPdfRawExtracted,
        transformed: { summary: [{ date: '2025-02-09' }] } as UberPdfTransformedResult,
        validations: [{ expr: '支払い検算', label: '支払い検算', ok: false, value: false, error: 'mismatch' }],
      },
      '2025-02-03.pdf',
    )
    expect(broken.allValidationsPassed).toBe(false)

    const fixed = applyManualUberWeeklyEdit(broken, { bankTransfer: 8000 })
    expect(fixed.manualEdited).toBe(true)
    expect(fixed.payoutTotal).toBe(10000)
    expect(fixed.allValidationsPassed).toBe(true)
  })
})

describe('Uber 週明細 PDF 記帳エンジン', () => {
  it('通常週の売上・現金相殺・銀行入金がゼロ残高まで精算される', () => {
    const stmt: UberWeeklyStatement = {
      sourceFileName: 'w1.pdf',
      pageCount: 1,
      period: {
        periodKey: '2025-01-06..2025-01-12',
        startDate: '2025-01-06',
        endDate: '2025-01-12',
        startYear: 2025,
        endYear: 2025,
        crossesYearBoundary: false,
        rawPeriod: '1月6日(月)〜1月12日(日)',
      },
      openingBalance: 0,
      sales: 25000,
      pastWeekEvents: 0,
      refundsAndExpenses: 0,
      payoutTotal: 25000,
      cashReceived: 5000,
      bankTransfer: 20000,
      closingBalance: 0,
      bankTransferDate: '2025-01-14',
      items: [],
      validations: [],
      allValidationsPassed: true,
    }

    const { journal, bankEvents } = buildUberPdfJournal([stmt], { year: 2025 })
    expect(journal.issues).toHaveLength(0)
    expect(journal.balances.get('sales')).toBe(25000n)
    expect(journal.balances.get('cash')).toBe(5000n)
    expect(journal.balances.get('bank')).toBe(20000n)
    expect(journal.balances.get('receivable')).toBe(0n)
    expect(journal.balances.get('depositsHeld')).toBe(0n)
    expect(bankEvents).toEqual([
      {
        recordId: 'uber-pdf:2025-01-06..2025-01-12',
        periodKey: '2025-01-06..2025-01-12',
        settlementDate: '2025-01-14',
        kind: '入金',
        amount: 20000,
      },
    ])
  })

  it('年またぎ週を split モードで当年分の個別取引（売上・現金・銀行振込）のみ抽出できる', () => {
    const crossStmt: UberWeeklyStatement = {
      sourceFileName: 'cross.pdf',
      pageCount: 1,
      period: {
        periodKey: '2024-12-30..2025-01-06',
        startDate: '2024-12-30',
        endDate: '2025-01-06',
        startYear: 2024,
        endYear: 2025,
        crossesYearBoundary: true,
        rawPeriod: '12月30日(月)〜1月6日(月)',
      },
      openingBalance: 10000,
      sales: 10000,
      pastWeekEvents: 0,
      refundsAndExpenses: 0,
      payoutTotal: 13000,
      cashReceived: 3000,
      bankTransfer: 10000,
      closingBalance: 7000,
      bankTransferDate: '2024-12-30',
      items: [
        { date: '2024-12-30', rawDate: '12月30日月 午前4時01分', event: '銀行口座に振込済み', payout: 0, payin: -10000, total: 0, isBankTransfer: true, isCash: false },
        { date: '2024-12-31', rawDate: '12月31日火', event: 'Delivery', payout: 4000, payin: 0, total: 4000, isBankTransfer: false, isCash: false },
        { date: '2025-01-02', rawDate: '1月2日木', event: 'Delivery', payout: 6000, payin: -3000, total: 7000, isBankTransfer: false, isCash: true },
      ],
      validations: [],
      allValidationsPassed: true,
    }

    // 2024 年度: 12/30 銀行入金 10,000円 + 12/31 売上 4,000円のみ計上（2025 年分は除外）
    const r2024 = buildUberPdfJournal([crossStmt], { year: 2024, yearBoundaryMode: 'split' })
    expect(r2024.journal.balances.get('bank')).toBe(10000n)
    expect(r2024.journal.balances.get('sales')).toBe(4000n)
    expect(r2024.journal.balances.get('cash')).toBe(0n)
    expect(r2024.journal.balances.get('receivable')).toBe(4000n)

    // 2025 年度: 2024/12/31 末残高 4,000円が期首残高へ自動補完され、2025 年分売上 6,000円・現金 3,000円を計上。
    // 翌週（2025-01-06〜）の明細がないため、最終残高 7,000円の銀行振込が 2025-01-06 に自動補完される。
    const r2025 = buildUberPdfJournal([crossStmt], { year: 2025, yearBoundaryMode: 'split' })
    expect(r2025.journal.openingBalances.receivable).toBe(4000n)
    expect(r2025.journal.balances.get('bank')).toBe(7000n)
    expect(r2025.journal.balances.get('sales')).toBe(6000n)
    expect(r2025.journal.balances.get('cash')).toBe(3000n)
    expect(r2025.journal.balances.get('receivable')).toBe(0n)
  })

  it('年度ごとの月別週スロットを正しく生成する（前年跨ぎ週は1月第1週）', () => {
    const weeks2025 = generateUberPdfYearWeeks(2025)
    expect(weeks2025[0].weekStart).toBe('2024-12-30')
    expect(weeks2025[0].month).toBe(1)
    expect(weeks2025[0].weekIndexInMonth).toBe(1)
    expect(weeks2025[0].crossesPrevYear).toBe(true)

    const jan2025 = weeks2025.filter(w => w.month === 1)
    expect(jan2025.map(w => w.weekStart)).toEqual([
      '2024-12-30',
      '2025-01-06',
      '2025-01-13',
      '2025-01-20',
      '2025-01-27',
    ])

    const last2025 = weeks2025[weeks2025.length - 1]
    expect(last2025.weekStart).toBe('2025-12-29')
    expect(last2025.month).toBe(12)
    expect(last2025.crossesNextYear).toBe(true)

    // 2024-01-01 は月曜日なので前年跨ぎ週はない
    const weeks2024 = generateUberPdfYearWeeks(2024)
    expect(weeks2024[0].weekStart).toBe('2024-01-01')
    expect(weeks2024[0].month).toBe(1)
    expect(weeks2024[0].crossesPrevYear).toBe(false)
  })

  it('omitCashOffsetAsCashSale=true で現金相殺分を現金／売上へ圧縮し、預り金を残さず精算する', () => {
    const stmt: UberWeeklyStatement = {
      sourceFileName: 'w-omit.pdf',
      pageCount: 1,
      period: {
        periodKey: '2025-02-03..2025-02-09',
        startDate: '2025-02-03',
        endDate: '2025-02-09',
        startYear: 2025,
        endYear: 2025,
        crossesYearBoundary: false,
        rawPeriod: '2月3日(月)〜2月9日(日)',
      },
      openingBalance: 0,
      sales: 25000,
      pastWeekEvents: 0,
      refundsAndExpenses: 0,
      payoutTotal: 25000,
      cashReceived: 5000,
      bankTransfer: 20000,
      closingBalance: 0,
      bankTransferDate: '2025-02-11',
      items: [],
      validations: [],
      allValidationsPassed: true,
    }

    const { journal } = buildUberPdfJournal([stmt], {
      year: 2025,
      omitCashOffsetAsCashSale: true,
      useIntermediateAccount: true,
    })

    expect(journal.issues).toHaveLength(0)
    expect(journal.balances.get('sales')).toBe(25000n)
    expect(journal.balances.get('cash')).toBe(5000n)
    expect(journal.balances.get('bankTransit')).toBe(20000n)
    expect(journal.balances.get('receivable')).toBe(0n)
    expect(journal.balances.get('depositsHeld')).toBe(0n)
    const usesDepositsHeld = journal.entries.some(
      e => e.debit.some(l => l.account === 'depositsHeld') || e.credit.some(l => l.account === 'depositsHeld'),
    )
    expect(usesDepositsHeld).toBe(false)
  })

  it('現金受取が売上を超過する週の返還送金と closing-date 年またぎ計上を正しく処理する', () => {
    const stmt: UberWeeklyStatement = {
      sourceFileName: 'w-return.pdf',
      pageCount: 1,
      period: {
        periodKey: '2025-12-29..2026-01-05',
        startDate: '2025-12-29',
        endDate: '2026-01-05',
        startYear: 2025,
        endYear: 2026,
        crossesYearBoundary: true,
        rawPeriod: '12月29日(月)〜1月5日(月)',
      },
      openingBalance: 0,
      sales: 7000,
      pastWeekEvents: 0,
      refundsAndExpenses: 0,
      payoutTotal: 7000,
      cashReceived: 10000,
      bankTransfer: -3000,
      closingBalance: 0,
      bankTransferDate: '2026-01-06',
      items: [],
      validations: [],
      allValidationsPassed: true,
    }

    const { journal, bankEvents } = buildUberPdfJournal([stmt], {
      year: 2026,
      yearBoundaryMode: 'closing-date',
      omitCashOffsetAsCashSale: true,
      useIntermediateAccount: true,
    })

    expect(journal.balances.get('sales')).toBe(7000n)
    expect(journal.balances.get('cash')).toBe(10000n)
    expect(journal.balances.get('depositsHeld')).toBe(0n)
    expect(journal.balances.get('bankReturnTransit')).toBe(3000n)
    expect(bankEvents).toEqual([
      {
        recordId: 'uber-pdf:2025-12-29..2026-01-05',
        periodKey: '2025-12-29..2026-01-05',
        settlementDate: '2026-01-06',
        kind: '返還送金',
        amount: 3000,
      },
    ])
  })

  it('翌週の PDF が無い最終稼働週でも最終残高の銀行入金（中間仕訳）を自動補完する', () => {
    const stmt: UberWeeklyStatement = {
      sourceFileName: 'w-last.pdf',
      pageCount: 1,
      period: {
        periodKey: '2026-01-05..2026-01-12',
        startDate: '2026-01-05',
        endDate: '2026-01-12',
        startYear: 2026,
        endYear: 2026,
        crossesYearBoundary: false,
        rawPeriod: '1月5日(月)〜1月12日(月)',
      },
      openingBalance: 0,
      sales: 25000,
      pastWeekEvents: 0,
      refundsAndExpenses: 0,
      payoutTotal: 5000,
      cashReceived: 5000,
      bankTransfer: 0,
      closingBalance: 20000,
      bankTransferDate: null,
      items: [],
      validations: [],
      allValidationsPassed: true,
    }

    const { journal, bankEvents } = buildUberPdfJournal([stmt], {
      year: 2026,
      useIntermediateAccount: true,
    })

    expect(journal.issues).toHaveLength(0)
    expect(journal.balances.get('sales')).toBe(25000n)
    expect(journal.balances.get('cash')).toBe(5000n)
    expect(journal.balances.get('receivable')).toBe(0n)
    expect(journal.balances.get('bankTransit')).toBe(20000n)
    expect(bankEvents).toEqual([
      {
        recordId: 'uber-pdf:2026-01-12..2026-01-19',
        periodKey: '2026-01-12..2026-01-19',
        settlementDate: '2026-01-12',
        kind: '入金',
        amount: 20000,
      },
    ])
  })

  it('連続週と稼働なし週（欠番）が混在しても二重計上せず全額を銀行入金で消込する', () => {
    const w1: UberWeeklyStatement = {
      sourceFileName: 'w1.pdf',
      pageCount: 1,
      period: {
        periodKey: '2026-01-05..2026-01-12',
        startDate: '2026-01-05',
        endDate: '2026-01-12',
        startYear: 2026,
        endYear: 2026,
        crossesYearBoundary: false,
        rawPeriod: '1月5日(月)〜1月12日(月)',
      },
      openingBalance: 0,
      sales: 20000,
      pastWeekEvents: 0,
      refundsAndExpenses: 0,
      payoutTotal: 0,
      cashReceived: 0,
      bankTransfer: 0,
      closingBalance: 20000,
      bankTransferDate: null,
      items: [],
      validations: [],
      allValidationsPassed: true,
    }
    const w2: UberWeeklyStatement = {
      sourceFileName: 'w2.pdf',
      pageCount: 1,
      period: {
        periodKey: '2026-01-12..2026-01-19',
        startDate: '2026-01-12',
        endDate: '2026-01-19',
        startYear: 2026,
        endYear: 2026,
        crossesYearBoundary: false,
        rawPeriod: '1月12日(月)〜1月19日(月)',
      },
      openingBalance: 20000,
      sales: 18000,
      pastWeekEvents: 0,
      refundsAndExpenses: 0,
      payoutTotal: 23000,
      cashReceived: 3000,
      bankTransfer: 20000,
      closingBalance: 15000,
      bankTransferDate: '2026-01-12',
      items: [],
      validations: [],
      allValidationsPassed: true,
    }
    const w4: UberWeeklyStatement = {
      sourceFileName: 'w4.pdf',
      pageCount: 1,
      period: {
        periodKey: '2026-01-26..2026-02-02',
        startDate: '2026-01-26',
        endDate: '2026-02-02',
        startYear: 2026,
        endYear: 2026,
        crossesYearBoundary: false,
        rawPeriod: '1月26日(月)〜2月2日(月)',
      },
      openingBalance: 0,
      sales: 12000,
      pastWeekEvents: 0,
      refundsAndExpenses: 0,
      payoutTotal: 0,
      cashReceived: 0,
      bankTransfer: 0,
      closingBalance: 12000,
      bankTransferDate: null,
      items: [],
      validations: [],
      allValidationsPassed: true,
    }

    const { journal, bankEvents } = buildUberPdfJournal([w1, w2, w4], {
      year: 2026,
      useIntermediateAccount: true,
    })

    expect(journal.issues).toHaveLength(0)
    expect(journal.balances.get('sales')).toBe(50000n)
    expect(journal.balances.get('cash')).toBe(3000n)
    expect(journal.balances.get('receivable')).toBe(0n)
    expect(journal.balances.get('bankTransit')).toBe(47000n)
    expect(bankEvents.map(e => [e.settlementDate, e.amount])).toEqual([
      ['2026-01-12', 20000],
      ['2026-01-19', 15000],
      ['2026-02-02', 12000],
    ])
  })

  it('空白週を挟んで残高がそのまま繰越された場合は欠番週の自動振込を生成しない', () => {
    const w1: UberWeeklyStatement = {
      sourceFileName: 'w1-hold.pdf',
      pageCount: 1,
      period: {
        periodKey: '2026-01-05..2026-01-12',
        startDate: '2026-01-05',
        endDate: '2026-01-12',
        startYear: 2026,
        endYear: 2026,
        crossesYearBoundary: false,
        rawPeriod: '1月5日(月)〜1月12日(月)',
      },
      openingBalance: 0,
      sales: 500,
      pastWeekEvents: 0,
      refundsAndExpenses: 0,
      payoutTotal: 0,
      cashReceived: 0,
      bankTransfer: 0,
      closingBalance: 500,
      bankTransferDate: null,
      items: [],
      validations: [],
      allValidationsPassed: true,
    }
    const w3: UberWeeklyStatement = {
      sourceFileName: 'w3-release.pdf',
      pageCount: 1,
      period: {
        periodKey: '2026-01-19..2026-01-26',
        startDate: '2026-01-19',
        endDate: '2026-01-26',
        startYear: 2026,
        endYear: 2026,
        crossesYearBoundary: false,
        rawPeriod: '1月19日(月)〜1月26日(月)',
      },
      openingBalance: 500,
      sales: 0,
      pastWeekEvents: 0,
      refundsAndExpenses: 0,
      payoutTotal: 500,
      cashReceived: 0,
      bankTransfer: 500,
      closingBalance: 0,
      bankTransferDate: '2026-01-20',
      items: [],
      validations: [],
      allValidationsPassed: true,
    }

    const { journal, bankEvents } = buildUberPdfJournal([w1, w3], {
      year: 2026,
      useIntermediateAccount: true,
    })

    expect(journal.issues).toHaveLength(0)
    expect(journal.balances.get('settlementReceipts')).toBe(0n)
    expect(journal.balances.get('receivable')).toBe(0n)
    expect(journal.balances.get('bankTransit')).toBe(500n)
    expect(bankEvents).toHaveLength(1)
    expect(bankEvents[0].settlementDate).toBe('2026-01-20')
  })
})
