import { pad2, shortMonthDay } from '../../util/date.ts'
import type { CalendarMonth } from '../../util/periods.ts'
import type { UberWeeklyStatement } from './types.ts'

export interface UberPdfWeekSlot {
  /** 週の開始日・月曜日 (YYYY-MM-DD) */
  weekStart: string
  /** 週の終了日・翌月曜日 (YYYY-MM-DD) */
  weekEnd: string
  /** 属する月 (1..12)。前年跨ぎ週は 1 月第 1 週、それ以外は開始日の月 */
  month: CalendarMonth
  /** 月内での週番号 (1..5) */
  weekIndexInMonth: number
  /** 短縮表示ラベル (例: '12/30〜', '1/6〜') */
  shortLabel: string
  /** 前年と跨ぐ週か (12月末〜1月初) */
  crossesPrevYear: boolean
  /** 翌年と跨ぐ週か (当年12月末〜翌年1月初) */
  crossesNextYear: boolean
}

function formatUtcDate(d: Date): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`
}

function addUtcDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * 24 * 60 * 60 * 1000)
}

/**
 * ワークフローの inactivePeriods に保存する Uber PDF 週キーを生成する。
 */
export function uberPdfWeekInactiveKey(weekStart: string): string {
  return `week:${weekStart}`
}

/**
 * 指定年度に属する Uber Eats の営業週（月曜始まり）一覧を生成する。
 *
 * - 週が属する月は「週の始まりの日（月曜日）」の月を基準とする。
 * - ただし前年と跨ぐ週（前年12月末の月曜始まり〜当年1月初）は 1 月の第 1 週として扱う。
 * - 翌年と跨ぐ週（当年12月末の月曜始まり〜翌年1月初）は 12 月の最終週として扱う。
 */
export function generateUberPdfYearWeeks(year: number): UberPdfWeekSlot[] {
  const jan1 = new Date(Date.UTC(year, 0, 1))
  const jan1Dow = jan1.getUTCDay() // 0=日, 1=月, ..., 6=土
  const offsetToMonday = jan1Dow === 0 ? -6 : 1 - jan1Dow
  let cursor = addUtcDays(jan1, offsetToMonday)

  const dec31Ms = Date.UTC(year, 11, 31)
  const slots: UberPdfWeekSlot[] = []
  const countByMonth = new Map<number, number>()

  while (cursor.getTime() <= dec31Ms) {
    const startYear = cursor.getUTCFullYear()
    const endDateObj = addUtcDays(cursor, 7)
    const endYear = endDateObj.getUTCFullYear()
    const weekStart = formatUtcDate(cursor)
    const weekEnd = formatUtcDate(endDateObj)

    const crossesPrevYear = startYear < year
    const crossesNextYear = endYear > year
    const month = (crossesPrevYear ? 1 : cursor.getUTCMonth() + 1) as CalendarMonth
    const weekIndexInMonth = (countByMonth.get(month) ?? 0) + 1
    countByMonth.set(month, weekIndexInMonth)

    slots.push({
      weekStart,
      weekEnd,
      month,
      weekIndexInMonth,
      shortLabel: `${shortMonthDay(weekStart)}〜`,
      crossesPrevYear,
      crossesNextYear,
    })

    cursor = endDateObj
  }

  return slots
}

/**
 * Uber 週明細が指定年度のどの月に属するかを返す。
 * - 前年跨ぎ週 (startYear === year - 1 && endYear === year) → 1 月
 * - 当年開始週 (startYear === year) → startDate の月
 */
export function monthOfUberPdfStatement(stmt: UberWeeklyStatement, year: number): CalendarMonth | null {
  const p = stmt.period
  if (!p) return null
  if (p.startYear === year - 1 && p.endYear === year) return 1
  if (p.startYear === year) {
    const m = Number(p.startDate.slice(5, 7))
    return m >= 1 && m <= 12 ? (m as CalendarMonth) : null
  }
  return null
}
