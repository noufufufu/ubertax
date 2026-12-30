/**
 * 全サービス共通の締め期間（週・半月・月など）。
 */
export interface SettlementPeriod {
  /** 期間を一意に識別するキー（例: '2025-W14', '202504early'） */
  readonly key: string
  /** 期間開始日 (YYYY-MM-DD) */
  readonly start: string
  /** 期間終了日 / 締め日 (YYYY-MM-DD) */
  readonly end: string
  /** 締め確定の UNIX 時刻 (ms)。省略時は常に締め済みとして扱う */
  readonly close?: number
  /** 期間ラベル（例: '4月前半'） */
  readonly label?: string
}

/**
 * 全サービス共通の経済活動金額ベクトル（整数円）。
 */
export interface ActivityAmounts {
  /** 売上総額（振込手数料差引前） */
  readonly sales: bigint
  /** 現金預り（代引受取額／相殺対象現金） */
  readonly cashReceived: bigint
  /** 銀行入金（実着金額） */
  readonly bankDeposit: bigint
  /** 振込手数料（総額主義で 支払手数料 / 売掛金 として計上する額） */
  readonly transferFee: bigint
  /** 銀行等からの返還送金（Uber の未払金回収など） */
  readonly bankReturn: bigint
}

/**
 * サービス非依存の経済活動イベント（1件の配達でも、半月/週の締め明細でも、1回の銀行入金でも表現できる）。
 */
export interface Activity {
  readonly id: string
  /** 会計上の取引日 (YYYY-MM-DD) */
  readonly date: string
  /** 営業日 (YYYY-MM-DD)。省略時は date と同じ */
  readonly businessDate?: string
  /** 同一日内の並び順 (ms) */
  readonly timestamp?: number
  /** 属する締め期間 */
  readonly period: SettlementPeriod
  /** 月別選択用の基準日 */
  readonly selectionDate?: string
  /** 摘要ベース（例: '配達報酬', '4月前半'） */
  readonly label: string
  /** 入金・手数料等の個別摘要の上書き（任意） */
  readonly depositLabel?: string
  readonly feeLabel?: string
  readonly cashLabel?: string
  readonly offsetLabel?: string
  readonly amounts: ActivityAmounts
}

/**
 * 締め期間ごとにグルーピングされた Activity バケット。
 */
export interface ActivityPeriodBucket {
  readonly period: SettlementPeriod
  readonly activities: readonly Activity[]
}

export function groupActivitiesByPeriod(activities: readonly Activity[]): ActivityPeriodBucket[] {
  const sorted = [...activities].sort(
    (a, b) =>
      a.period.end.localeCompare(b.period.end)
      || a.date.localeCompare(b.date)
      || (a.timestamp ?? 0) - (b.timestamp ?? 0)
      || a.id.localeCompare(b.id),
  )

  const buckets = new Map<string, { period: SettlementPeriod; activities: Activity[] }>()
  for (const activity of sorted) {
    let bucket = buckets.get(activity.period.key)
    if (!bucket) {
      bucket = { period: activity.period, activities: [] }
      buckets.set(activity.period.key, bucket)
    }
    bucket.activities.push(activity)
  }
  return [...buckets.values()]
}
