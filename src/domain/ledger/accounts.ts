export type NormalSide = 'debit' | 'credit'

export interface AccountDefinition {
  name: string
  normalSide: NormalSide
}

export const accounts = {
  bank: { name: '普通預金', normalSide: 'debit' },
  sales: { name: '売上', normalSide: 'credit' },
  receivable: { name: '売掛金', normalSide: 'debit' },
  cash: { name: '現金', normalSide: 'debit' },
  depositsHeld: { name: '預り金', normalSide: 'credit' },
  advance: { name: '仮払金', normalSide: 'debit' },
  settlementReceipts: { name: '仮受金', normalSide: 'credit' },
  settlementPayments: { name: '仮払金', normalSide: 'debit' },
  bankTransit: { name: '未収入金', normalSide: 'debit' },
  bankReturnTransit: { name: '未払金', normalSide: 'credit' },
  transferFee: { name: '支払手数料', normalSide: 'debit' },
} as const satisfies Record<string, AccountDefinition>

export type BaseAccountId = keyof typeof accounts
export type AccountId = BaseAccountId | 'bankIn' | 'bankOut'
export type AccountNameMap = Partial<Record<AccountId, string>>
export type LedgerTaxMode = 'exempt' | 'taxable' | 'simplified'
export type SimplifiedBusinessClass = '1' | '2' | '3' | '4' | '5' | '6'

export interface CommonLedgerSettings {
  taxMode: LedgerTaxMode
  simplifiedClass: SimplifiedBusinessClass
  descriptionTag: string
  accountNames: AccountNameMap
}

export interface AccountOption {
  key: AccountId
  label: string
  defaultName: string
  example?: string
  description?: string
}

export const accountOptions: readonly AccountOption[] = [
  { key: 'bankIn', label: '銀行入金', defaultName: accounts.bank.name, example: '事業主貸', description: '家計用口座で受け取る場合' },
  { key: 'bankOut', label: '銀行からの返還送金', defaultName: accounts.bank.name, example: '事業主借', description: '家計の資金から支払う場合' },
  { key: 'bankTransit', label: '銀行入金の中間科目', defaultName: accounts.bankTransit.name, example: '未達入金', description: '入金着金日とのズレを2本仕訳で記帳する場合' },
  { key: 'bankReturnTransit', label: '返還送金の中間科目', defaultName: accounts.bankReturnTransit.name, example: '未達送金', description: '送金引落日とのズレを2本仕訳で記帳する場合' },
  { key: 'advance', label: '過剰送金', defaultName: accounts.advance.name, example: '未収入金', description: '返金を受ける権利と金額が確定している場合' },
  { key: 'settlementReceipts', label: '過入金・要確認', defaultName: accounts.settlementReceipts.name },
  { key: 'settlementPayments', label: '週締め前の返還送金', defaultName: accounts.settlementPayments.name },
  ...(Object.entries(accounts) as [BaseAccountId, AccountDefinition][])
    .filter(([key]) =>
      key !== 'bank'
      && key !== 'advance'
      && key !== 'bankTransit'
      && key !== 'bankReturnTransit'
      && key !== 'settlementReceipts'
      && key !== 'settlementPayments',
    )
    .map(([key, { name }]) => ({ key, label: name, defaultName: name })),
]

export function initialCommonLedgerSettings(
  previous?: Partial<CommonLedgerSettings> | null,
): CommonLedgerSettings {
  const taxMode: LedgerTaxMode =
    previous?.taxMode === 'taxable' || previous?.taxMode === 'simplified' ? previous.taxMode : 'exempt'
  const simplifiedClass: SimplifiedBusinessClass =
    previous?.simplifiedClass && ['1', '2', '3', '4', '5', '6'].includes(previous.simplifiedClass)
      ? previous.simplifiedClass as SimplifiedBusinessClass
      : '5'
  const descriptionTag = typeof previous?.descriptionTag === 'string' ? previous.descriptionTag.trim() : ''
  return {
    taxMode,
    simplifiedClass,
    descriptionTag,
    accountNames: { ...(previous?.accountNames ?? {}) },
  }
}

export interface ResolvedLedgerAccounts {
  accounts: Partial<Record<AccountId, AccountDefinition>> & Record<BaseAccountId, AccountDefinition>
  bankIn: 'bank' | 'bankIn'
  bankOut: 'bank' | 'bankOut'
}

const OWNER_CREDIT_ACCOUNT_NAMES = new Set(['事業主借', '店主借'])

export function ledgerAccounts(accountNames: AccountNameMap): ResolvedLedgerAccounts {
  const namedAccounts = Object.fromEntries(
    (Object.entries(accounts) as [BaseAccountId, AccountDefinition][]).map(([id, account]) => [
      id,
      {
        ...account,
        name: accountNames[id]?.trim() || account.name,
      },
    ]),
  ) as ResolvedLedgerAccounts['accounts']

  const cashInName = accountNames.bankIn?.trim() || accounts.bank.name
  const cashOutName = accountNames.bankOut?.trim() || accounts.bank.name
  if (cashInName === cashOutName) {
    namedAccounts.bank.name = cashInName
    return { accounts: namedAccounts, bankIn: 'bank', bankOut: 'bank' }
  }
  if (cashInName !== accounts.bank.name) {
    namedAccounts.bankIn = { name: cashInName, normalSide: 'debit' }
  }
  if (cashOutName !== accounts.bank.name) {
    namedAccounts.bankOut = {
      name: cashOutName,
      normalSide: OWNER_CREDIT_ACCOUNT_NAMES.has(cashOutName) ? 'credit' : 'debit',
    }
  }
  return {
    accounts: namedAccounts,
    bankIn: namedAccounts.bankIn ? 'bankIn' : 'bank',
    bankOut: namedAccounts.bankOut ? 'bankOut' : 'bank',
  }
}
