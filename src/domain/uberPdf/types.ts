import type { ValidationResult } from 'pdfstencil'

export interface UberPdfRawItem {
  date?: string
  event?: string
  payout?: number | string
  refund?: number | string
  payin?: number | string
  total?: number | string
}

export interface UberPdfRawWeeklySummary {
  開始日?: string
  最終日?: string
  開始残高?: number | string
  売り上げ?: number | string
  過去の週のイベント?: number | string
  返金と経費?: number | string
  支払い?: number | string
  受け取った現金?: number | string
  振込額?: number | string
  最終残高?: number | string
}

export interface UberPdfRawSalesDetail {
  料金?: number | string
  配送料?: number | string
  ベース?: number | string
  配達調整金額?: number | string
  距離?: number | string
  受け渡し料金?: number | string
  受け取り料金?: number | string
  サービス料?: number | string
  プロモーション?: number | string
  プロモーション2?: number | string
  ブースト?: number | string
  インセンティブ?: number | string
  クエスト?: number | string
  クエスト2?: number | string
  その他の売り上げ?: number | string
  チップ?: number | string
  売り上げ?: number | string
}

export interface UberPdfRawExtracted {
  columns?: string[]
  items?: UberPdfRawItem[]
  週ごとの概要?: UberPdfRawWeeklySummary
  売り上げの詳細?: UberPdfRawSalesDetail
  '売り上げ の明細 (過去の週)'?: { 料金?: number | string }
  '返金と経費 の明細'?: {
    受け取り額?: number | string
    未払金の回収?: number | string
    返金と経費?: number | string
  }
}

export interface UberPdfTransformedEntry {
  date?: string | number | null
  type?: string
  category?: string
  amount?: number
  memo?: string
}

export interface UberPdfTransformedResult {
  summary?: UberPdfTransformedEntry[]
  items?: UberPdfTransformedEntry[]
}

export interface UberWeeklyPeriodInfo {
  /** 一意キー (例: '2025-01-06..2025-01-12') */
  periodKey: string
  /** 週の開始日 (YYYY-MM-DD) */
  startDate: string
  /** 週の最終日 (YYYY-MM-DD) */
  endDate: string
  /** 開始日の年 */
  startYear: number
  /** 最終日の年（基準年度） */
  endYear: number
  /** 年をまたぐ週かどうか (12月末〜1月初) */
  crossesYearBoundary: boolean
  /** 元の期間文字列 (例: '1月6日(月)〜1月12日(日)') */
  rawPeriod: string
}

export interface UberWeeklyItem {
  /** YYYY-MM-DD（解析できない場合は空文字） */
  date: string
  rawDate: string
  event: string
  /** 売上・報酬側金額 (円) */
  payout: number
  /** 返金と経費側金額 (円、未払金の回収など) */
  refund?: number
  /** 現金受取・銀行振込側金額 (円、PDF上はマイナス表記) */
  payin: number
  total: number
  /** 銀行振込イベントかどうか */
  isBankTransfer: boolean
  /** 現金受取イベントかどうか */
  isCash: boolean
  /** 未払金の回収（デビット等の返還送金）イベントかどうか */
  isArrearsCollection?: boolean
}

export interface UberWeeklyStatement {
  sourceFileName: string
  pageCount: number
  period: UberWeeklyPeriodInfo | null
  /** 開始残高 (円) */
  openingBalance: number
  /** 当週の売り上げ (円) */
  sales: number
  /** 過去の週のイベント (円) */
  pastWeekEvents: number
  /** 返金と経費 (円) */
  refundsAndExpenses: number
  /** 支払い合計 (= 受け取った現金 + 振込額) (円) */
  payoutTotal: number
  /** 受け取った現金 (円、正の値) */
  cashReceived: number
  /** 銀行口座への振込額 (円、正=入金、負=返還送金) */
  bankTransfer: number
  /** 最終残高 (円) */
  closingBalance: number
  /** 売り上げの内訳 (任意) */
  salesBreakdown?: {
    fare: number
    promotion: number
    otherSales: number
    tip: number
    serviceFee: number
  }
  /** 銀行振込日（items から抽出できた場合の YYYY-MM-DD） */
  bankTransferDate: string | null
  /** 返金と経費のうち「未払金の回収」（デビット等による返還送金）額 (円) */
  arrearsCollection?: number
  /** 未払金の回収日（items から抽出できた場合の YYYY-MM-DD） */
  arrearsCollectionDate?: string | null
  /** 個別イベント一覧（年またぎ按分・検算用） */
  items: UberWeeklyItem[]
  validations: ValidationResult[]
  allValidationsPassed: boolean
  /** ユーザーによる手動訂正が行われたか */
  manualEdited?: boolean
}
