import { yearOfDate } from '../../util/date.ts'
import type { Activity, ActivityPeriodBucket } from './activity.ts'
import { Journal, minBigInt, positivePostings, posting } from './journal.ts'
import type { JournalContext, PayoutBalance } from './types.ts'

export type GenericOffsetMode = 'period' | 'immediate'

export interface GenericOmissionRules {
  /** 相殺される現金を預り金経由せず「現金 / 売上」へ圧縮するか */
  readonly cashSale: boolean
  /** 銀行入金を普通預金ではなく中間科目（未収入金）で記帳するか */
  readonly useIntermediateAccount: boolean
}

export interface GenericBookkeepingOptions {
  readonly offsetMode: GenericOffsetMode
  readonly omissions: GenericOmissionRules
  /** 締め確定のカットオフ時刻 (ms)。指定時、period.close > cutoff の期間は締め相殺を保留する */
  readonly cutoff?: number
  /** 前期繰越売掛金が未決済の開始期間キー（ロック対象外にする場合） */
  readonly unsettledOpeningPeriodKey?: string
}

export interface GenericBankEvent {
  readonly activityId: string
  readonly periodKey: string
  readonly settlementDate: string
  readonly kind: '入金' | '返還送金'
  readonly amount: number
  readonly transferFee: number
}

function toJournalContext(activity: Activity): JournalContext {
  const date = activity.date
  return {
    id: activity.id,
    date,
    businessDate: activity.businessDate ?? date,
    timestamp: activity.timestamp,
    selectionDate: activity.selectionDate ?? date,
  }
}

function bookBankDepositAndFee(
  journal: Journal,
  activity: Activity,
  payout: PayoutBalance,
  options: GenericBookkeepingOptions,
  bankEvents: GenericBankEvent[],
): void {
  const { bankDeposit, transferFee } = activity.amounts
  if (bankDeposit <= 0n && transferFee <= 0n) return

  const settlementDate = activity.date
  if (yearOfDate(settlementDate) !== journal.year) return

  const ctx = toJournalContext(activity)

  if (bankDeposit > 0n) {
    const debitAccount = options.omissions.useIntermediateAccount ? 'bankTransit' : journal.bankIn
    const receivableAvail = journal.balances.get('receivable')
    const advanceAvail = journal.balances.get('advance')
    const receivablePart = minBigInt(bankDeposit, receivableAvail > 0n ? receivableAvail : 0n)
    const afterReceivable = bankDeposit - receivablePart
    const advancePart = minBigInt(afterReceivable, advanceAvail > 0n ? advanceAvail : 0n)
    const unmatched = afterReceivable - advancePart

    const creditLines = positivePostings([
      posting('receivable', receivablePart),
      posting('advance', advancePart),
      posting('settlementReceipts', unmatched),
    ])

    const entry = journal.post(
      ctx,
      activity.depositLabel ?? `${activity.label} 売掛金入金`,
      [posting(debitAccount, bankDeposit)],
      creditLines,
    )
    if (unmatched > 0n) {
      entry.needsReview = true
    }

    payout.receivable = payout.receivable > receivablePart ? payout.receivable - receivablePart : 0n
    payout.advance = payout.advance > advancePart ? payout.advance - advancePart : 0n

    bankEvents.push({
      activityId: activity.id,
      periodKey: activity.period.key,
      settlementDate,
      kind: '入金',
      amount: Number(bankDeposit),
      transferFee: Number(transferFee),
    })
  }

  if (transferFee > 0n) {
    const receivableAvail = journal.balances.get('receivable')
    const receivablePart = minBigInt(transferFee, receivableAvail > 0n ? receivableAvail : 0n)
    const unmatched = transferFee - receivablePart

    const creditLines = positivePostings([
      posting('receivable', receivablePart),
      posting('settlementReceipts', unmatched),
    ])

    const feeEntry = journal.post(
      ctx,
      activity.feeLabel ?? `${activity.label} 振込手数料`,
      [posting('transferFee', transferFee)],
      creditLines,
    )
    if (unmatched > 0n) {
      feeEntry.needsReview = true
    }

    payout.receivable = payout.receivable > receivablePart ? payout.receivable - receivablePart : 0n
  }
}

/**
 * 汎用 Activity バケット列を時系列に処理し、共通の相殺・省略・中間仕訳ルールで Journal へ記帳する。
 */
