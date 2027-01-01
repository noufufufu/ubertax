import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runStencil, type PageRawInput, type StencilRule } from 'pdfstencil'
import { describe, expect, it } from 'vitest'
import {
  buildDmcJournal,
  normalizeDmcStencilResult,
  type DmcRawExtracted,
  type DmcTransformedResult,
} from '../src/domain/dmc/index.ts'
import {
  buildRedactedPages,
  computeAutoRedactions,
  detectPdfStatementFormat,
} from '../src/domain/pdf/redaction.ts'
import {
  buildUberPdfJournal,
  normalizeUberStencilResult,
  type UberPdfRawExtracted,
  type UberPdfTransformedResult,
} from '../src/domain/uberPdf/index.ts'

const uberRule = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../src/domain/uberPdf/stencil-rule.json'), 'utf8'),
) as StencilRule
const dmcRule = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../src/domain/dmc/stencil-rule.json'), 'utf8'),
) as StencilRule

function box(id: string, label: string, left: number, top: number, width = 60, height = 10) {
  return {
    id,
    kind: 'string' as const,
    label,
    left,
    right: left + width,
    top,
    bottom: top + height,
    lineHeight: height,
  }
}

describe('PDF stencil-rule.json 回帰テスト（個人情報マスク → runStencil → 正規化 → 記帳）', () => {
  it('Uber Eats 週次明細ルール: 合成 PageRawInput から全検算パスで抽出しゼロ残高まで記帳できる', async () => {
    const pages: PageRawInput[] = [
      {
        pageNumber: 1,
        viewport: { width: 595, height: 842 },
        graphics: [],
        strings: [
          box('u-logo', 'Uber', 40, 30, 60),
          box('u-name', '山田 太郎', 40, 58, 80),
          box('u-mail', 'taro.yamada@example.com', 40, 76, 150),
          box('u0', '週ごとの概要', 40, 125, 100),
          box('u1', '開始残高 1月6日(月)', 40, 160, 160), box('u2', '¥0', 420, 160, 60),
          box('u3', '売り上げ', 40, 185, 160), box('u4', '¥15,000', 420, 185, 60),
          box('u5', '過去の週のイベント', 40, 210, 160), box('u6', '¥0', 420, 210, 60),
          box('u7', '返金と経費', 40, 235, 160), box('u8', '¥0', 420, 235, 60),
          box('u9', '支払い', 40, 260, 160), box('u10', '¥15,000', 420, 260, 60),
          box('u11', '受け取った現金', 60, 285, 140), box('u12', '¥3,000', 420, 285, 60),
          box('u13', '銀行口座に振り込まれました', 60, 310, 180), box('u14', '¥12,000', 420, 310, 60),
          box('u15', '最終残高 1月12日(日)', 40, 340, 160), box('u16', '¥0', 420, 340, 60),
        ],
      },
      {
        pageNumber: 2,
        viewport: { width: 595, height: 842 },
        graphics: [],
        strings: [
          box('t0', '状態', 30, 80, 50),
          box('t1', 'イベント', 110, 80, 140),
          box('t2', '売り上げ', 280, 80, 50),
          box('t3', '支払い', 360, 80, 50),
          box('t4', '残高', 440, 80, 100),
          box('r1c1', '1月8日水', 30, 110, 50),
          box('r1c2', '2025年1月8日 Delivery', 110, 110, 140),
          box('r1c3', '¥15,000', 280, 110, 50),
          box('r1c4', '¥0', 360, 110, 50),
          box('r1c5a', '+¥15,000', 440, 110, 45),
          box('r1c5b', '¥15,000', 495, 110, 45),
          box('r2c1', '1月8日水', 30, 135, 50),
          box('r2c2', '受け取った現金', 110, 135, 140),
          box('r2c3', '¥0', 280, 135, 50),
          box('r2c4', '-¥3,000', 360, 135, 50),
          box('r2c5a', '-¥3,000', 440, 135, 45),
          box('r2c5b', '¥12,000', 495, 135, 45),
          box('r3c1', '1月14日火', 30, 160, 50),
          box('r3c2', '銀行口座に振込済み', 110, 160, 140),
          box('r3c3', '¥0', 280, 160, 50),
          box('r3c4', '-¥12,000', 360, 160, 50),
          box('r3c5a', '-¥12,000', 440, 160, 45),
          box('r3c5b', '¥0', 495, 160, 45),
        ],
      },
    ]

    expect(detectPdfStatementFormat(pages).format).toBe('uber')
    const redactions = computeAutoRedactions(pages, 'uber', { maskDmcDetails: true })
    const redactedPages = buildRedactedPages(pages, new Set(redactions.keys()))
    expect(JSON.stringify(redactedPages)).not.toContain('山田 太郎')

    const result = await runStencil<UberPdfRawExtracted, UberPdfTransformedResult>(redactedPages, uberRule)
    expect(result.validations.length).toBeGreaterThan(0)
    expect(result.validations.every(v => v.ok)).toBe(true)

    const stmt = normalizeUberStencilResult(result, 'uber_2025_01_06.pdf', { hintYear: 2025 })
    expect(stmt.allValidationsPassed).toBe(true)
    expect(stmt.period?.periodKey).toBe('2025-01-06..2025-01-12')
    expect(stmt.sales).toBe(15000)
    expect(stmt.cashReceived).toBe(3000)
    expect(stmt.bankTransfer).toBe(12000)
    expect(stmt.bankTransferDate).toBe('2025-01-14')

    const { journal } = buildUberPdfJournal([stmt], { year: 2025, useIntermediateAccount: true })
    expect(journal.issues).toEqual([])
    expect(journal.closingBalances.sales).toBe(15000n)
    expect(journal.closingBalances.cash).toBe(3000n)
    expect(journal.closingBalances.bankTransit).toBe(12000n)
    expect(journal.closingBalances.receivable).toBe(0n)
  })

  it('出前館 支払通知書ルール: 合成 PageRawInput から全13検算パスで抽出し記帳できる', async () => {
    const dmcSummaryRow = (idx: number, y: number, name: string, qty: string, amt: string) => [
      box(`s${idx}a`, name, 40, y, 220),
      box(`s${idx}b`, qty, 300, y, 40),
      box(`s${idx}c`, amt, 400, y, 80),
    ]
    const xs = [10, 35, 90, 155, 215, 255, 290, 330, 370, 410, 445, 470, 495, 520, 545, 570]
    const dmcItemRow = (prefix: string, y: number, cols: string[]) =>
      cols.map((c, i) => box(`${prefix}_${i}`, c, xs[i], y, 18))

    const pages: PageRawInput[] = [
      {
        pageNumber: 1,
        viewport: { width: 620, height: 900 },
        graphics: [],
        strings: [
          box('d-title', '支払通知書', 40, 15, 100),
          box('d-date', '2025/04/22', 400, 50, 80),
          box('d-h1a', '鈴木 花子 様', 40, 85, 80),
          box('d-h1b', '株式会社出前館', 135, 85, 345),
          box('d-h2a', '2025年04月01日～2025年04月15日', 40, 120, 270),
          box('d-h2b', '（対象期間）', 318, 120, 162),
          ...dmcSummaryRow(0, 170, '項目', '数量', '金額'),
          ...dmcSummaryRow(1, 200, '通常報酬額', '0', '￥1,200'),
          ...dmcSummaryRow(2, 230, '【内訳】基本報酬', '2', '￥1,000'),
          ...dmcSummaryRow(3, 260, '【内訳】ブースト報酬', '0', '￥200'),
          ...dmcSummaryRow(4, 290, '商品代金補填料', '0', '￥0'),
          ...dmcSummaryRow(5, 320, 'キャンペーン報酬', '0', '￥0'),
          ...dmcSummaryRow(6, 350, '報酬のうち現金代引で相殺した金額', '0', '-￥500'),
          ...dmcSummaryRow(7, 380, '修正調整分', '0', '￥0'),
          ...dmcSummaryRow(8, 410, '【内訳】代引金_未納・報酬相殺調整分', '0', '￥0'),
          ...dmcSummaryRow(9, 440, '【内訳】税金等差押分', '0', '￥0'),
          ...dmcSummaryRow(10, 470, '【内訳】その他修正調整分', '0', '￥0'),
          ...dmcSummaryRow(11, 500, '振込手数料', '1', '-￥220'),
          ...dmcSummaryRow(12, 530, '小計', '0', '￥980'),
          ...dmcSummaryRow(13, 560, '消費税', '0', '￥89'),
          ...dmcSummaryRow(14, 590, '対象外', '0', '-￥500'),
          ...dmcSummaryRow(15, 620, '合計', '0', '￥480'),
        ],
      },
      {
        pageNumber: 2,
        viewport: { width: 620, height: 842 },
        graphics: [],
        strings: [
          ...dmcItemRow('ih', 60, ['No', '注文ID', '配達日時', 'エリア', '基本報酬', '距離 (km)', 'ブースト報酬', '通常報酬額', '商品代金補填料', 'CP1', 'CP2', 'CP3', 'CP4', 'CP5', '小計', '代引配達預り金']),
          ...dmcItemRow('i1', 90, ['1', 'ORD-01', '04/05 12:00', '渋谷区', '500', '1.2', '100', '600', '0', '0', '0', '0', '0', '0', '600', '500']),
          ...dmcItemRow('i2', 120, ['2', 'ORD-02', '04/06 18:00', '新宿区', '500', '1.5', '100', '600', '0', '0', '0', '0', '0', '0', '600', '0']),
        ],
      },
    ]

    expect(detectPdfStatementFormat(pages).format).toBe('dmc')
    const redactions = computeAutoRedactions(pages, 'dmc', { maskDmcDetails: true })
    const redactedPages = buildRedactedPages(pages, new Set(redactions.keys()))
    expect(JSON.stringify(redactedPages)).not.toContain('鈴木 花子')
    expect(JSON.stringify(redactedPages)).not.toContain('ORD-01')

    const result = await runStencil<DmcRawExtracted, DmcTransformedResult>(redactedPages, dmcRule)
    expect(result.validations).toHaveLength(13)
    expect(result.validations.every(v => v.ok)).toBe(true)

    const stmt = normalizeDmcStencilResult(result, 'payment_notification_202504early.pdf')
    expect(stmt.allValidationsPassed).toBe(true)
    expect(stmt.period?.periodKey).toBe('202504early')
    expect(stmt.regularReward).toBe(1200)
    expect(stmt.cashOffset).toBe(-500)
    expect(stmt.transferFee).toBe(-220)
    expect(stmt.totalPayout).toBe(480)
    expect(stmt.deliveries).toHaveLength(2)

    const { journal } = buildDmcJournal([stmt], { year: 2025, useIntermediateAccount: true })
    expect(journal.issues).toEqual([])
    expect(journal.closingBalances.sales).toBe(1200n)
    expect(journal.closingBalances.cash).toBe(500n)
    expect(journal.closingBalances.transferFee).toBe(220n)
    expect(journal.closingBalances.bankTransit).toBe(480n)
    expect(journal.closingBalances.receivable).toBe(0n)
  })
})
