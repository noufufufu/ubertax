import { lastDayOfMonth, mondayWeekRange, pad2, shortMonthDay } from '../../util/date.ts'
import { AccountBalances } from './balances.ts'
import type { Journal, JournalEntry } from './journal.ts'

export type TrialBalanceGranularity = 'week' | 'half-month'

export interface TrialBalanceSnapshot {
  readonly receivable: bigint
  readonly depositsHeld: bigint
  readonly advance: bigint
  readonly settlementPayments: bigint
  readonly settlementReceipts: bigint
  readonly bankTransit: bigint
  readonly bankReturnTransit: bigint
}

export interface PeriodTrialBalanceRow {
  readonly key: string
  readonly label: string
  readonly startDate: string
  readonly endDate: string
  readonly entryCount: number
  readonly opening: TrialBalanceSnapshot
  readonly sales: bigint
  readonly cashDelta: bigint
  readonly bankIn: bigint
  readonly bankOut: bigint
  readonly transferFee: bigint
  readonly closing: TrialBalanceSnapshot
  readonly needsReviewCount: number
  /** 期末時点で預り金・仮払金・留保金・仮受金など特殊残高が残っている */
  readonly hasSpecialBalance: boolean
  /** 要確認仕訳または仮受金（過入金）がある */
  readonly hasAlert: boolean
}

export interface PeriodTrialBalanceTotals {
  readonly sales: bigint
  readonly cashDelta: bigint
  readonly bankIn: bigint
  readonly bankOut: bigint
  readonly transferFee: bigint
  readonly entryCount: number
  readonly reviewCount: number
}

export interface PeriodTrialBalance {
  readonly granularity: TrialBalanceGranularity
  readonly opening: TrialBalanceSnapshot
  readonly closing: TrialBalanceSnapshot
  readonly totals: PeriodTrialBalanceTotals
  readonly rows: readonly PeriodTrialBalanceRow[]
}

function snapshotOf(balances: AccountBalances): TrialBalanceSnapshot {
  return {
    receivable: balances.get('receivable'),
    depositsHeld: balances.get('depositsHeld'),
    advance: balances.get('advance'),
    settlementPayments: balances.get('settlementPayments'),
    settlementReceipts: balances.get('settlementReceipts'),
    bankTransit: balances.get('bankTransit'),
    bankReturnTransit: balances.get('bankReturnTransit'),
  }
}

function periodMetaOf(
  entry: JournalEntry,
  granularity: TrialBalanceGranularity,
): { key: string; label: string; startDate: string; endDate: string } {
  if (granularity === 'week') {
    const w = entry.week ?? mondayWeekRange(entry.businessDate ?? entry.date)
    return {
      key: w.start,
      label: `W${pad2(w.number)} (${shortMonthDay(w.start)}〜${shortMonthDay(w.end)})`,
      startDate: w.start,
      endDate: w.end,
    }
  }

  const refDate = entry.periodEnd ?? entry.date
  const [yStr, mStr, dStr] = refDate.split('-')
  const year = Number(yStr)
  const month = Number(mStr)
  const day = Number(dStr)
  const half = day <= 15 ? 'early' : 'late'
  const mm = pad2(month)
  const startDate = half === 'early' ? `${yStr}-${mm}-01` : `${yStr}-${mm}-16`
  const endDate = half === 'early'
    ? `${yStr}-${mm}-15`
    : `${yStr}-${mm}-${pad2(lastDayOfMonth(year, month))}`
  return {
    key: `${yStr}-${mm}-${half}`,
    label: `${month}月${half === 'early' ? '前半' : '後半'}`,
    startDate,
    endDate,
  }
}

export function hasNonZeroSpecialBalance(snapshot: TrialBalanceSnapshot): boolean {
  return (
    snapshot.depositsHeld !== 0n
    || snapshot.advance !== 0n
    || snapshot.settlementPayments !== 0n
    || snapshot.settlementReceipts !== 0n
  )
}

/**
 * 仕訳帳から精算サイクル別（週次または半月次）の残高試算表を構築する。
 * 会計事実そのままに「前期間末繰越 → 当期間の売上・現金・銀行入出金 → 当期間末残高」を連続計算する。
 */
