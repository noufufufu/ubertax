import type { AccountDefinition, AccountId, BaseAccountId } from './accounts.ts'

export interface BusinessWeek {
  readonly start: string
  readonly end: string
  readonly close: number
  readonly number: number
}

export interface PostingLine {
  account: AccountId
  amount: bigint
}

export interface JournalContext {
  id?: string
  serviceId?: string
  date: string
  businessDate?: string
  timestamp?: number
  week?: BusinessWeek
  weekClose?: number
  periodEnd?: string
  selectionDate?: string
}

export interface JournalIssue {
  recordId?: string
  date: string | null
  message: string
}

export interface PayoutBalance {
  receivable: bigint
  advance: bigint
}

export type BalanceMap = Partial<Record<AccountId, bigint>> & Record<BaseAccountId, bigint>
export type LedgerAccountsMap = Partial<Record<AccountId, AccountDefinition>> & Record<BaseAccountId, AccountDefinition>
export type OpeningBalancesInput = Partial<Record<AccountId, number>>
