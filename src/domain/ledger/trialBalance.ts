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

  interface BucketGroup {
    meta: { key: string; label: string; startDate: string; endDate: string }
    order: number
    entries: JournalEntry[]
  }

  const groupMap = new Map<string, BucketGroup>()
  for (const entry of journal.entries) {
    const meta = periodMetaOf(entry, granularity)
    let group = groupMap.get(meta.key)
    if (!group) {
      group = { meta, order: groupMap.size, entries: [] }
      groupMap.set(meta.key, group)
    }
    group.entries.push(entry)
  }

  const sortedGroups = [...groupMap.values()].sort(
    (a, b) => a.meta.startDate.localeCompare(b.meta.startDate) || a.order - b.order,
  )

  const rows: PeriodTrialBalanceRow[] = sortedGroups.map((group) => {
    const bucketOpening = snapshotOf(balances)
    let sales = 0n
    let cashDelta = 0n
    let bankIn = 0n
    let bankOut = 0n
    let transferFee = 0n
    let needsReviewCount = 0

    for (const entry of group.entries) {
      balances.apply(entry.debit, entry.credit)
      totalEntryCount += 1

      if (entry.needsReview) {
        needsReviewCount += 1
        totalReviewCount += 1
      }

      for (const line of entry.debit) {
        const delta = journal.chart.signedDelta(line.account, 'debit', line.amount)
        if (line.account === 'sales') {
          sales += delta
          totalSales += delta
        } else if (line.account === 'cash') {
          cashDelta += delta
          totalCashDelta += delta
        } else if (line.account === 'transferFee') {
          transferFee += delta
          totalTransferFee += delta
        } else if (line.account === 'bank' || line.account === 'bankIn') {
          bankIn += line.amount
          totalBankIn += line.amount
        }
      }

      for (const line of entry.credit) {
        const delta = journal.chart.signedDelta(line.account, 'credit', line.amount)
        if (line.account === 'sales') {
          sales += delta
          totalSales += delta
        } else if (line.account === 'cash') {
          cashDelta += delta
          totalCashDelta += delta
        } else if (line.account === 'transferFee') {
          transferFee += delta
          totalTransferFee += delta
        } else if (line.account === 'bank' || line.account === 'bankOut') {
          bankOut += line.amount
          totalBankOut += line.amount
        }
      }
    }

    const bucketClosing = snapshotOf(balances)
    return {
      key: group.meta.key,
      label: group.meta.label,
      startDate: group.meta.startDate,
      endDate: group.meta.endDate,
      entryCount: group.entries.length,
      opening: bucketOpening,
      sales,
      cashDelta,
      bankIn,
      bankOut,
      transferFee,
      closing: bucketClosing,
      needsReviewCount,
      hasSpecialBalance: hasNonZeroSpecialBalance(bucketClosing),
      hasAlert: needsReviewCount > 0 || bucketClosing.settlementReceipts !== 0n,
    }
  })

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
