import { shortMonthDay, toBigIntYen, yearOfDate } from '../../util/date.ts'
import {
  runPeriodBookkeeping,
  type Activity,
  type BalanceMap,
  type CommonLedgerSettings,
  type Journal,
  type JournalIssue,
  type SettlementPeriod,
} from '../ledger/index.ts'
import type { UberWeeklyItem, UberWeeklyPeriodInfo, UberWeeklyStatement } from './types.ts'

export type UberPdfYearBoundaryMode = 'split' | 'closing-date'

export interface UberPdfJournalOptions {
  year: number
  settings?: Partial<CommonLedgerSettings> | null
  openingBalances?: Partial<BalanceMap>
  useIntermediateAccount?: boolean
  /** 現金代引相殺分を「現金／売上」として省略圧縮記帳するか */
  omitCashOffsetAsCashSale?: boolean
  /** 年またぎ週の扱い: 'split' (items から 12/31 境界で按分) | 'closing-date' (週終了日の年度に一括計上) */
  yearBoundaryMode?: UberPdfYearBoundaryMode
}

export interface UberPdfBankEvent {
  recordId: string
  periodKey: string
  settlementDate: string
  kind: '入金' | '返還送金'
  amount: number
}

export interface UberPdfBookkeepingResult {
  journal: Journal
  bankEvents: UberPdfBankEvent[]
  activities: Activity[]
}

function formatWeekLabel(startDate: string, endDate: string): string {
  return `${shortMonthDay(startDate)}〜${shortMonthDay(endDate)}`
}

const DAY_MS = 24 * 60 * 60 * 1000

