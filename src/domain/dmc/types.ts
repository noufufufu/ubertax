import type { ValidationResult } from 'pdfstencil'

export type DmcPeriodHalf = 'early' | 'late'

export interface DmcPeriodInfo {
  /** 例: '202504early' */
  periodKey: string
  year: number
  month: number
  half: DmcPeriodHalf
  /** 対象期間開始日 (YYYY-MM-DD) */
  startDate: string
  /** 対象期間終了日 / 締め日 (YYYY-MM-DD) */
  endDate: string
  /** PDF に記載された元の対象期間文字列 */
  rawPeriod: string
}

export interface DmcDeliveryItem {
  no: number
  orderId: string
  /** PDF 記載の差配日時 (例: '04/11 19:13') */
  dispatchedAt: string
  area: string
  baseReward: number
  distanceKm: number
  boostReward: number
  regularReward: number
  itemCompensation: number
  cp1: number
  cp2: number
  cp3: number
  cp4: number
  cp5: number
  subtotal: number
  cashCollected: number
}

export interface DmcTransformedEntry {
  date: string
  type: string
  category: string
  amount: number
  memo: string
}

export interface DmcTransformedResult {
  summary: DmcTransformedEntry[]
  items: DmcTransformedEntry[]
}

export interface DmcPaymentStatement {
  sourceFileName: string
  pageCount: number
  /** PDF 記載の発行日/支払日 */
  statementDate: string
  period: DmcPeriodInfo | null
  /** 通常報酬額① */
  regularReward: number
  /** 【内訳】基本報酬 */
  baseReward: number
  /** 【内訳】基本報酬 数量 */
  baseRewardCount: number
  /** 【内訳】ブースト報酬 */
  boostReward: number
  /** 商品代金補填料② */
  itemCompensation: number
  /** 商品代金補填料② 数量 */
  itemCompensationCount: number
  /** キャンペーン報酬③ */
  campaignReward: number
  /** 報酬のうち現金代引で相殺した金額④（通常は 0 または負値） */
  cashOffset: number
  /** 修正調整分⑤ */
  adjustmentTotal: number
  /** 【内訳】代引金_未納・報酬相殺調整分※ */
  rewardOffsetAdjustment: number
  /** 【内訳】税金等差押分※ */
  seizureAdjustment: number
  /** 【内訳】その他修正調整分 */
  otherAdjustment: number
  /** 振込手数料（通常は 0 または -220） */
  transferFee: number
  /** 振込手数料 数量 */
  transferFeeCount: number
  /** 小計(税込) */
  subtotal: number
  /** 消費税(10%) */
  consumptionTax: number
  /** 対象外(④＋⑤※の小計) */
  nonTaxableSubtotal: number
  /** 合計(税込) = 銀行振込額 */
  totalPayout: number
  /** 配達明細の代引配達預り金合計 (computed) */
  cashCollectedTotal: number
  /** 預り金残高 = 代引配達預り金合計 + 現金代引相殺額 (computed) */
  cashDepositBalance: number
  deliveries: DmcDeliveryItem[]
  transformed: DmcTransformedResult | null
  validations: ValidationResult[]
  allValidationsPassed: boolean
  score: number
  manualEdited?: boolean
}

export interface DmcRawExtractedSummary {
  date?: unknown
  period?: unknown
  通常報酬額?: unknown
  基本報酬?: unknown
  基本報酬_数量?: unknown
  ブースト報酬?: unknown
  商品代金補填料?: unknown
  商品代金補填料_数量?: unknown
  キャンペーン報酬?: unknown
  報酬のうち現金代引で相殺した金額?: unknown
  修正調整分?: unknown
  報酬相殺?: unknown
  差押分?: unknown
  その他修正調整分?: unknown
  振込手数料?: unknown
  '振込手数料-数量'?: unknown
  小計?: unknown
  消費税?: unknown
  対象外?: unknown
  合計?: unknown
}

export interface DmcRawExtractedItem {
  no?: unknown
  id?: unknown
  date?: unknown
  area?: unknown
  基本報酬?: unknown
  '距離 (km)'?: unknown
  ブースト報酬?: unknown
  通常報酬額?: unknown
  商品代金補填料?: unknown
  CP1?: unknown
  CP2?: unknown
  CP3?: unknown
  CP4?: unknown
  CP5?: unknown
  小計?: unknown
  代引配達預り金?: unknown
}

export interface DmcRawExtracted {
  支払額?: DmcRawExtractedSummary
  items?: DmcRawExtractedItem[]
  代引配達預り金?: unknown
  預り金?: unknown
}
