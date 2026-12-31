import type { RunStencilResult, ValidationResult } from 'pdfstencil'
import { formatTokyoDate, pad2 } from '../../util/date.ts'
import { asTrimmedString, parseCleanedNumber } from '../pdf/parseUtils.ts'
import type {
  UberPdfRawExtracted,
  UberPdfRawItem,
  UberPdfTransformedResult,
  UberWeeklyItem,
  UberWeeklyPeriodInfo,
  UberWeeklyStatement,
} from './types.ts'

export function parseUberPdfNumber(value: unknown): number {
  const parsed = parseCleanedNumber(value)
  return parsed === null ? 0 : Math.round(parsed)
}

function parseMonthDay(raw: string): { month: number; day: number; weekday: number | null } | null {
  const weekdayMap: Record<string, number> = { 日: 0, 月: 1, 火: 2, 水: 3, 木: 4, 金: 5, 土: 6 }
  const m = raw.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日(?:\s*\(?([日月火水木金土])\)?)?/)
  if (m) {
    return {
      month: Number(m[1]),
      day: Number(m[2]),
      weekday: m[3] ? weekdayMap[m[3]] ?? null : null,
    }
  }
  const slash = raw.match(/(?:\d{4}[/.-])?(\d{1,2})[/.-](\d{1,2})/)
  if (slash) {
    return { month: Number(slash[1]), day: Number(slash[2]), weekday: null }
  }
  return null
}

function weekdayOfUtc(year: number, month: number, day: number): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay()
}

function matchesWeekdays(
  startYear: number,
  startMd: { month: number; day: number; weekday: number | null },
  endYear: number,
  endMd: { month: number; day: number; weekday: number | null },
): boolean {
  if (startMd.weekday !== null && weekdayOfUtc(startYear, startMd.month, startMd.day) !== startMd.weekday) {
    return false
  }
  if (endMd.weekday !== null && weekdayOfUtc(endYear, endMd.month, endMd.day) !== endMd.weekday) {
    return false
  }
  return startMd.weekday !== null || endMd.weekday !== null
}

function extractIsoDate(raw: unknown): string | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return formatTokyoDate(new Date(raw))
  }
  if (typeof raw !== 'string') return null
  const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null
}

function detectYearFromFileName(fileName: string): number | null {
  const m = fileName.match(/(20\d{2})[-_/]?(\d{2})[-_/]?(\d{2})/)
  if (m) return Number(m[1])
  const y = fileName.match(/\b(20\d{2})\b/)
  return y ? Number(y[1]) : null
}

function detectYearFromItems(rawItems: readonly UberPdfRawItem[]): number | null {
  for (const item of rawItems) {
    const text = `${asTrimmedString(item.date)} ${asTrimmedString(item.event)}`
    const m = text.match(/(20\d{2})\s*年/)
    if (m) return Number(m[1])
  }
  return null
}

function inferIsoDateFromMonthDay(
  rawDate: string,
  period: UberWeeklyPeriodInfo | null,
  fallbackYear: number,
): string {
  const full = rawDate.match(/(20\d{2})\s*[年/.-]\s*(\d{1,2})\s*[月/.-]\s*(\d{1,2})/)
  if (full) {
    return `${full[1]}-${pad2(Number(full[2]))}-${pad2(Number(full[3]))}`
  }
  const md = parseMonthDay(rawDate)
  if (!md) return ''
  if (period && period.crossesYearBoundary) {
    const y = md.month === 12 ? period.startYear : period.endYear
    return `${y}-${pad2(md.month)}-${pad2(md.day)}`
  }
  return `${period?.endYear ?? fallbackYear}-${pad2(md.month)}-${pad2(md.day)}`
}