export function buildPeriodTrialBalance(
  journal: Journal,
  granularity: TrialBalanceGranularity,
): PeriodTrialBalance {
  const balances = new AccountBalances(journal.chart, journal.openingBalances)
  const opening = snapshotOf(balances)

  let totalSales = 0n
  let totalCashDelta = 0n
  let totalBankIn = 0n
  let totalBankOut = 0n
  let totalTransferFee = 0n
  let totalEntryCount = 0
  let totalReviewCount = 0

  interface MutableBucket {
    key: string
    label: string
    startDate: string
    endDate: string
    entryCount: number
    opening: TrialBalanceSnapshot
    sales: bigint
    cashDelta: bigint
    bankIn: bigint
    bankOut: bigint
    transferFee: bigint
    closing: TrialBalanceSnapshot
    needsReviewCount: number
  }

  const orderedBuckets: MutableBucket[] = []
  let current: MutableBucket | null = null

  for (const entry of journal.entries) {
    const meta = periodMetaOf(entry, granularity)
    if (!current || current.key !== meta.key) {
      const snap = snapshotOf(balances)
      current = {
        key: meta.key,
        label: meta.label,
        startDate: meta.startDate,
        endDate: meta.endDate,
        entryCount: 0,
        opening: snap,
        sales: 0n,
        cashDelta: 0n,
        bankIn: 0n,
        bankOut: 0n,
        transferFee: 0n,
        closing: snap,
        needsReviewCount: 0,
      }
      orderedBuckets.push(current)
    }

    balances.apply(entry.debit, entry.credit)
    current.entryCount += 1
    totalEntryCount += 1

    if (entry.needsReview) {
      current.needsReviewCount += 1
      totalReviewCount += 1
    }

    for (const line of entry.debit) {
      const delta = journal.chart.signedDelta(line.account, 'debit', line.amount)
      if (line.account === 'sales') {
        current.sales += delta
        totalSales += delta
      } else if (line.account === 'cash') {
        current.cashDelta += delta
        totalCashDelta += delta
      } else if (line.account === 'transferFee') {
        current.transferFee += delta
        totalTransferFee += delta
      } else if (line.account === 'bank' || line.account === 'bankIn') {
        current.bankIn += line.amount
        totalBankIn += line.amount
      }
    }

    for (const line of entry.credit) {
      const delta = journal.chart.signedDelta(line.account, 'credit', line.amount)
      if (line.account === 'sales') {
        current.sales += delta
        totalSales += delta
      } else if (line.account === 'cash') {
        current.cashDelta += delta
        totalCashDelta += delta
      } else if (line.account === 'transferFee') {
        current.transferFee += delta
        totalTransferFee += delta
      } else if (line.account === 'bank' || line.account === 'bankOut') {
        current.bankOut += line.amount
        totalBankOut += line.amount
      }
    }

    current.closing = snapshotOf(balances)
  }

  const rows: PeriodTrialBalanceRow[] = orderedBuckets.map((b) => ({
    key: b.key,
    label: b.label,
    startDate: b.startDate,
    endDate: b.endDate,
    entryCount: b.entryCount,
    opening: b.opening,
    sales: b.sales,
    cashDelta: b.cashDelta,
    bankIn: b.bankIn,
    bankOut: b.bankOut,
    transferFee: b.transferFee,
    closing: b.closing,
    needsReviewCount: b.needsReviewCount,
    hasSpecialBalance: hasNonZeroSpecialBalance(b.closing),
    hasAlert: b.needsReviewCount > 0 || b.closing.settlementReceipts !== 0n,
  }))

  return {
    granularity,
    opening,
    closing: snapshotOf(balances),
    totals: {
      sales: totalSales,
      cashDelta: totalCashDelta,
      bankIn: totalBankIn,
      bankOut: totalBankOut,
      transferFee: totalTransferFee,
      entryCount: totalEntryCount,
      reviewCount: totalReviewCount,
    },
    rows,
  }
}
