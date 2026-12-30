import type { PageRawInput } from 'pdfstencil'
import { describe, expect, it } from 'vitest'
import {
  buildRedactedPages,
  computeAutoRedactions,
  detectPdfStatementFormat,
  makeBoxKey,
} from '../src/domain/pdf/redaction.ts'

function box(id: string, label: string, left: number, top: number, right = left + 80, bottom = top + 12) {
  return {
    id,
    kind: 'string' as const,
    label,
    left,
    right,
    top,
    bottom,
    lineHeight: bottom - top,
  }
}

describe('pdfRedaction', () => {
  it('Uber Eats 週次売上明細を判別し、ヘッダー個人情報を物理的に置換する', () => {
    const pages: PageRawInput[] = [
      {
        pageNumber: 1,
        viewport: { width: 595, height: 842 },
        graphics: [],
        strings: [
          box('s0', 'Uber', 40, 30),
          box('s1', '山田 太郎', 40, 60),
          box('s2', 'taro.yamada@example.com', 40, 78),
          box('s3', '090-1234-5678', 40, 96),
          box('s4', '〒150-0001', 40, 114),
          box('s5', '2026年1月5日〜2026年1月12日', 340, 60),
          box('s6', '週ごとの概要', 40, 180),
          box('s7', '開始残高', 40, 210),
          box('s8', '売り上げ', 40, 235),
          box('s9', '¥12,345', 420, 235),
          box('s10', '最終残高', 40, 260),
        ],
      },
    ]

    const detected = detectPdfStatementFormat(pages)
    expect(detected.format).toBe('uber')

    const reasons = computeAutoRedactions(pages, 'uber', { maskDmcDetails: true })
    expect(reasons.has(makeBoxKey(1, 's1'))).toBe(true)
    expect(reasons.has(makeBoxKey(1, 's2'))).toBe(true)
    expect(reasons.has(makeBoxKey(1, 's3'))).toBe(true)
    expect(reasons.has(makeBoxKey(1, 's4'))).toBe(true)
    // 定型語・日付・金額は残る
    expect(reasons.has(makeBoxKey(1, 's0'))).toBe(false)
    expect(reasons.has(makeBoxKey(1, 's5'))).toBe(false)
    expect(reasons.has(makeBoxKey(1, 's6'))).toBe(false)
    expect(reasons.has(makeBoxKey(1, 's9'))).toBe(false)

    const redacted = buildRedactedPages(pages, new Set(reasons.keys()))
    const serialized = JSON.stringify(redacted)
    expect(serialized).not.toContain('山田 太郎')
    expect(serialized).not.toContain('taro.yamada@example.com')
    expect(serialized).not.toContain('090-1234-5678')
    expect(serialized).not.toContain('150-0001')
    expect(serialized).toContain('週ごとの概要')
    expect(serialized).toContain('¥12,345')
  })

  it('出前館 支払通知書を判別し、ヘッダー個人情報と2ページ目の注文ID・エリアをマスクする', () => {
    const pages: PageRawInput[] = [
      {
        pageNumber: 1,
        viewport: { width: 595, height: 842 },
        graphics: [],
        strings: [
          box('s0', '支払通知書', 240, 30),
          box('s1', '鈴木 花子 様', 40, 80),
          box('s2', '東京都渋谷区架空1-2-3', 40, 98),
          box('s3', 'T1234567890123', 40, 116),
          box('s4', '株式会社出前館', 380, 80),
          box('s5', '2026年04月01日～2026年04月15日', 40, 150),
          box('s6', '通常報酬額', 40, 260),
          box('s7', '【内訳】基本報酬', 40, 285),
          box('s8', '15,000', 420, 260),
        ],
      },
      {
        pageNumber: 2,
        viewport: { width: 595, height: 842 },
        graphics: [],
        strings: [
          box('h1', 'No', 20, 60, 45, 72),
          box('h2', '注文ID', 55, 60, 150, 72),
          box('h3', '配達日時', 160, 60, 240, 72),
          box('h4', 'エリア', 250, 60, 330, 72),
          box('h5', '基本報酬', 340, 60, 410, 72),
          box('r1', '1', 20, 85, 45, 97),
          box('r2', 'ORD-99887766', 55, 85, 150, 97),
          box('r3', '2026/04/02 12:30', 160, 85, 240, 97),
          box('r4', '渋谷区神南', 250, 85, 330, 97),
          box('r5', '620', 340, 85, 410, 97),
        ],
      },
    ]

    const detected = detectPdfStatementFormat(pages)
    expect(detected.format).toBe('dmc')

    const reasons = computeAutoRedactions(pages, 'dmc', { maskDmcDetails: true })
    expect(reasons.has(makeBoxKey(1, 's1'))).toBe(true)
    expect(reasons.has(makeBoxKey(1, 's2'))).toBe(true)
    expect(reasons.has(makeBoxKey(1, 's3'))).toBe(true)
    expect(reasons.has(makeBoxKey(1, 's0'))).toBe(false)
    expect(reasons.has(makeBoxKey(1, 's5'))).toBe(false)
    expect(reasons.has(makeBoxKey(1, 's6'))).toBe(false)
    // 2ページ目の注文IDとエリアのみマスク、番号・日時・金額は残す
    expect(reasons.has(makeBoxKey(2, 'r2'))).toBe(true)
    expect(reasons.has(makeBoxKey(2, 'r4'))).toBe(true)
    expect(reasons.has(makeBoxKey(2, 'r1'))).toBe(false)
    expect(reasons.has(makeBoxKey(2, 'r3'))).toBe(false)
    expect(reasons.has(makeBoxKey(2, 'r5'))).toBe(false)

    const redacted = buildRedactedPages(pages, new Set(reasons.keys()))
    const serialized = JSON.stringify(redacted)
    expect(serialized).not.toContain('鈴木 花子')
    expect(serialized).not.toContain('渋谷区架空')
    expect(serialized).not.toContain('T1234567890123')
    expect(serialized).not.toContain('ORD-99887766')
    expect(serialized).not.toContain('渋谷区神南')
    expect(serialized).toContain('2026年04月01日～2026年04月15日')
    expect(serialized).toContain('620')
  })

  it('Uber / 出前館以外の PDF は未知の書式として判定する', () => {
    const pages: PageRawInput[] = [
      {
        pageNumber: 1,
        viewport: { width: 595, height: 842 },
        graphics: [],
        strings: [
          box('s0', '請求書', 240, 40),
          box('s1', '株式会社サンプル', 40, 80),
          box('s2', '合計金額 50,000円', 40, 140),
        ],
      },
    ]

    const detected = detectPdfStatementFormat(pages)
    expect(detected.format).toBe('unknown')
  })
})
