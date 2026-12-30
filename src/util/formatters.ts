import { formatTokyoDate, formatTokyoTime, shortDate } from './date.ts'

export { shortDate }

const moneyFormatter = new Intl.NumberFormat('ja-JP')

export function formatMoney(amount: number | bigint): string {
  return moneyFormatter.format(amount)
}

export function formatAmountOrDash(amount: number): string {
  return amount === 0 ? '—' : moneyFormatter.format(amount)
}

export function formatSettlementTime(value: Date | number): string {
  return formatTokyoTime(value)
}

export function formatSettlementDateTime(date: Date): string {
  return `${shortDate(formatTokyoDate(date))} ${formatTokyoTime(date)}`
}
