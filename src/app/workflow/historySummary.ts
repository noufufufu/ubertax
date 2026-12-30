import type { JournalPatternGroup } from '../../domain/ledger/index.ts'
import { calendarMonths, formatPeriodRange, type CalendarMonth } from '../../util/periods.ts'
import type { BankTransactionEvent } from '../services.ts'
import {
  getBankReconciliationFreshness,
  getEdgeCaseCheckFreshness,
  getMonthExportFreshness,
  type YearWorkflowState,
} from '../storage/workflowStorage.ts'

const JST_OFFSET_MS = 9 * 60 * 60 * 1000

/** タイムスタンプを短い月日（例: "4/5"）に変換する（JST基準） */
export function formatShortDate(timestamp: number): string {
  const d = new Date(timestamp + JST_OFFSET_MS)
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`
}

/** タイムスタンプを日付キー（"YYYY-MM-DD"、JST基準）に変換する */
export function formatDateKey(timestamp: number): string {
  const d = new Date(timestamp + JST_OFFSET_MS)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** エッジケースパターンの内容スナップショット（確認後の件数・科目構成変更検知用） */
export function buildEdgeCasePatternSnapshot(
  group: Pick<JournalPatternGroup, 'key' | 'count' | 'title' | 'debitAccounts' | 'creditAccounts'>,
): string {
  return `${group.key}|${group.count}|${group.debitAccounts.join('+')}/${group.creditAccounts.join('+')}|${group.title}`
}

export interface EdgeCaseCheckSummary {
  total: number
  checkedCount: number
  changedCount: number
  remainingCount: number
}

/** エッジケースパターン群の確認進捗を集計する */
export function summarizeEdgeCaseChecks(
  workflow: YearWorkflowState | undefined,
  edgePatterns: readonly JournalPatternGroup[],
): EdgeCaseCheckSummary {
  let checkedCount = 0
  let changedCount = 0
  for (const group of edgePatterns) {
    const freshness = getEdgeCaseCheckFreshness(
      workflow,
      group.key,
      buildEdgeCasePatternSnapshot(group),
    )
    if (freshness.status === 'valid') checkedCount += 1
    else if (freshness.status === 'changed') changedCount += 1
  }
  const total = edgePatterns.length
  return {
    total,
    checkedCount,
    changedCount,
    remainingCount: total - checkedCount,
  }
}

/** 銀行取引イベントの内容スナップショット（突合後の変更検知用） */
export function buildBankEventSnapshot(
  event: Pick<BankTransactionEvent, 'settlementDate' | 'kind' | 'amount' | 'breakdown'>,
): string {
  const parts = event.breakdown
    .map(item => `${item.accountName}:${item.amount.toString()}`)
    .sort()
  return `${event.settlementDate}|${event.kind}|${event.amount}|${parts.join(',')}`
}

export interface ExportHistorySummaryItem {
  dateKey: string
  dateLabel: string
  months: CalendarMonth[]
  rangeLabel: string
  staleMonths: CalendarMonth[]
  staleRangeLabel: string
  latestUpdatedAt: number | null
}

/**
 * 月別の exportedAt を操作日（YYYY-MM-DD）単位でグルーピングした「書き出し履歴の要約」を返す。
 * 新しい操作日順に並べる。
 */
export function summarizeExportHistory(
  workflow: YearWorkflowState | undefined,
): ExportHistorySummaryItem[] {
  if (!workflow) return []
  const groups = new Map<string, {
    dateLabel: string
    months: CalendarMonth[]
    staleMonths: CalendarMonth[]
    latestUpdatedAt: number | null
  }>()

  for (const month of calendarMonths) {
    const freshness = getMonthExportFreshness(workflow, month)
    if (freshness.status === 'none' || freshness.exportedAt === null) continue
    const key = formatDateKey(freshness.exportedAt)
    let group = groups.get(key)
    if (!group) {
      group = {
        dateLabel: formatShortDate(freshness.exportedAt),
        months: [],
        staleMonths: [],
        latestUpdatedAt: null,
      }
      groups.set(key, group)
    }
    group.months.push(month)
    if (freshness.status === 'stale') {
      group.staleMonths.push(month)
      if (freshness.upstreamUpdatedAt > (group.latestUpdatedAt ?? 0)) {
        group.latestUpdatedAt = freshness.upstreamUpdatedAt
      }
    }
  }

  return [...groups.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([dateKey, group]) => ({
      dateKey,
      dateLabel: group.dateLabel,
      months: group.months,
      rangeLabel: formatPeriodRange(group.months),
      staleMonths: group.staleMonths,
      staleRangeLabel: group.staleMonths.length ? formatPeriodRange(group.staleMonths) : '',
      latestUpdatedAt: group.latestUpdatedAt,
    }))
}

export interface BankReconciliationHistorySummaryItem {
  dateKey: string
  dateLabel: string
  count: number
  changedCount: number
}

/**
 * 銀行取引の突合記録を操作日（YYYY-MM-DD）単位でグルーピングした「突合履歴の要約」を返す。
 * タイムスタンプを持たない旧データ（reconciledAt === null）は dateKey: '' にまとめる。
 */
export function summarizeBankReconciliationHistory(
  workflow: YearWorkflowState | undefined,
  bankEvents: readonly BankTransactionEvent[],
): BankReconciliationHistorySummaryItem[] {
  if (!workflow || !bankEvents.length) return []
  const groups = new Map<string, { dateLabel: string; count: number; changedCount: number }>()

  for (const event of bankEvents) {
    const snapshot = buildBankEventSnapshot(event)
    const freshness = getBankReconciliationFreshness(workflow, event.key, snapshot)
    if (freshness.status === 'none') continue
    const key = freshness.reconciledAt !== null ? formatDateKey(freshness.reconciledAt) : ''
    const label = freshness.reconciledAt !== null ? formatShortDate(freshness.reconciledAt) : '日付不明'
    let group = groups.get(key)
    if (!group) {
      group = { dateLabel: label, count: 0, changedCount: 0 }
      groups.set(key, group)
    }
    group.count += 1
    if (freshness.status === 'changed') group.changedCount += 1
  }

  return [...groups.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([dateKey, group]) => ({
      dateKey,
      dateLabel: group.dateLabel,
      count: group.count,
      changedCount: group.changedCount,
    }))
}