export function parseUberWeeklyPeriod(
  rawStart: string,
  rawEnd: string,
  options: {
    transformedSummaryDate?: string | number | null
    detectedYear?: number | null
    fileName?: string
    hintYear?: number
  } = {},
): UberWeeklyPeriodInfo | null {
  const startMd = parseMonthDay(rawStart)
  const endMd = parseMonthDay(rawEnd)

  // ファイル名に YYYYMMDD-YYYYMMDD がある場合はフォールバック可能
  if (!startMd || !endMd) {
    const fnMatch = (options.fileName ?? '').match(/(\d{4})(\d{2})(\d{2})[-_](\d{4})(\d{2})(\d{2})/)
    if (fnMatch) {
      const startYear = Number(fnMatch[1])
      const endYear = Number(fnMatch[4])
      const startDate = `${fnMatch[1]}-${fnMatch[2]}-${fnMatch[3]}`
      const endDate = `${fnMatch[4]}-${fnMatch[5]}-${fnMatch[6]}`
      return {
        periodKey: `${startDate}..${endDate}`,
        startDate,
        endDate,
        startYear,
        endYear,
        crossesYearBoundary: startYear !== endYear,
        rawPeriod: `${rawStart}〜${rawEnd}`.trim(),
      }
    }
    return null
  }

  const crossesYearBoundary = startMd.month > endMd.month
  let endYear: number | null = null

  // TODO: stencil-rule.json 側で年を含む期間を取り込むように修正する。
  // 現行ルールは月日＋曜日のみのため、暫定としてカレンダー曜日との一致で年を特定する（年またぎ週の誤認防止）。
  const hasWeekday = startMd.weekday !== null || endMd.weekday !== null
  const baseYear = options.hintYear
    ?? options.detectedYear
    ?? (options.fileName ? detectYearFromFileName(options.fileName) : null)
    ?? (extractIsoDate(options.transformedSummaryDate) ? Number(extractIsoDate(options.transformedSummaryDate)!.slice(0, 4)) : null)

  if (hasWeekday && baseYear !== null) {
    const candidateEndYears = crossesYearBoundary
      ? [baseYear, baseYear + 1, baseYear - 1, baseYear + 2, baseYear - 2, baseYear + 3, baseYear - 3]
      : [baseYear, baseYear - 1, baseYear + 1, baseYear - 2, baseYear + 2, baseYear - 3, baseYear + 3]

    for (const cy of candidateEndYears) {
      const sy = crossesYearBoundary ? cy - 1 : cy
      if (matchesWeekdays(sy, startMd, cy, endMd)) {
        endYear = cy
        break
      }
    }
  }

  // 2. 曜日で確定できなかった場合は従来の優先順で補完
  if (endYear === null && options.detectedYear) {
    endYear = crossesYearBoundary ? options.detectedYear + 1 : options.detectedYear
  }
  if (endYear === null && options.fileName) {
    const fnYear = detectYearFromFileName(options.fileName)
    if (fnYear !== null) endYear = fnYear
  }
  if (endYear === null) {
    const isoFromTransform = extractIsoDate(options.transformedSummaryDate)
    if (isoFromTransform) {
      endYear = Number(isoFromTransform.slice(0, 4))
    }
  }
  if (endYear === null && options.hintYear) {
    endYear = options.hintYear
  }
  if (endYear === null) {
    return null
  }

  const startYear = crossesYearBoundary ? endYear - 1 : endYear
  const startDate = `${startYear}-${pad2(startMd.month)}-${pad2(startMd.day)}`
  const endDate = `${endYear}-${pad2(endMd.month)}-${pad2(endMd.day)}`

  return {
    periodKey: `${startDate}..${endDate}`,
    startDate,
    endDate,
    startYear,
    endYear,
    crossesYearBoundary,
    rawPeriod: `${rawStart.trim()}〜${rawEnd.trim()}`,
  }
}

/**
 * 週明細のサマリー金額に対する整合性バリデーションを再計算する（手動訂正後の再検算にも利用）。
 */
export function validateUberWeeklySummary(statement: {
  openingBalance: number
  sales: number
  pastWeekEvents: number
  refundsAndExpenses: number
  payoutTotal: number
  cashReceived: number
  bankTransfer: number
  closingBalance: number
}): ValidationResult[] {
  const expectedPayout = statement.cashReceived + statement.bankTransfer
  const payoutOk = statement.payoutTotal === expectedPayout

  const expectedClosing =
    statement.openingBalance
    - statement.payoutTotal
    + statement.sales
    + statement.pastWeekEvents
    + statement.refundsAndExpenses
  const closingOk = statement.closingBalance === expectedClosing

  return [
    {
      expr: '支払い = 受け取った現金 + 振込額',
      label: '支払い内訳検算',
      ok: payoutOk,
      value: payoutOk,
      error: payoutOk ? undefined : `支払い(${statement.payoutTotal}) ≠ 現金(${statement.cashReceived}) + 振込額(${statement.bankTransfer})`,
    },
    {
      expr: '最終残高 = 開始残高 - 支払い + 売り上げ + 過去の週のイベント + 返金と経費',
      label: '週残高検算',
      ok: closingOk,
      value: closingOk,
      error: closingOk ? undefined : `最終残高(${statement.closingBalance}) ≠ 計算値(${expectedClosing})`,
    },
  ]
}

export function applyManualUberWeeklyEdit(
  statement: UberWeeklyStatement,
  patch: Partial<Pick<
    UberWeeklyStatement,
    | 'openingBalance'
    | 'sales'
    | 'pastWeekEvents'
    | 'refundsAndExpenses'
    | 'cashReceived'
    | 'bankTransfer'
    | 'closingBalance'
    | 'bankTransferDate'
    | 'arrearsCollection'
    | 'arrearsCollectionDate'
  >>,
): UberWeeklyStatement {
  const nextCash = patch.cashReceived ?? statement.cashReceived
  const nextBank = patch.bankTransfer ?? statement.bankTransfer
  const nextPayoutTotal = nextCash + nextBank
  const next: UberWeeklyStatement = {
    ...statement,
    ...patch,
    cashReceived: nextCash,
    bankTransfer: nextBank,
    payoutTotal: nextPayoutTotal,
    manualEdited: true,
  }
  const validations = validateUberWeeklySummary(next)
  return {
    ...next,
    validations,
    allValidationsPassed: validations.every(v => v.ok),
  }
}

