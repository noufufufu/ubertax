import {
  ledgerAccounts,
  type AccountDefinition,
  type AccountId,
  type AccountNameMap,
  type NormalSide,
} from './accounts.ts'
import type { BalanceMap, LedgerAccountsMap, PostingLine } from './types.ts'

/**
 * 勘定科目表。科目名の解決・貸借増減方向・表示順比較を責務に持つ。
 */
export class ChartOfAccounts {
  readonly accounts: LedgerAccountsMap
  readonly bankIn: 'bank' | 'bankIn'
  readonly bankOut: 'bank' | 'bankOut'
  readonly order: readonly AccountId[]

  constructor(accountNames: AccountNameMap = {}) {
    const resolved = ledgerAccounts(accountNames)
    this.accounts = resolved.accounts
    this.bankIn = resolved.bankIn
    this.bankOut = resolved.bankOut
    this.order = Object.keys(this.accounts) as AccountId[]
  }

  has(account: string): account is AccountId {
    return Object.hasOwn(this.accounts, account)
  }

  get(account: AccountId): AccountDefinition {
    const definition = this.accounts[account]
    if (!definition) {
      throw new RangeError(`未定義の勘定科目です: ${account}`)
    }
    return definition
  }

  nameOf(account: AccountId): string {
    return this.accounts[account]?.name ?? account
  }

  signedDelta(account: AccountId, side: NormalSide, amount: bigint): bigint {
    return this.get(account).normalSide === side ? amount : -amount
  }

  createZeroBalances(): BalanceMap {
    return Object.fromEntries(this.order.map(account => [account, 0n])) as BalanceMap
  }

  comparePostingLines(left: readonly PostingLine[], right: readonly PostingLine[]): number {
    const ranks = (lines: readonly PostingLine[]) =>
      lines.map(({ account }) => this.order.indexOf(account)).sort((a, b) => a - b)
    const leftRanks = ranks(left)
    const rightRanks = ranks(right)
    const sharedLength = Math.min(leftRanks.length, rightRanks.length)
    for (let index = 0; index < sharedLength; index++) {
      const difference = leftRanks[index] - rightRanks[index]
      if (difference) return difference
    }
    return leftRanks.length - rightRanks.length
  }
}
