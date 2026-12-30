export interface RocketNowStatement {
  /** 一意ID（通常は `${startDate}..${endDate}`、同期間複数行時は連番付き） */
  id: string
  /** 精算期間・開始日 (YYYY-MM-DD) */
  startDate: string
  /** 精算期間・終了日＝売上計上日 (YYYY-MM-DD) */
  endDate: string
  /** 詳細（例: '配達'） */
  detail: string
  /** 支払日＝銀行入金日 (YYYY-MM-DD、未定・空欄可) */
  payoutDate: string
  /** 配達件数（任意・参照用） */
  deliveryCount: number | null
  /** 総支払額（10%消費税込・円） */
  amount: number
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

export function buildRocketNowPeriodKey(startDate: string, endDate: string): string {
  return `${startDate}..${endDate}`
}

export function formatRocketNowPeriodLabel(startDate: string, endDate: string): string {
  return `${startDate.replace(/-/g, '/')}-${endDate.replace(/-/g, '/')}`
}

function addDaysIso(isoDate: string, days: number): string {
  if (!isValidIsoDate(isoDate)) return ''
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  const yyyy = dt.getUTCFullYear()
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

/** 開始日から週の終了日（+6日：水〜火の7日間）を算出する */
export function estimateRocketNowEndDate(startDate: string): string {
  return addDaysIso(startDate, 6)
}

/** 締め日の3日後（水〜火の週締め → 金曜支払）を初期支払日として返す */
export function estimateRocketNowPayoutDate(endDate: string): string {
  return addDaysIso(endDate, 3)
}

export function monthOfRocketNowStatement(stmt: RocketNowStatement): number | null {
  if (!isValidIsoDate(stmt.endDate)) return null
  return Number(stmt.endDate.slice(5, 7))
}

export function yearOfRocketNowStatement(stmt: RocketNowStatement): number | null {
  if (!isValidIsoDate(stmt.endDate)) return null
  return Number(stmt.endDate.slice(0, 4))
}
