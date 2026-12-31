import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import Papa from 'papaparse'
import {
  normalizeUberStencilResult,
  type UberPdfRawExtracted,
  type UberPdfRawItem,
  type UberPdfTransformedResult,
  type UberWeeklyStatement,
} from '../../src/domain/uberPdf/index.ts'

function readUtf8NoBom(filePath: string): string {
  const raw = readFileSync(filePath, 'utf8')
  return raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
}

function extractFirstNumber(raw: string | undefined): number {
  if (!raw) return 0
  const m = raw.replace(/,/g, '').match(/[−\-]?\s*[¥￥]?\s*[\d]+|[−\-]?[\d]+/)
  if (!m) return 0
  const normalized = m[0].replace(/[¥￥,\s]/g, '').replace(/[−ー―]/g, '-')
  const n = Number(normalized)
  return Number.isFinite(n) ? Math.round(n) : 0
}

function extractSecondNumberIfTwo(raw: string | undefined): number | null {
  if (!raw) return null
  const matches = raw.replace(/,/g, '').match(/[-−]?\s*[¥￥]?\s*\d+/g)
  if (!matches || matches.length < 2) return null
  const normalized = matches[0].replace(/[¥￥,\s]/g, '').replace(/[−ー―]/g, '-')
  const n = Number(normalized)
  return Number.isFinite(n) ? Math.round(n) : null
}

function extractFirstDatePhrase(raw: string): string {
  const m = raw.match(/(\d{1,2}月\d{1,2}日(?:\([^)]+\))?)/)
  return m ? m[1] : ''
}

/**
 * `ubertax_sample/uber-pdf/{year}` 配下の抽出済み CSV 群から
 * 本番の `normalizeUberStencilResult` を通して `UberWeeklyStatement[]` を構築する。
 */
export function loadUberPdfStatementsFromDir(pdfDir: string, year: number): UberWeeklyStatement[] {
  const summaryFiles = readdirSync(pdfDir)
    .filter(f => f.endsWith('_週ごとの概要.csv'))
    .sort()

  const statements: UberWeeklyStatement[] = []

  for (const summaryFile of summaryFiles) {
    const baseName = summaryFile.replace(/_週ごとの概要\.csv$/, '')
    const summaryRows = Papa.parse<Record<string, string>>(
      readUtf8NoBom(join(pdfDir, summaryFile)),
      { header: true, skipEmptyLines: true },
    ).data

    const weeklySummary: UberPdfRawExtracted['週ごとの概要'] = {}
    for (const row of summaryRows) {
      const label = (row['項目'] ?? '').trim()
      const val = (row['金額'] ?? '').trim()
      if (label.startsWith('開始残高')) {
        weeklySummary.開始日 = extractFirstDatePhrase(label)
        weeklySummary.開始残高 = val
      } else if (label.startsWith('最終残高')) {
        weeklySummary.最終日 = extractFirstDatePhrase(label)
        weeklySummary.最終残高 = val
      } else if (label === '売り上げ') {
        weeklySummary.売り上げ = val
      } else if (label === '過去の週のイベント') {
        weeklySummary.過去の週のイベント = val
      } else if (label === '返金と経費') {
        weeklySummary.返金と経費 = val
      } else if (label === '支払い') {
        weeklySummary.支払い = val
      } else if (label === '受け取った現金') {
        weeklySummary.受け取った現金 = val
      } else if (label.endsWith('銀行口座に振り込まれました')) {
        weeklySummary.振込額 = val
      }
    }

    const refundFile = join(pdfDir, `${baseName}_返金と経費の明細.csv`)
    let refundDetail: UberPdfRawExtracted['返金と経費 の明細'] | undefined
    if (existsSync(refundFile)) {
      const refundRows = Papa.parse<Record<string, string>>(readUtf8NoBom(refundFile), {
        header: true,
        skipEmptyLines: true,
      }).data
      refundDetail = {}
      for (const row of refundRows) {
        const div = (row['区分'] ?? '').trim()
        const item = (row['項目'] ?? '').trim()
        const val = (row['金額'] ?? '').trim()
        if (div === '受け取り額' && !item) refundDetail.受け取り額 = val
        else if (item === '未払金の回収') refundDetail.未払金の回収 = val
        else if (div === '返金と経費') refundDetail.返金と経費 = val
      }
    }

    const txFile = join(pdfDir, `${baseName}_取引.csv`)
    const rawItems: UberPdfRawItem[] = []
    if (existsSync(txFile)) {
      const txRows = Papa.parse<Record<string, string>>(readUtf8NoBom(txFile), {
        header: true,
        skipEmptyLines: true,
      }).data
      for (const row of txRows) {
        const rawDate = (row['状態'] ?? '').trim()
        const event = (row['イベント'] ?? '').trim()
        const payout = extractFirstNumber(row['売り上げ'])
        const refund = extractFirstNumber(row['返金と経費'])
        let payin = extractFirstNumber(row['支払い'])
        if (payin === 0 && (row['増減'] ?? '').trim()) {
          const splitPayin = extractSecondNumberIfTwo(row['増減'])
          if (splitPayin !== null) payin = splitPayin
        }
        const total = extractFirstNumber(row['残高'])
        rawItems.push({ date: rawDate, event, payout, refund, payin, total })
      }
    }

    const extracted: UberPdfRawExtracted = {
      週ごとの概要: weeklySummary,
      ...(refundDetail ? { '返金と経費 の明細': refundDetail } : {}),
      items: rawItems,
    }

    const stmt = normalizeUberStencilResult(
      {
        pageCount: 1,
        score: 1,
        extracted,
        transformed: {} as UberPdfTransformedResult,
        validations: [],
      },
      `${baseName}.pdf`,
      { hintYear: year },
    )
    statements.push(stmt)
  }

  return statements
}
