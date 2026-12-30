export { formatTokyoDate } from './date.ts'

export const calendarMonths = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const
export type CalendarMonth = (typeof calendarMonths)[number]

export const periods = calendarMonths.map(month => `${month}月`)

export function readViewingMonth(value: unknown): CalendarMonth | null {
  if (typeof value !== 'string') return null
  const month = Number(value)
  return calendarMonths.includes(month as CalendarMonth) ? (month as CalendarMonth) : null
}

export function viewingPeriodLabel(month: number | null): string {
  return month === null ? '年間表示' : periods[month - 1]
}

export function readPeriodSelection(query: unknown): number[] {
  if (typeof query !== 'string' || query.length === 0) return []

  const values = query.split(',').map(Number)
  if (!values.every(value => Number.isInteger(value) && value >= 1 && value <= periods.length)) return []
  return [...new Set(values)]
}

export function formatPeriodRange(selected: readonly number[]): string {
  const months = selected.filter(value => Number.isInteger(value) && value >= 1 && value <= periods.length)
  if (months.length === 0) return '未選択'

  const first = periods[Math.min(...months) - 1]
  const last = periods[Math.max(...months) - 1]
  return first === last ? first : `${first}〜${last}`
}