export function postActivityPeriods(
  journal: Journal,
  buckets: readonly ActivityPeriodBucket[],
  options: GenericBookkeepingOptions,
): GenericBankEvent[] {
  const bankEvents: GenericBankEvent[] = []

  for (const bucket of buckets) {
    const { period, activities } = bucket
    // 前期締め後の売掛金・仮払金は入金されるまで当期の相殺対象からロックする
    const payout: PayoutBalance =
      period.key === options.unsettledOpeningPeriodKey
        ? { receivable: 0n, advance: 0n }
        : journal.balances.payoutSnapshot()

    for (const activity of activities) {
      const { sales, cashReceived, bankReturn } = activity.amounts
      const ctx = toJournalContext(activity)

      if (yearOfDate(activity.date) === journal.year) {
        if (options.offsetMode === 'immediate' && options.omissions.cashSale && sales > 0n && cashReceived > 0n) {
          // 省略記帳: 相殺される現金を直接「現金 / 売上」へ圧縮し、残額のみ売掛金・預り金へ記帳
          const directCashSale = minBigInt(sales, cashReceived)
          const remainingSales = sales - directCashSale
          const remainingCash = cashReceived - directCashSale

          if (directCashSale > 0n) {
            journal.transfer(ctx, activity.label, 'cash', 'sales', directCashSale)
          }
          if (remainingSales > 0n) {
            journal.transfer(ctx, activity.label, 'receivable', 'sales', remainingSales)
          }
          if (remainingCash > 0n) {
            journal.transfer(ctx, activity.cashLabel ?? `${activity.label} 現金代引預り`, 'cash', 'depositsHeld', remainingCash)
          }
          const availRec = journal.balances.availableReceivable(payout)
          const offset = minBigInt(availRec > 0n ? availRec : 0n, journal.balances.get('depositsHeld'))
          if (offset > 0n) {
            journal.transfer(ctx, activity.offsetLabel ?? `${activity.label} 現金代引相殺`, 'depositsHeld', 'receivable', offset)
          }
          const availAdv = journal.balances.availableAdvance(payout)
          const advOffset = minBigInt(availAdv > 0n ? availAdv : 0n, journal.balances.get('depositsHeld'))
          if (advOffset > 0n) {
            journal.transfer(ctx, `${activity.label} 仮払金相殺`, 'depositsHeld', 'advance', advOffset)
          }
        } else {
          // 原則記帳: 売上総額を「売掛金 / 売上」、現金預りを「現金 / 預り金」
          if (sales > 0n) {
            journal.transfer(ctx, activity.label, 'receivable', 'sales', sales)
          }
          if (cashReceived > 0n) {
            journal.transfer(ctx, activity.cashLabel ?? `${activity.label} 現金代引預り`, 'cash', 'depositsHeld', cashReceived)
          }
          if (options.offsetMode === 'immediate') {
            const availRec = journal.balances.availableReceivable(payout)
            const offset = minBigInt(availRec > 0n ? availRec : 0n, journal.balances.get('depositsHeld'))
            if (offset > 0n) {
              journal.transfer(ctx, activity.offsetLabel ?? `${activity.label} 現金代引相殺`, 'depositsHeld', 'receivable', offset)
            }
            const availAdv = journal.balances.availableAdvance(payout)
            const advOffset = minBigInt(availAdv > 0n ? availAdv : 0n, journal.balances.get('depositsHeld'))
            if (advOffset > 0n) {
              journal.transfer(ctx, `${activity.label} 仮払金相殺`, 'depositsHeld', 'advance', advOffset)
            }
          }
        }
      }

      // 銀行入金・振込手数料
      bookBankDepositAndFee(journal, activity, payout, options, bankEvents)

      // 返還送金
      if (bankReturn > 0n) {
        const returnDate = activity.date
        if (yearOfDate(returnDate) === journal.year) {
          const returnCtx = toJournalContext(activity)
          const creditAccount = options.omissions.useIntermediateAccount ? 'bankReturnTransit' : journal.bankOut
          const depositsAvail = journal.balances.get('depositsHeld')
          const toDeposits = minBigInt(bankReturn, depositsAvail > 0n ? depositsAvail : 0n)
          const toAdvance = bankReturn - toDeposits
          const debitLines = positivePostings([
            posting('depositsHeld', toDeposits),
            posting('advance', toAdvance),
          ])
          journal.post(returnCtx, `${activity.label} 返還送金`, debitLines, [posting(creditAccount, bankReturn)])
          bankEvents.push({
            activityId: activity.id,
            periodKey: period.key,
            settlementDate: returnDate,
            kind: '返還送金',
            amount: Number(bankReturn),
            transferFee: 0,
          })
        }
      }
    }

    // 締め日相殺（period モード時）
    if (options.offsetMode === 'period') {
      const isClosed = options.cutoff === undefined || period.close === undefined || period.close <= options.cutoff
      if (isClosed && yearOfDate(period.end) === journal.year) {
        const availableReceivable = journal.balances.availableReceivable(payout)
        const depositsHeld = journal.balances.get('depositsHeld')
        const offsetAmount = minBigInt(
          availableReceivable > 0n ? availableReceivable : 0n,
          depositsHeld > 0n ? depositsHeld : 0n,
        )
        if (offsetAmount > 0n) {
          const boundaryCtx: JournalContext = {
            date: period.end,
            businessDate: period.end,
            selectionDate: period.end,
          }
          const periodLabel = period.label ?? period.key
          journal.transfer(boundaryCtx, `${periodLabel} 現金代引相殺`, 'depositsHeld', 'receivable', offsetAmount)
        }
        const availAdv = journal.balances.availableAdvance(payout)
        const advOffset = minBigInt(availAdv > 0n ? availAdv : 0n, journal.balances.get('depositsHeld'))
        if (advOffset > 0n) {
          const boundaryCtx: JournalContext = {
            date: period.end,
            businessDate: period.end,
            selectionDate: period.end,
          }
          const periodLabel = period.label ?? period.key
          journal.transfer(boundaryCtx, `${periodLabel} 仮払金相殺`, 'depositsHeld', 'advance', advOffset)
        }
      }
    }
  }

  return bankEvents
}
