import { buildDmcJournal, makeDmcPreviewStatements, type DmcLedgerSettings } from './dmc/index.ts'
import type { CommonLedgerSettings, JournalEntry, LedgerAccountsMap } from './ledger/index.ts'
import { buildRocketNowJournal } from './rocketnow/index.ts'
import { buildUberPdfJournal, type UberWeeklyStatement } from './uberPdf/index.ts'

export type ScenarioEntryRole = 'premise' | 'current' | 'closing'

export interface ScenarioJournalRow {
  readonly role: ScenarioEntryRole
  readonly entry: JournalEntry
}

export interface ActivityScenarioCase {
  readonly id: string
  readonly service: 'uber' | 'demaekan' | 'rocketnow'
  readonly activity: string
  readonly premise: string
  readonly boundary: string
  readonly note?: string
  readonly rows: readonly ScenarioJournalRow[]
}

export interface ActivityScenarioGroup {
  readonly activity: string
  readonly cases: readonly ActivityScenarioCase[]
}

function makeUberStatement(
  year: number,
  weekStart: string,
  weekEnd: string,
  fields: {
    openingBalance?: number
    sales: number
    cashReceived: number
    bankTransfer: number
    closingBalance?: number
    bankTransferDate: string
  },
): UberWeeklyStatement {
  const openingBalance = fields.openingBalance ?? 0
  const closingBalance = fields.closingBalance ?? 0
  return {
    sourceFileName: `${weekStart}.pdf`,
    pageCount: 1,
    period: {
      periodKey: `${weekStart}..${weekEnd}`,
      startDate: weekStart,
      endDate: weekEnd,
      startYear: year,
      endYear: year,
      crossesYearBoundary: false,
      rawPeriod: `${weekStart}〜${weekEnd}`,
    },
    openingBalance,
    sales: fields.sales,
    pastWeekEvents: 0,
    refundsAndExpenses: 0,
    payoutTotal: fields.sales,
    cashReceived: fields.cashReceived,
    bankTransfer: fields.bankTransfer,
    closingBalance,
    bankTransferDate: fields.bankTransferDate,
    items: [],
    validations: [],
    allValidationsPassed: true,
  }
}

function splitRowsByRecordId(
  entries: readonly JournalEntry[],
  isBank: (recordId: string | undefined) => boolean,
): { closingRows: ScenarioJournalRow[]; bankRows: ScenarioJournalRow[] } {
  const closingRows: ScenarioJournalRow[] = []
  const bankRows: ScenarioJournalRow[] = []
  for (const entry of entries) {
    if (isBank(entry.recordId)) {
      bankRows.push({ role: 'current', entry })
    } else {
      closingRows.push({ role: 'current', entry })
    }
  }
  return { closingRows, bankRows }
}

/**
 * Uber Eats（週明細 PDF）の主要 Activity / 前提 / 境界シナリオを、現在の帳簿設定で仕訳展開して返す。
 */
export function buildUberPreviewScenarios(
  year: number,
  commonSettings: CommonLedgerSettings,
  options: {
    omitCashOffsetAsCashSale?: boolean
    useIntermediateAccount?: boolean
  } = {},
): ActivityScenarioCase[] {
  const normalResult = buildUberPdfJournal(
    [
      makeUberStatement(year, `${year}-04-07`, `${year}-04-13`, {
        sales: 24000,
        cashReceived: 4000,
        bankTransfer: 20000,
        bankTransferDate: `${year}-04-15`,
      }),
    ],
    {
      year,
      settings: commonSettings,
      omitCashOffsetAsCashSale: options.omitCashOffsetAsCashSale,
      useIntermediateAccount: options.useIntermediateAccount,
    },
  )
  const normalSplit = splitRowsByRecordId(
    normalResult.journal.entries,
    id => Boolean(id?.includes(':bank')),
  )

  const cashOverResult = buildUberPdfJournal(
    [
      makeUberStatement(year, `${year}-05-12`, `${year}-05-18`, {
        sales: 7000,
        cashReceived: 10000,
        bankTransfer: -3000,
        bankTransferDate: `${year}-05-19`,
      }),
    ],
    {
      year,
      settings: commonSettings,
      omitCashOffsetAsCashSale: options.omitCashOffsetAsCashSale,
      useIntermediateAccount: options.useIntermediateAccount,
    },
  )
  const cashOverSplit = splitRowsByRecordId(
    cashOverResult.journal.entries,
    id => Boolean(id?.includes(':bank')),
  )

  return [
    {
      id: 'uber-weekly-cash-offset',
      service: 'uber',
      activity: '週締め（売上＋現金受取の相殺）',
      premise: '残高なし',
      boundary: '売上 24,000円 ＞ 現金受取 4,000円',
      rows: normalSplit.closingRows,
    },
    {
      id: 'uber-weekly-bank-deposit',
      service: 'uber',
      activity: '報酬入金（銀行振込）',
      premise: '売掛金あり（20,000円）',
      boundary: '振込入金 20,000円',
      rows: normalSplit.bankRows,
    },
    {
      id: 'uber-weekly-cash-over-closing',
      service: 'uber',
      activity: '週締め（現金超過・預り金発生）',
      premise: '残高なし',
      boundary: '売上 7,000円 ＜ 現金受取 10,000円（超過 3,000円）',
      rows: cashOverSplit.closingRows,
    },
    {
      id: 'uber-weekly-bank-return',
      service: 'uber',
      activity: '預り金返済送金（Uber へ返還）',
      premise: '預り金あり（3,000円）',
      boundary: '返還送金 3,000円',
      rows: cashOverSplit.bankRows,
    },
  ]
}

