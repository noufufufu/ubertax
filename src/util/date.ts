const JST_OFFSET_MS = 9 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`
}

export function formatTokyoDate(date: Date): string {
  const jst = new Date(date.getTime() + JST_OFFSET_MS)
  const year = String(jst.getUTCFullYear()).padStart(4, '0')
  const month = pad2(jst.getUTCMonth() + 1)
  const day = pad2(jst.getUTCDate())
  return `${year}-${month}-${day}`
}

export function formatTokyoTime(value: Date | number): string {
  const ms = typeof value === 'number' ? value : value.getTime()
  const jst = new Date(ms + JST_OFFSET_MS)
  return `${pad2(jst.getUTCHours())}:${pad2(jst.getUTCMinutes())}`
}

export function yearOfDate(isoDate: string): number {
  return Number(isoDate.slice(0, 4))
}

export function monthOfDate(isoDate: string): number {
  return Number(isoDate.slice(5, 7))
}

export function shortDate(isoDate: string): string {
  return isoDate.slice(5).replace('-', '/')
}

/** ゼロ埋めなしの M/D 形式に整形する */
export function shortMonthDay(isoDate: string): string {
  return `${Number(isoDate.slice(5, 7))}/${Number(isoDate.slice(8, 10))}`
}

export function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

export function toBigIntYen(value: number): bigint {
  return BigInt(Math.round(value))
}

/** YYYY-MM-DD を含む月曜始まりの週範囲と ISO 週番号を返す */
export function mondayWeekRange(isoDate: string): { start: string; end: string; number: number } {
  const monday = new Date(`${isoDate}T00:00:00Z`)
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7))
  const start = monday.toISOString().slice(0, 10)
  const thursday = new Date(monday.getTime() + 3 * DAY_MS)
  const january = Date.UTC(thursday.getUTCFullYear(), 0, 1)
  const number = Math.floor((thursday.getTime() - january) / (7 * DAY_MS)) + 1
  const end = new Date(monday.getTime() + 6 * DAY_MS).toISOString().slice(0, 10)
  return { start, end, number }
}
