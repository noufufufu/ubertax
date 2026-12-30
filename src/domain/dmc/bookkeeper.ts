import { pad2, toBigIntYen } from '../../util/date.ts'
import {
  runPeriodBookkeeping,
  type Activity,
  type BalanceMap,
  type CommonLedgerSettings,
  type Journal,
  type JournalIssue,
  type SettlementPeriod,
} from '../ledger/index.ts'
import { initialDmcLedgerSettings, type DmcLedgerSettings } from './settings.ts'
import type { DmcPaymentStatement, DmcPeriodInfo } from './types.ts'

export interface DmcJournalOptions {
  year: number
  settings?: Partial<CommonLedgerSettings> | null
  dmcSettings?: Partial<DmcLedgerSettings> | null
  openingBalances?: Partial<BalanceMap>
  useIntermediateAccount?: boolean
  /** 期間キー (例: '202504early') ごとの実着金日 (YYYY-MM-DD) 上書き */
  paymentDateOverrides?: Readonly<Record<string, string>>
}

export interface DmcBankDepositEvent {
  recordId: string
  periodKey: string
  settlementDate: string
  amount: number
  transferFee: number
}

export interface DmcBookkeepingResult {
  journal: Journal
  bankEvents: DmcBankDepositEvent[]
  activities: Activity[]
}

export function normalizeDmcIsoDate(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const m = trimmed.match(/(\d{4})\s*[年/.-]\s*(\d{1,2})\s*[月/.-]\s*(\d{1,2})/)
  if (!m) return null
  return `${m[1]}-${pad2(Number(m[2]))}-${pad2(Number(m[3]))}`
}

/**
 * 支払通知書に支払日がない場合の標準着金予定日を推計する。
 * - 前半 (1〜15日) → 同月22日頃
 * - 後半 (16〜月末) → 翌月7日頃（12月後半は翌年1月7日）
 */
export function estimateDmcPaymentDate(period: DmcPeriodInfo): string {
  if (period.half === 'early') {
    return `${period.year}-${pad2(period.month)}-22`
  }
  const nextYear = period.month === 12 ? period.year + 1 : period.year
  const nextMonth = period.month === 12 ? 1 : period.month + 1
  return `${nextYear}-${pad2(nextMonth)}-07`
}

function formatPeriodLabel(period: DmcPeriodInfo): string {
  return `${period.month}月${period.half === 'early' ? '前半' : '後半'}`
}

/**
 * 出前館の半月支払通知書一覧を、サービス非依存の汎用 Activity[] へ変換する。
 *
 * - 締め日 Activity: 売上総額（振込手数料差引前）＋現金代引相殺額（超過預り金は現金返還済みのため含めない）
 * - 着金日 Activity: 銀行振込額＋振込手数料
 */
