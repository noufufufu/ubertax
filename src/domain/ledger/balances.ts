import type { AccountId } from './accounts.ts'
import type { ChartOfAccounts } from './chartOfAccounts.ts'
import type { BalanceMap, PayoutBalance, PostingLine } from './types.ts'

/**
 * 勘定科目ごとの残高状態を管理するドメインオブジェクト。
 */
export class AccountBalances {
  private readonly chart: ChartOfAccounts
  private readonly values: BalanceMap

  constructor(chart: ChartOfAccounts, initial?: Partial<Record<AccountId, bigint>>) {
    this.chart = chart
    this.values = chart.createZeroBalances()
    if (initial) {
      for (const account of chart.order) {
        const value = initial[account]
        if (value !== undefined) this.values[account] = value
      }
    }
  }

  get(account: AccountId): bigint {
    return this.values[account] ?? 0n
  }

  /**
   * 借方・貸方の仕訳行を適用し、影響を受けた科目の取引後残高スナップショットを返す。
   */
  apply(debit: readonly PostingLine[], credit: readonly PostingLine[]): Partial<Record<AccountId, bigint>> {
    const after: Partial<Record<AccountId, bigint>> = {}
    for (const [side, lines] of [['debit', debit], ['credit', credit]] as const) {
      for (const { account, amount } of lines) {
        const next = this.get(account) + this.chart.signedDelta(account, side, amount)
        this.values[account] = next
        after[account] = next
      }
    }
    return after
  }

  /** 週開始時点における前週確定分の振込待ち残高をスナップショットする */
  payoutSnapshot(): PayoutBalance {
    return {
      receivable: this.values.receivable,
      advance: this.values.advance,
    }
  }

  /** 前週振込待ち分を除いた、今週の相殺に使用可能な売掛金残高 */
  availableReceivable(payout: PayoutBalance): bigint {
    return this.values.receivable - payout.receivable
  }

  /** 前週振込待ち分を除いた、今週の相殺に使用可能な仮払金残高 */
  availableAdvance(payout: PayoutBalance): bigint {
    return this.values.advance - payout.advance
  }

  /** 年初途中週の預り金を前期繰越売掛金と相殺済みとしてゼロ化する */
  clearDepositsHeld(): bigint {
    const previous = this.values.depositsHeld
    this.values.depositsHeld = 0n
    return previous
  }

  /** 全科目の現在残高をコピーして返す */
  toRecord(): BalanceMap {
    return { ...this.values }
  }
}
