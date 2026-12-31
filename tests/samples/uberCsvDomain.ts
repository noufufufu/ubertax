import Papa from 'papaparse'
import { formatTokyoDate, pad2, toBigIntYen, yearOfDate } from '../../src/util/date.ts'
import {
  runPeriodBookkeeping,
  type Activity,
  type BalanceMap,
  type CommonLedgerSettings,
  type Journal,
  type SettlementPeriod,
} from '../../src/domain/ledger/index.ts'

export interface UberCsvTransaction {
  readonly id: string
  readonly timestampMs: number
  readonly date: string
  readonly note: string
  readonly total: number
  readonly sales: number
  readonly cashReceived: number
  readonly bankDeposit: number
  readonly bankReturn: number
}

export interface UberCsvBookkeepingOptions {
  readonly year: number
  readonly settings?: Partial<CommonLedgerSettings> | null
  readonly openingBalances?: Partial<BalanceMap>
  readonly useIntermediateAccount?: boolean
  readonly omitCashOffsetAsCashSale?: boolean
  readonly bankDateOverrides?: Readonly<Record<string, string>>
}

export interface UberCsvBookkeepingResult {
  readonly journal: Journal
  readonly bankEvents: readonly {
    settlementDate: string
    kind: '入金' | '返還送金'
    amount: number
  }[]
  readonly totals: {
    readonly sales: number
    readonly cashReceived: number
    readonly bankDeposit: number
    readonly bankReturn: number
  }
}

const JST_OFFSET_MS = 9 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
const FOUR_HOURS_MS = 4 * 60 * 60 * 1000

function parseJstTimestampMs(rawTime: string): { timestampMs: number; date: string } | null {
  const m = rawTime.trim().match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?/)
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  const hour = Number(m[4])
  const min = Number(m[5])
  const sec = Number(m[6])
  const ms = m[7] ? Number(m[7].slice(0, 3).padEnd(3, '0')) : 0
  const utcMs = Date.UTC(year, month - 1, day, hour, min, sec, ms) - JST_OFFSET_MS
  return {
    timestampMs: utcMs,
    date: `${m[1]}-${m[2]}-${m[3]}`,
  }
}

function toNum(raw: string | undefined): number {
  if (!raw) return 0
  const n = Number(String(raw).replace(/[,\s]/g, ''))
  return Number.isFinite(n) ? Math.round(n) : 0
}

/**
 * テスト専用: Uber 支払い決済レポート CSV をトランザクション配列へパースする。
 */
export function parseUberPaymentCsv(csvText: string): UberCsvTransaction[] {
  const clean = csvText.charCodeAt(0) === 0xfeff ? csvText.slice(1) : csvText
  const parsed = Papa.parse<Record<string, string>>(clean, {
    header: true,
    skipEmptyLines: true,
  })

  const seenIds = new Set<string>()
  const transactions: UberCsvTransaction[] = []

  for (const row of parsed.data) {
    const id = (row['取引ID'] ?? '').trim()
    if (id && seenIds.has(id)) continue
    if (id) seenIds.add(id)

    const timeInfo = parseJstTimestampMs(row['決済時間'] ?? '')
    if (!timeInfo) continue

    const total = toNum(row['支払い額'])
    const rawCash = toNum(row['支払い額:乗車の残高:支払い:受け取った現金'])
    const rawBank = toNum(row['支払い額:乗車の残高:支払い:銀行口座に振込済み'])
    const rawReturn = toNum(row['支払い額:乗車の残高:受け取り額:未払金の回収'])
    const sales = total - rawCash - rawBank - rawReturn

    transactions.push({
      id: id || `${timeInfo.timestampMs}-${transactions.length}`,
      timestampMs: timeInfo.timestampMs,
      date: timeInfo.date,
      note: (row['備考'] ?? '').trim(),
      total,
      sales,
      cashReceived: rawCash === 0 ? 0 : -rawCash,
      bankDeposit: rawBank === 0 ? 0 : -rawBank,
      bankReturn: rawReturn === 0 ? 0 : rawReturn,
    })
  }

  return transactions.sort((a, b) => a.timestampMs - b.timestampMs || a.id.localeCompare(b.id))
}

/**
 * JST 04:00 基準の Uber 営業週（月曜 04:00 JST 〜 翌月曜 04:00 JST）を算出する。
 */