export function normalizeUberStencilResult(
  result: RunStencilResult<UberPdfRawExtracted, UberPdfTransformedResult>,
  sourceFileName: string,
  options: { hintYear?: number } = {},
): UberWeeklyStatement {
  const summary = result.extracted?.週ごとの概要 ?? {}
  const salesDetail = result.extracted?.売り上げの詳細
  const rawItems = Array.isArray(result.extracted?.items) ? result.extracted.items : []

  const transformedSummaryDate = result.transformed?.summary?.[0]?.date ?? null
  const detectedYear = detectYearFromItems(rawItems)
  const period = parseUberWeeklyPeriod(
    asTrimmedString(summary.開始日),
    asTrimmedString(summary.最終日),
    {
      transformedSummaryDate,
      detectedYear,
      fileName: sourceFileName,
      hintYear: options.hintYear,
    },
  )

  const fallbackYear = period?.endYear ?? options.hintYear ?? new Date().getFullYear()

  const items: UberWeeklyItem[] = rawItems.map((raw) => {
    const rawDate = asTrimmedString(raw.date)
    const event = asTrimmedString(raw.event)
    const payout = parseUberPdfNumber(raw.payout)
    const refund = parseUberPdfNumber(raw.refund)
    const payin = parseUberPdfNumber(raw.payin)
    const total = parseUberPdfNumber(raw.total)
    const isBankTransfer = event.includes('銀行口座に振込') || event.includes('銀行口座に振り込まれました')
    const isArrearsCollection = event.includes('未払金の回収')
    const isCash = !isBankTransfer && !isArrearsCollection && (event.includes('現金') || payin < 0)
    return {
      date: inferIsoDateFromMonthDay(rawDate, period, fallbackYear),
      rawDate,
      event,
      payout,
      refund,
      payin,
      total,
      isBankTransfer,
      isCash,
      isArrearsCollection,
    }
  })

  const bankItem = items.find(i => i.isBankTransfer && i.date)
  const bankTransferDate = bankItem?.date || null

  const openingBalance = parseUberPdfNumber(summary.開始残高)
  const sales = parseUberPdfNumber(summary.売り上げ)
  const pastWeekEvents = parseUberPdfNumber(summary.過去の週のイベント)
  const refundsAndExpenses = parseUberPdfNumber(summary.返金と経費)
  const cashReceived = parseUberPdfNumber(summary.受け取った現金)
  const bankTransfer = parseUberPdfNumber(summary.振込額)
  const payoutTotal = summary.支払い !== undefined
    ? parseUberPdfNumber(summary.支払い)
    : cashReceived + bankTransfer
  const closingBalance = parseUberPdfNumber(summary.最終残高)

  const refundDetail = result.extracted?.['返金と経費 の明細']
  const arrearsItems = items.filter(i => i.isArrearsCollection)
  const arrearsFromItems = arrearsItems.reduce((acc, i) => acc + (i.refund ?? 0), 0)
  const arrearsCollection = refundDetail?.未払金の回収 !== undefined
    ? Math.max(0, parseUberPdfNumber(refundDetail.未払金の回収))
    : (arrearsFromItems > 0
        ? arrearsFromItems
        : (arrearsItems.length > 0 && refundsAndExpenses > 0 ? refundsAndExpenses : 0))
  const arrearsCollectionDate = arrearsItems.find(i => i.date)?.date || null

  const salesBreakdown = salesDetail
    ? {
        fare: parseUberPdfNumber(salesDetail.料金),
        promotion: parseUberPdfNumber(salesDetail.プロモーション),
        otherSales: parseUberPdfNumber(salesDetail.その他の売り上げ),
        tip: parseUberPdfNumber(salesDetail.チップ),
        serviceFee: parseUberPdfNumber(salesDetail.サービス料),
      }
    : undefined

  const stencilValidations = result.validations ?? []
  const validations = stencilValidations.length > 0
    ? stencilValidations
    : validateUberWeeklySummary({
        openingBalance,
        sales,
        pastWeekEvents,
        refundsAndExpenses,
        payoutTotal,
        cashReceived,
        bankTransfer,
        closingBalance,
      })

  return {
    sourceFileName,
    pageCount: result.pageCount,
    period,
    openingBalance,
    sales,
    pastWeekEvents,
    refundsAndExpenses,
    payoutTotal,
    cashReceived,
    bankTransfer,
    closingBalance,
    salesBreakdown,
    bankTransferDate,
    arrearsCollection,
    arrearsCollectionDate,
    items,
    validations,
    allValidationsPassed: validations.every(v => v.ok),
  }
}
