import type { RunStencilResult } from 'pdfstencil'
import { lastDayOfMonth, pad2 } from '../../util/date.ts'
import { asTrimmedString, parseCleanedNumber } from '../pdf/parseUtils.ts'
import type {
  DmcDeliveryItem,
  DmcPaymentStatement,
  DmcPeriodHalf,
  DmcPeriodInfo,
  DmcRawExtracted,
  DmcRawExtractedItem,
  DmcTransformedResult,
} from './types.ts'

export function parseDmcNumber(value: unknown): number {
  return parseCleanedNumber(value) ?? 0
}

/**
 * 出前館の対象期間文字列またはファイル名から半月期間情報を解析する。
 * 例:
 *   - "2025年04月01日～2025年04月15日"
 *   - "2025/04/01〜2025/04/15"
 *   - "payment_notification_..._202504early.pdf"
 */
export function parseDmcPeriod(rawPeriod: string, fileName = ''): DmcPeriodInfo | null {
  const normalized = rawPeriod.trim()

  const jpRange = normalized.match(
    /(\d{4})\s*[年/.-]\s*(\d{1,2})\s*[月/.-]\s*(\d{1,2})日?\s*[～〜~\-–—]\s*(\d{4})\s*[年/.-]\s*(\d{1,2})\s*[月/.-]\s*(\d{1,2})日?/,
  )
  if (jpRange) {
    const startYear = Number(jpRange[1])
    const startMonth = Number(jpRange[2])
    const startDay = Number(jpRange[3])
    const endYear = Number(jpRange[4])
    const endMonth = Number(jpRange[5])
    const endDay = Number(jpRange[6])
    const half: DmcPeriodHalf = startDay <= 15 && endDay <= 15 ? 'early' : 'late'
    return {
      periodKey: `${startYear}${pad2(startMonth)}${half}`,
      year: startYear,
      month: startMonth,
      half,
      startDate: `${startYear}-${pad2(startMonth)}-${pad2(startDay)}`,
      endDate: `${endYear}-${pad2(endMonth)}-${pad2(endDay)}`,
      rawPeriod: normalized,
    }
  }

  const fileMatch = fileName.match(/(\d{4})(\d{2})(early|late)/i)
  if (fileMatch) {
    const year = Number(fileMatch[1])
    const month = Number(fileMatch[2])
    const half = fileMatch[3].toLowerCase() as DmcPeriodHalf
    const startDay = half === 'early' ? 1 : 16
    const endDay = half === 'early' ? 15 : lastDayOfMonth(year, month)
    return {
      periodKey: `${year}${pad2(month)}${half}`,
      year,
      month,
      half,
      startDate: `${year}-${pad2(month)}-${pad2(startDay)}`,
      endDate: `${year}-${pad2(month)}-${pad2(endDay)}`,
      rawPeriod: normalized,
    }
  }

  return null
}

function normalizeDeliveryItem(raw: DmcRawExtractedItem): DmcDeliveryItem {
  return {
    no: parseDmcNumber(raw.no),
    orderId: asTrimmedString(raw.id),
    dispatchedAt: asTrimmedString(raw.date),
    area: asTrimmedString(raw.area),
    baseReward: parseDmcNumber(raw.基本報酬),
    distanceKm: parseDmcNumber(raw['距離 (km)']),
    boostReward: parseDmcNumber(raw.ブースト報酬),
    regularReward: parseDmcNumber(raw.通常報酬額),
    itemCompensation: parseDmcNumber(raw.商品代金補填料),
    cp1: parseDmcNumber(raw.CP1),
    cp2: parseDmcNumber(raw.CP2),
    cp3: parseDmcNumber(raw.CP3),
    cp4: parseDmcNumber(raw.CP4),
    cp5: parseDmcNumber(raw.CP5),
    subtotal: parseDmcNumber(raw.小計),
    cashCollected: parseDmcNumber(raw.代引配達預り金),
  }
}