function resolveUberBusinessWeek(timestampMs: number, year: number): SettlementPeriod {
  const shiftedMs = timestampMs + JST_OFFSET_MS - FOUR_HOURS_MS
  const shifted = new Date(shiftedMs)
  const dayOfWeek = shifted.getUTCDay() // 0=Sun..6=Sat
  const offsetFromMonday = (dayOfWeek + 6) % 7
  const mondayStartMs =
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - offsetFromMonday * DAY_MS

  const startDate = formatTokyoDate(new Date(mondayStartMs))
  const sundayMs = mondayStartMs + 6 * DAY_MS
  const rawSundayDate = formatTokyoDate(new Date(sundayMs))
  const endDate = rawSundayDate.startsWith(`${year}-`) ? rawSundayDate : `${year}-12-31`

  const startDt = new Date(mondayStartMs)
  const endDt = new Date(sundayMs)
  const label = `${pad2(startDt.getUTCMonth() + 1)}/${pad2(startDt.getUTCDate())}〜${pad2(endDt.getUTCMonth() + 1)}/${pad2(endDt.getUTCDate())}`

  return {
    key: `${startDate}..${rawSundayDate}`,
    start: startDate,
    end: endDate,
    label,
  }
}

/**
 * テスト専用: CSV トランザクションから共通期間エンジンで複式簿記を実行する（正解オラクル）。
 */
export function buildUberCsvBookkeeping(
  transactions: readonly UberCsvTransaction[],
  options: UberCsvBookkeepingOptions,
): UberCsvBookkeepingResult {
  const yearTxs = transactions.filter(tx => yearOfDate(tx.date) === options.year)

  let salesTotal = 0
  let cashTotal = 0
  let bankDepositTotal = 0
  let bankReturnTotal = 0

  const weekClosings = new Map<string, { period: SettlementPeriod; sales: number; cashReceived: number }>()
  const activities: Activity[] = []

  for (const tx of yearTxs) {
    salesTotal += tx.sales
    cashTotal += tx.cashReceived
    bankDepositTotal += tx.bankDeposit
    bankReturnTotal += tx.bankReturn

    if (tx.sales === 0 && tx.cashReceived === 0 && tx.bankDeposit === 0 && tx.bankReturn === 0) {
      continue
    }

    const period = resolveUberBusinessWeek(tx.timestampMs, options.year)
    const label = `CSV ${period.label ?? period.key}`

    if (tx.sales !== 0 || tx.cashReceived !== 0) {
      const bucket = weekClosings.get(period.key) ?? { period, sales: 0, cashReceived: 0 }
      bucket.sales += tx.sales
      bucket.cashReceived += tx.cashReceived
      weekClosings.set(period.key, bucket)
    }

    if (tx.bankDeposit > 0 || tx.bankReturn > 0) {
      const eventDate = options.bankDateOverrides?.[`uber-csv:${tx.id}`] ?? tx.date
      activities.push({
        id: `uber-csv:${tx.id}`,
        date: eventDate,
        timestamp: tx.timestampMs,
        period,
        label,
        depositLabel: `${label} 銀行入金`,
        amounts: {
          sales: 0n,
          cashReceived: 0n,
          bankDeposit: toBigIntYen(Math.max(0, tx.bankDeposit)),
          transferFee: 0n,
          bankReturn: toBigIntYen(Math.max(0, tx.bankReturn)),
        },
      })
    }
  }

  for (const { period, sales, cashReceived } of weekClosings.values()) {
    if (sales <= 0 && cashReceived <= 0) continue
    const label = `CSV ${period.label ?? period.key}`
    activities.push({
      id: `uber-csv:${period.key}:closing`,
      date: period.end,
      timestamp: Number.MAX_SAFE_INTEGER,
      period,
      label,
      amounts: {
        sales: toBigIntYen(Math.max(0, sales)),
        cashReceived: toBigIntYen(Math.max(0, cashReceived)),
        bankDeposit: 0n,
        transferFee: 0n,
        bankReturn: 0n,
      },
    })
  }

  const { journal, bankEvents: rawBankEvents } = runPeriodBookkeeping(
    {
      year: options.year,
      serviceId: 'uber',
      settings: options.settings,
      defaultDescriptionTag: '[Uber]',
      openingBalances: options.openingBalances,
    },
    () => ({ activities, issues: [] }),
    {
      offsetMode: options.omitCashOffsetAsCashSale ? 'immediate' : 'period',
      omissions: {
        cashSale: Boolean(options.omitCashOffsetAsCashSale),
        useIntermediateAccount: Boolean(options.useIntermediateAccount),
      },
    },
  )

  return {
    journal,
    bankEvents: rawBankEvents.map(e => ({
      settlementDate: e.settlementDate,
      kind: e.kind,
      amount: e.amount,
    })),
    totals: {
      sales: salesTotal,
      cashReceived: cashTotal,
      bankDeposit: bankDepositTotal,
      bankReturn: bankReturnTotal,
    },
  }
}