export function toDmcActivities(
  statements: readonly DmcPaymentStatement[],
  paymentDateOverrides?: Readonly<Record<string, string>>,
): { activities: Activity[]; issues: JournalIssue[] } {
  const sorted = [...statements].sort((a, b) => {
    const ka = a.period?.endDate ?? a.sourceFileName
    const kb = b.period?.endDate ?? b.sourceFileName
    return ka.localeCompare(kb)
  })

  const activities: Activity[] = []
  const issues: JournalIssue[] = []
  const seenPeriods = new Set<string>()

  for (const statement of sorted) {
    const periodInfo = statement.period
    if (!periodInfo) {
      issues.push({
        recordId: statement.sourceFileName,
        date: null,
        message: `対象期間を特定できないため仕訳をスキップしました: ${statement.sourceFileName}`,
      })
      continue
    }

    if (seenPeriods.has(periodInfo.periodKey)) {
      issues.push({
        recordId: periodInfo.periodKey,
        date: periodInfo.endDate,
        message: `期間 ${periodInfo.periodKey} の明細が重複しています（${statement.sourceFileName}）`,
      })
      continue
    }
    seenPeriods.add(periodInfo.periodKey)

    const periodLabel = formatPeriodLabel(periodInfo)
    const grossSales = toBigIntYen(
      statement.regularReward
      + statement.itemCompensation
      + statement.campaignReward
      + statement.otherAdjustment,
    )
    const cashOffsetAbs = toBigIntYen(Math.abs(statement.cashOffset))
    const transferFeeAbs = toBigIntYen(Math.abs(statement.transferFee))
    const totalPayout = toBigIntYen(statement.totalPayout)
    const receivableAmount = grossSales - cashOffsetAbs

    if (statement.rewardOffsetAdjustment !== 0 || statement.seizureAdjustment !== 0) {
      issues.push({
        recordId: periodInfo.periodKey,
        date: periodInfo.endDate,
        message: `${periodLabel}に特殊調整項目（報酬相殺: ${statement.rewardOffsetAdjustment}円 / 差押分: ${statement.seizureAdjustment}円）が含まれています。仕訳内容を確認してください。`,
      })
    }

    if (receivableAmount !== totalPayout + transferFeeAbs) {
      issues.push({
        recordId: periodInfo.periodKey,
        date: periodInfo.endDate,
        message: `${periodLabel}の売掛金計上額 (${receivableAmount}円) と振込額+振込手数料 (${totalPayout + transferFeeAbs}円) に差額があります。`,
      })
    }

    const period: SettlementPeriod = {
      key: periodInfo.periodKey,
      start: periodInfo.startDate,
      end: periodInfo.endDate,
      label: periodLabel,
    }

    // 1. 締め日 Activity（売上総額 + 相殺現金）
    if (grossSales > 0n || cashOffsetAbs > 0n) {
      activities.push({
        id: `dmc:${periodInfo.periodKey}:closing`,
        date: periodInfo.endDate,
        period,
        label: periodLabel,
        amounts: {
          sales: grossSales,
          cashReceived: cashOffsetAbs,
          bankDeposit: 0n,
          transferFee: 0n,
          bankReturn: 0n,
        },
      })
    }

    // 2. 着金日 Activity（銀行振込 + 振込手数料）
    if (totalPayout > 0n || transferFeeAbs > 0n) {
      const overrideDate = paymentDateOverrides?.[periodInfo.periodKey]
      const parsedStatementDate = normalizeDmcIsoDate(statement.statementDate)
      const paymentDate =
        overrideDate
        ?? (parsedStatementDate && parsedStatementDate >= periodInfo.endDate ? parsedStatementDate : null)
        ?? estimateDmcPaymentDate(periodInfo)

      activities.push({
        id: `dmc:${periodInfo.periodKey}:payment`,
        date: paymentDate,
        period,
        label: periodLabel,
        depositLabel: `${periodLabel} 売掛金入金`,
        feeLabel: `${periodLabel} 振込手数料`,
        amounts: {
          sales: 0n,
          cashReceived: 0n,
          bankDeposit: totalPayout,
          transferFee: transferFeeAbs,
          bankReturn: 0n,
        },
      })
    }
  }

  return { activities, issues }
}

/**
 * 出前館の半月支払通知書一覧を汎用 Activity 経由で共通 Journal へ記帳する。
 */
export function buildDmcJournal(
  statements: readonly DmcPaymentStatement[],
  options: DmcJournalOptions,
): DmcBookkeepingResult {
  const dmcSettings = initialDmcLedgerSettings(options.dmcSettings)
  const { journal, bankEvents: genericBankEvents, activities } = runPeriodBookkeeping(
    {
      year: options.year,
      serviceId: 'demaekan',
      settings: options.settings,
      defaultDescriptionTag: '[DMC]',
      openingBalances: options.openingBalances,
    },
    () => toDmcActivities(statements, options.paymentDateOverrides),
    {
      offsetMode: dmcSettings.omitCashOffsetAsCashSale ? 'immediate' : 'period',
      omissions: {
        cashSale: dmcSettings.omitCashOffsetAsCashSale,
        useIntermediateAccount: Boolean(options.useIntermediateAccount),
      },
    },
  )

  const bankEvents: DmcBankDepositEvent[] = genericBankEvents
    .filter(e => e.kind === '入金')
    .map(e => ({
      recordId: `dmc:${e.periodKey}`,
      periodKey: e.periodKey,
      settlementDate: e.settlementDate,
      amount: e.amount,
      transferFee: e.transferFee,
    }))

  return { journal, bankEvents, activities }
}