function parseIsoUtcMs(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

function addIsoDays(isoDate: string, days: number): string {
  const dt = new Date(parseIsoUtcMs(isoDate) + days * DAY_MS)
  const yyyy = dt.getUTCFullYear()
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

function resolveNextWeekPayoutDate(period: UberWeeklyPeriodInfo): string {
  const spanDays = Math.round((parseIsoUtcMs(period.endDate) - parseIsoUtcMs(period.startDate)) / DAY_MS)
  return spanDays >= 7 ? period.endDate : addIsoDays(period.endDate, 1)
}

function resolveClosingSalesDate(
  period: UberWeeklyPeriodInfo,
  year: number,
  boundaryMode: UberPdfYearBoundaryMode,
): string {
  if (period.crossesYearBoundary) {
    if (boundaryMode === 'closing-date') {
      return period.endDate
    }
    if (boundaryMode === 'split' && period.startYear === year) {
      return `${year}-12-31`
    }
  }
  const spanDays = Math.round((parseIsoUtcMs(period.endDate) - parseIsoUtcMs(period.startDate)) / DAY_MS)
  if (spanDays >= 7) {
    const sunday = addIsoDays(period.endDate, -1)
    if (yearOfDate(sunday) === year) return sunday
  }
  return period.endDate
}

function isImmediatelyFollowingWeek(currPeriod: UberWeeklyPeriodInfo, nextPeriod: UberWeeklyPeriodInfo): boolean {
  const gapDays = Math.round((parseIsoUtcMs(nextPeriod.startDate) - parseIsoUtcMs(currPeriod.endDate)) / DAY_MS)
  return gapDays >= 0 && gapDays <= 1
}

function isArrearsItem(item: UberWeeklyItem): boolean {
  return Boolean(item.isArrearsCollection) || item.event.includes('未払金の回収')
}

export function resolveUberArrearsCollection(stmt: UberWeeklyStatement): number {
  if (stmt.arrearsCollection !== undefined) {
    return Math.max(0, stmt.arrearsCollection)
  }
  return stmt.refundsAndExpenses > 0 && stmt.items.some(isArrearsItem)
    ? stmt.refundsAndExpenses
    : 0
}

export function uberStatementSalesTotal(stmt: UberWeeklyStatement): number {
  return stmt.sales + stmt.pastWeekEvents + (stmt.refundsAndExpenses - resolveUberArrearsCollection(stmt))
}

export interface UberPdfYearSlice {
  sales: number
  cashReceived: number
  bankTransfers: { date: string; amount: number }[]
  /** 当年分の銀行振込合計（正=入金、負=返還送金） */
  bankTransferTotal: number
  /** 当年分の未払金の回収（デビット等による返還送金）一覧 */
  arrearsCollections: { date: string; amount: number }[]
  /** 当年分の未払金の回収合計 */
  arrearsCollectionTotal: number
  /** 前年分取引を反映した当年開始時点の残高（年初またぎ週のみ計算） */
  openingBalanceAtYearStart: number
  /** 当年分として抽出された個別取引件数 */
  matchedItemCount: number
  /** PDF 内の全個別取引件数 */
  totalItemCount: number
  isSplitApplied: boolean
}

/**
 * 週明細から対象年度（year）に属する売上・現金受取・銀行振込・期首残高を抽出する。
 * 年またぎ週で boundaryMode === 'split' の場合のみ items の日付で当年分だけを切り出す。
 */
export function sliceUberStatementForYear(
  stmt: UberWeeklyStatement,
  year: number,
  boundaryMode: UberPdfYearBoundaryMode = 'split',
): UberPdfYearSlice {
  const periodInfo = stmt.period
  if (periodInfo?.crossesYearBoundary && boundaryMode === 'split') {
    const itemsWithDate = stmt.items.filter(i => i.date.length >= 10)
    if (itemsWithDate.length > 0) {
      const yearPrefix = `${year}-`
      const prevYearPrefix = `${year - 1}-`

      const yearItems = itemsWithDate.filter(i => i.date.startsWith(yearPrefix))
      const sales = yearItems.reduce(
        (acc, i) => acc + i.payout + (isArrearsItem(i) ? 0 : (i.refund ?? 0)),
        0,
      )
      const cashReceived = yearItems
        .filter(i => i.isCash)
        .reduce((acc, i) => acc + Math.abs(i.payin), 0)
      const bankTransfers = yearItems
        .filter(i => i.isBankTransfer && i.payin !== 0)
        .map(i => ({ date: i.date, amount: -i.payin }))
      const bankTransferTotal = bankTransfers.reduce((acc, b) => acc + b.amount, 0)

      const allArrearsItems = itemsWithDate.filter(isArrearsItem)
      const fallbackSingleArrears =
        allArrearsItems.length === 1 && allArrearsItems[0].refund === undefined
          ? resolveUberArrearsCollection(stmt)
          : 0
      const arrearsCollections = yearItems
        .filter(isArrearsItem)
        .map(i => ({
          date: i.date,
          amount: (i.refund ?? 0) > 0 ? i.refund! : fallbackSingleArrears,
        }))
        .filter(a => a.amount > 0)
      const arrearsCollectionTotal = arrearsCollections.reduce((acc, a) => acc + a.amount, 0)

      let openingBalanceAtYearStart = stmt.openingBalance
      if (periodInfo.startYear === year - 1 && periodInfo.endYear === year) {
        const prevItems = itemsWithDate.filter(i => i.date.startsWith(prevYearPrefix))
        const prevDelta = prevItems.reduce((acc, i) => {
          const itemRefund = (i.refund ?? 0) !== 0
            ? i.refund!
            : (isArrearsItem(i) ? fallbackSingleArrears : 0)
          return acc + i.payout + itemRefund + i.payin
        }, 0)
        openingBalanceAtYearStart = stmt.openingBalance + prevDelta
      }

      return {
        sales,
        cashReceived,
        bankTransfers,
        bankTransferTotal,
        arrearsCollections,
        arrearsCollectionTotal,
        openingBalanceAtYearStart,
        matchedItemCount: yearItems.length,
        totalItemCount: stmt.items.length,
        isSplitApplied: true,
      }
    }
  }

  // 通常週または closing-date モード
  const itemBankTransfers = stmt.items
    .filter(i => i.isBankTransfer && i.payin !== 0 && i.date.length >= 10)
    .map(i => ({ date: i.date, amount: -i.payin }))
  const itemBankTransferSum = itemBankTransfers.reduce((acc, b) => acc + b.amount, 0)
  const bankTransfers = stmt.bankTransfer !== 0
    ? (itemBankTransfers.length > 0 && itemBankTransferSum === stmt.bankTransfer
        ? itemBankTransfers
        : [{ date: stmt.bankTransferDate || periodInfo?.endDate || '', amount: stmt.bankTransfer }])
    : []
  const arrearsTotal = resolveUberArrearsCollection(stmt)
  const arrearsItems = stmt.items.filter(isArrearsItem)
  const itemsWithRefund = arrearsItems.filter(i => (i.refund ?? 0) > 0)
  const itemsRefundSum = itemsWithRefund.reduce((acc, i) => acc + (i.refund ?? 0), 0)
  const arrearsCollections = arrearsTotal > 0
    ? (itemsWithRefund.length > 0 && itemsRefundSum === arrearsTotal
        ? itemsWithRefund.map(i => ({
            date: i.date || stmt.arrearsCollectionDate || periodInfo?.endDate || '',
            amount: i.refund!,
          }))
        : [{
            date: stmt.arrearsCollectionDate || arrearsItems.find(i => i.date)?.date || periodInfo?.endDate || '',
            amount: arrearsTotal,
          }])
    : []

  let openingBalanceAtYearStart = stmt.openingBalance
  if (
    periodInfo?.crossesYearBoundary
    && boundaryMode === 'closing-date'
    && periodInfo.startYear === year - 1
    && periodInfo.endYear === year
  ) {
    const prevBankTransfer = bankTransfers
      .filter(bt => yearOfDate(bt.date || periodInfo.endDate) === year - 1)
      .reduce((acc, bt) => acc + bt.amount, 0)
    const prevArrears = arrearsCollections
      .filter(ac => yearOfDate(ac.date || periodInfo.endDate) === year - 1)
      .reduce((acc, ac) => acc + ac.amount, 0)
    openingBalanceAtYearStart = stmt.openingBalance - prevBankTransfer + prevArrears
  }

  return {
    sales: uberStatementSalesTotal(stmt),
    cashReceived: stmt.cashReceived,
    bankTransfers,
    bankTransferTotal: stmt.bankTransfer,
    arrearsCollections,
    arrearsCollectionTotal: arrearsTotal,
    openingBalanceAtYearStart,
    matchedItemCount: stmt.items.length,
    totalItemCount: stmt.items.length,
    isSplitApplied: false,
  }
}

/**
 * Uber 週明細 PDF 一覧を汎用 Activity[] へ変換する。
 *
 * - 通常週: 週終了日に売上合計・受取現金を計上し、銀行振込(正=入金 / 負=返還送金)を振込日に計上
 * - 年またぎ週 (split モードかつ items あり): items の日時から当年分の取引だけを取り出して計上
 */
export function toUberPdfActivities(
  statements: readonly UberWeeklyStatement[],
  year: number,
  options: {
    yearBoundaryMode?: UberPdfYearBoundaryMode
  } = {},
): { activities: Activity[]; issues: JournalIssue[] } {
  const boundaryMode = options.yearBoundaryMode ?? 'split'
  const sorted = [...statements].sort((a, b) => {
    const ka = a.period?.startDate ?? a.sourceFileName
    const kb = b.period?.startDate ?? b.sourceFileName
    return ka.localeCompare(kb)
  })

  const activities: Activity[] = []
  const issues: JournalIssue[] = []
  const seenPeriods = new Set<string>()
  const validStatements: UberWeeklyStatement[] = []

  for (const stmt of sorted) {
    const periodInfo = stmt.period
    if (!periodInfo) {
      issues.push({
        recordId: stmt.sourceFileName,
        date: null,
        message: `対象期間を特定できないため仕訳をスキップしました: ${stmt.sourceFileName}`,
      })
      continue
    }

    if (seenPeriods.has(periodInfo.periodKey)) {
      issues.push({
        recordId: periodInfo.periodKey,
        date: periodInfo.endDate,
        message: `期間 ${periodInfo.periodKey} の週明細が重複しています（${stmt.sourceFileName}）`,
      })
      continue
    }
    seenPeriods.add(periodInfo.periodKey)
    validStatements.push(stmt)
  }

  for (let i = 0; i < validStatements.length; i++) {
    const stmt = validStatements[i]
    const periodInfo = stmt.period!

    if (!stmt.allValidationsPassed) {
      const failed = stmt.validations.filter(v => !v.ok).map(v => v.error || v.label || v.expr).join(' / ')
      issues.push({
        recordId: periodInfo.periodKey,
        date: periodInfo.endDate,
        message: `${formatWeekLabel(periodInfo.startDate, periodInfo.endDate)} の PDF 検算に不一致があります（${failed}）。週明細の金額を確認・訂正してください。`,
      })
    }

    const weekLabel = formatWeekLabel(periodInfo.startDate, periodInfo.endDate)
    const slice = sliceUberStatementForYear(stmt, year, boundaryMode)

    if (periodInfo.crossesYearBoundary && boundaryMode === 'split' && !slice.isSplitApplied) {
      issues.push({
        recordId: periodInfo.periodKey,
        date: periodInfo.endDate,
        message: `年またぎ週（${weekLabel}）に個別取引データがないため按分できません。必要に応じて金額を手動訂正してください。`,
      })
    }

    const salesDate = resolveClosingSalesDate(periodInfo, year, boundaryMode)

    const period: SettlementPeriod = {
      key: periodInfo.periodKey,
      start: periodInfo.startDate,
      end: salesDate,
      label: weekLabel,
    }

    if (slice.sales < 0) {
      issues.push({
        recordId: periodInfo.periodKey,
        date: salesDate,
        message: `${weekLabel} の売上合計がマイナス（${slice.sales}円）のため、自動仕訳では 0 円として処理しました。帳簿残高と差異が出る場合は追加仕訳シートで調整してください。`,
      })
    }

    const grossSales = toBigIntYen(Math.max(0, slice.sales))
    const cashReceived = toBigIntYen(Math.max(0, slice.cashReceived))

    if (grossSales > 0n || cashReceived > 0n) {
      activities.push({
        id: `uber-pdf:${periodInfo.periodKey}:closing`,
        date: salesDate,
        timestamp: Number.MAX_SAFE_INTEGER,
        period,
        label: `週明細 ${weekLabel}`,
        cashLabel: `週明細 ${weekLabel} 現金受取`,
        offsetLabel: `週明細 ${weekLabel} 現金相殺`,
        amounts: {
          sales: grossSales,
          cashReceived,
          bankDeposit: 0n,
          transferFee: 0n,
          bankReturn: 0n,
        },
      })
    }

    // 銀行振込（正=入金、負=返還送金）
    slice.bankTransfers.forEach((bt, idx) => {
      if (bt.amount === 0) return
      const transferDate = bt.date || periodInfo.endDate
      const isDeposit = bt.amount > 0
      const absAmount = toBigIntYen(Math.abs(bt.amount))

      activities.push({
        id: idx === 0 ? `uber-pdf:${periodInfo.periodKey}:bank` : `uber-pdf:${periodInfo.periodKey}:bank:${idx}`,
        date: transferDate,
        period,
        label: `週明細 ${weekLabel}`,
        depositLabel: `週明細 ${weekLabel} 銀行入金`,
        amounts: {
          sales: 0n,
          cashReceived: 0n,
          bankDeposit: isDeposit ? absAmount : 0n,
          transferFee: 0n,
          bankReturn: isDeposit ? 0n : absAmount,
        },
      })
    })

    // 返金と経費のうち未払金の回収（デビット等による返還送金）
    slice.arrearsCollections.forEach((ac, idx) => {
      if (ac.amount <= 0) return
      activities.push({
        id: idx === 0 ? `uber-pdf:${periodInfo.periodKey}:return` : `uber-pdf:${periodInfo.periodKey}:return:${idx}`,
        date: ac.date || periodInfo.endDate,
        period,
        label: `週明細 ${weekLabel}`,
        amounts: {
          sales: 0n,
          cashReceived: 0n,
          bankDeposit: 0n,
          transferFee: 0n,
          bankReturn: toBigIntYen(ac.amount),
        },
      })
    })

    // 翌週の明細が存在しない場合、当週の最終残高 (> 0) は翌週月曜に自動銀行振込されるものとして補完する
    const nextStmt = validStatements[i + 1]
    const hasImmediateNextWeek = nextStmt !== undefined && isImmediatelyFollowingWeek(periodInfo, nextStmt.period!)
    if (!hasImmediateNextWeek && stmt.closingBalance > 0) {
      const carriedToNext = nextStmt ? Math.max(0, nextStmt.openingBalance) : 0
      const autoPayoutYen = Math.max(0, stmt.closingBalance - carriedToNext)
      if (autoPayoutYen > 0) {
        const defaultPayoutDate = resolveNextWeekPayoutDate(periodInfo)
        const nextWeekEndDate = addIsoDays(defaultPayoutDate, 7)
        const nextPeriodKey = `${defaultPayoutDate}..${nextWeekEndDate}`
        const transferDate = defaultPayoutDate
        if (yearOfDate(transferDate) === year) {
          const nextPeriod: SettlementPeriod = {
            key: nextPeriodKey,
            start: defaultPayoutDate,
            end: nextWeekEndDate,
            label: formatWeekLabel(defaultPayoutDate, nextWeekEndDate),
          }
          activities.push({
            id: `uber-pdf:${nextPeriodKey}:bank`,
            date: transferDate,
            period: nextPeriod,
            label: `週明細 ${weekLabel}`,
            depositLabel: `週明細 ${weekLabel} 銀行入金`,
            amounts: {
              sales: 0n,
              cashReceived: 0n,
              bankDeposit: toBigIntYen(autoPayoutYen),
              transferFee: 0n,
              bankReturn: 0n,
            },
          })
        }
      }
    }
  }

  return { activities, issues }
}

/**
 * Uber 週明細 PDF 一覧を汎用 Activity 経由で共通 Journal へ記帳する。
 */
export function buildUberPdfJournal(
  statements: readonly UberWeeklyStatement[],
  options: UberPdfJournalOptions,
): UberPdfBookkeepingResult {
  const boundaryMode = options.yearBoundaryMode ?? 'split'
  const hasExplicitOpening =
    options.openingBalances !== undefined && Object.keys(options.openingBalances).length > 0

  const earliest = [...statements]
    .filter(s => s.period !== null)
    .sort((a, b) => a.period!.startDate.localeCompare(b.period!.startDate))[0]
  const earliestSlice = earliest
    ? sliceUberStatementForYear(earliest, options.year, boundaryMode)
    : null

  // 年初またぎ週を split 按分する場合、12/31 末の繰越残高は週途中の未締め残高であるため
  // 当週の現金受取超過と相殺できるようロック対象外にする
  const crossStartStmt = statements.find(
    s => s.period !== null
      && s.period.crossesYearBoundary
      && s.period.startYear === options.year - 1
      && s.period.endYear === options.year,
  )
  const unsettledOpeningPeriodKey =
    boundaryMode === 'split'
    && crossStartStmt?.period
    && sliceUberStatementForYear(crossStartStmt, options.year, boundaryMode).isSplitApplied
      ? crossStartStmt.period.periodKey
      : undefined

  const { journal, bankEvents: genericBankEvents, activities } = runPeriodBookkeeping(
    {
      year: options.year,
      serviceId: 'uber',
      settings: options.settings,
      defaultDescriptionTag: '[Uber]',
      openingBalances: options.openingBalances,
      resolveOpeningBalances(baseOpening) {
        if (!hasExplicitOpening && earliestSlice) {
          if (earliestSlice.openingBalanceAtYearStart > 0) {
            baseOpening.receivable = toBigIntYen(earliestSlice.openingBalanceAtYearStart)
          } else if (earliestSlice.openingBalanceAtYearStart < 0) {
            baseOpening.depositsHeld = toBigIntYen(Math.abs(earliestSlice.openingBalanceAtYearStart))
          }
        }
        return baseOpening
      },
    },
    () => toUberPdfActivities(statements, options.year, {
      yearBoundaryMode: boundaryMode,
    }),
    {
      offsetMode: options.omitCashOffsetAsCashSale ? 'immediate' : 'period',
      omissions: {
        cashSale: Boolean(options.omitCashOffsetAsCashSale),
        useIntermediateAccount: Boolean(options.useIntermediateAccount),
      },
      unsettledOpeningPeriodKey,
    },
  )

  const bankEvents: UberPdfBankEvent[] = genericBankEvents.map(e => ({
    recordId: `uber-pdf:${e.periodKey}`,
    periodKey: e.periodKey,
    settlementDate: e.settlementDate,
    kind: e.kind,
    amount: e.amount,
  }))

  return { journal, bankEvents, activities }
}