export function normalizeDmcStencilResult(
  result: RunStencilResult<DmcRawExtracted, DmcTransformedResult>,
  sourceFileName: string,
): DmcPaymentStatement {
  const summary = result.extracted?.支払額 ?? {}
  const rawItems = Array.isArray(result.extracted?.items) ? result.extracted.items : []
  const deliveries = rawItems.map(normalizeDeliveryItem)
  const rawPeriod = asTrimmedString(summary.period)

  const cashOffset = parseDmcNumber(summary.報酬のうち現金代引で相殺した金額)
  const cashCollectedTotal =
    result.extracted?.代引配達預り金 !== undefined
      ? parseDmcNumber(result.extracted.代引配達預り金)
      : deliveries.reduce((acc, item) => acc + item.cashCollected, 0)
  const cashDepositBalance =
    result.extracted?.預り金 !== undefined
      ? parseDmcNumber(result.extracted.預り金)
      : cashCollectedTotal + cashOffset

  const validations = result.validations ?? []

  return {
    sourceFileName,
    pageCount: result.pageCount,
    statementDate: asTrimmedString(summary.date),
    period: parseDmcPeriod(rawPeriod, sourceFileName),
    regularReward: parseDmcNumber(summary.通常報酬額),
    baseReward: parseDmcNumber(summary.基本報酬),
    baseRewardCount: parseDmcNumber(summary.基本報酬_数量),
    boostReward: parseDmcNumber(summary.ブースト報酬),
    itemCompensation: parseDmcNumber(summary.商品代金補填料),
    itemCompensationCount: parseDmcNumber(summary.商品代金補填料_数量),
    campaignReward: parseDmcNumber(summary.キャンペーン報酬),
    cashOffset,
    adjustmentTotal: parseDmcNumber(summary.修正調整分),
    rewardOffsetAdjustment: parseDmcNumber(summary.報酬相殺),
    seizureAdjustment: parseDmcNumber(summary.差押分),
    otherAdjustment: parseDmcNumber(summary.その他修正調整分),
    transferFee: parseDmcNumber(summary.振込手数料),
    transferFeeCount: parseDmcNumber(summary['振込手数料-数量']),
    subtotal: parseDmcNumber(summary.小計),
    consumptionTax: parseDmcNumber(summary.消費税),
    nonTaxableSubtotal: parseDmcNumber(summary.対象外),
    totalPayout: parseDmcNumber(summary.合計),
    cashCollectedTotal,
    cashDepositBalance,
    deliveries,
    transformed: result.transformed,
    validations,
    allValidationsPassed: validations.length > 0 && validations.every(v => v.ok),
    score: result.score,
  }
}

export interface DmcManualEditPatch {
  regularReward?: number
  itemCompensation?: number
  campaignReward?: number
  otherAdjustment?: number
  cashOffset?: number
  transferFee?: number
  totalPayout?: number
  statementDate?: string
}

/**
 * 読み取り誤差等がある出前館明細を手動訂正し、検算結果を再計算して返す。
 */
export function applyManualDmcStatementEdit(
  stmt: DmcPaymentStatement,
  patch: DmcManualEditPatch,
): DmcPaymentStatement {
  const regularReward = patch.regularReward ?? stmt.regularReward
  const itemCompensation = patch.itemCompensation ?? stmt.itemCompensation
  const campaignReward = patch.campaignReward ?? stmt.campaignReward
  const otherAdjustment = patch.otherAdjustment ?? stmt.otherAdjustment
  const cashOffset = patch.cashOffset ?? stmt.cashOffset
  const transferFee = patch.transferFee ?? stmt.transferFee
  const totalPayout = patch.totalPayout ?? stmt.totalPayout
  const statementDate = patch.statementDate ?? stmt.statementDate

  const grossSales = regularReward + itemCompensation + campaignReward + otherAdjustment
  const cashOffsetAbs = Math.abs(cashOffset)
  const transferFeeAbs = Math.abs(transferFee)
  const expectedPayout = grossSales - cashOffsetAbs - transferFeeAbs
  const payoutOk = expectedPayout === totalPayout

  const validations = [
    {
      expr: '売上総額 − 現金代引相殺 − 振込手数料 ＝ 振込額',
      label: '振込額検算',
      ok: payoutOk,
      value: payoutOk,
      error: payoutOk
        ? undefined
        : `売上総額(${grossSales}) − 現金相殺(${cashOffsetAbs}) − 手数料(${transferFeeAbs}) = ${expectedPayout} ≠ 振込額(${totalPayout})`,
    },
  ]

  return {
    ...stmt,
    regularReward,
    itemCompensation,
    campaignReward,
    otherAdjustment,
    cashOffset,
    transferFee,
    totalPayout,
    statementDate,
    cashDepositBalance: stmt.cashCollectedTotal + cashOffset,
    validations,
    allValidationsPassed: payoutOk,
    manualEdited: true,
  }
}