/**
 * 出前館の主要 Activity / 前提 / 境界シナリオを、現在の帳簿設定で仕訳展開して返す。
 */
export function buildDmcPreviewScenarios(
  year: number,
  commonSettings: CommonLedgerSettings,
  dmcSettings: Partial<DmcLedgerSettings> | null | undefined,
  useIntermediateAccount: boolean,
): ActivityScenarioCase[] {
  const result = buildDmcJournal(makeDmcPreviewStatements(year), {
    year,
    settings: commonSettings,
    dmcSettings,
    useIntermediateAccount,
  })

  const { closingRows, bankRows } = splitRowsByRecordId(
    result.journal.entries,
    id => Boolean(id?.endsWith(':payment')),
  )

  return [
    {
      id: 'dmc-closing-cash-offset',
      service: 'demaekan',
      activity: '半月締め（報酬＋現金代引相殺）',
      premise: '現金代引相殺あり（3,500円）',
      boundary: '報酬 16,000円 ＞ 現金代引相殺 3,500円',
      rows: closingRows,
    },
    {
      id: 'dmc-payment-with-fee',
      service: 'demaekan',
      activity: '報酬着金（銀行振込＋振込手数料）',
      premise: '売掛金あり（12,500円）',
      boundary: '振込 12,280円 ＋ 振込手数料 220円',
      rows: bankRows,
    },
  ]
}

export function buildRocketNowPreviewScenarios(
  year: number,
  commonSettings: CommonLedgerSettings,
  useIntermediateAccount: boolean,
): ActivityScenarioCase[] {
  const result = buildRocketNowJournal(
    [
      {
        id: `${year}-11-12..${year}-11-18`,
        startDate: `${year}-11-12`,
        endDate: `${year}-11-18`,
        detail: '配達',
        payoutDate: `${year}-11-21`,
        deliveryCount: 8,
        amount: 12000,
      },
    ],
    {
      year,
      settings: commonSettings,
      useIntermediateAccount,
    },
  )

  const { closingRows, bankRows } = splitRowsByRecordId(
    result.journal.entries,
    id => Boolean(id?.endsWith(':payment')),
  )

  return [
    {
      id: 'rocketnow-weekly-sales',
      service: 'rocketnow',
      activity: '週締め（売上計上）',
      premise: '現金取引なし',
      boundary: '総支払額 12,000円（10%税込）',
      rows: closingRows,
    },
    ...(bankRows.length > 0
      ? [
          {
            id: 'rocketnow-weekly-payout',
            service: 'rocketnow' as const,
            activity: '報酬着金（銀行振込）',
            premise: '売掛金あり（12,000円）',
            boundary: '振込 12,000円（振込手数料なし）',
            rows: bankRows,
          },
        ]
      : []),
  ]
}

export function groupScenariosByActivity(
  cases: readonly ActivityScenarioCase[],
): ActivityScenarioGroup[] {
  const map = new Map<string, ActivityScenarioCase[]>()
  for (const c of cases) {
    let list = map.get(c.activity)
    if (!list) {
      list = []
      map.set(c.activity, list)
    }
    list.push(c)
  }
  return [...map.entries()].map(([activity, list]) => ({ activity, cases: list }))
}

export type { LedgerAccountsMap }
