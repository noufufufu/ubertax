import type {
  AccountNameMap,
  Activity,
  BalanceMap,
  GenericOffsetMode,
  SettlementPeriod,
} from '../../../src/domain/ledger/index.ts'

export interface LedgerSyntheticEvent {
  id: string
  date: string
  label: string
  sales?: number
  cashReceived?: number
  bankDeposit?: number
  transferFee?: number
  bankReturn?: number
}

export interface LedgerSyntheticPeriodBucket {
  period: SettlementPeriod
  events: LedgerSyntheticEvent[]
}

export interface LedgerTimelineDataset {
  id: string
  year: number
  openingBalances: Partial<Record<keyof BalanceMap, number>>
  periods: LedgerSyntheticPeriodBucket[]
}

export interface LedgerCaseDataset {
  id: string
  year: number
  openingBalances: Partial<Record<keyof BalanceMap, number>>
  offsetMode: GenericOffsetMode
  cashSale: boolean
  useIntermediateAccount: boolean
  accountNames?: AccountNameMap
  cutoff?: number
  unsettledOpeningPeriodKey?: string
  periods: LedgerSyntheticPeriodBucket[]
}

export interface LedgerDatasetsFile {
  timelines: LedgerTimelineDataset[]
  cases: LedgerCaseDataset[]
}

export interface LedgerOracle {
  openingBalances: Partial<BalanceMap>
  sales: bigint
  cash: bigint
  bankIn: bigint
  transferFee: bigint
  bankOut: bigint
  expectedNetBalance: bigint
}

export function toOpeningBalanceMap(
  input: Partial<Record<keyof BalanceMap, number>>,
): Partial<BalanceMap> {
  const result: Partial<BalanceMap> = {}
  for (const [k, v] of Object.entries(input)) {
    if (v !== undefined) {
      result[k as keyof BalanceMap] = BigInt(v)
    }
  }
  return result
}

export function buildLedgerActivities(
  periods: readonly LedgerSyntheticPeriodBucket[],
  year: number,
  openingInput: Partial<Record<keyof BalanceMap, number>>,
): { activities: Activity[]; oracle: LedgerOracle } {
  const openingBalances = toOpeningBalanceMap(openingInput)
  const activities: Activity[] = []

  let sales = 0n
  let cash = 0n
  let bankIn = 0n
  let transferFee = 0n
  let bankOut = 0n

  for (const bucket of periods) {
    for (const ev of bucket.events) {
      const s = BigInt(ev.sales ?? 0)
      const c = BigInt(ev.cashReceived ?? 0)
      const bd = BigInt(ev.bankDeposit ?? 0)
      const tf = BigInt(ev.transferFee ?? 0)
      const br = BigInt(ev.bankReturn ?? 0)

      activities.push({
        id: ev.id,
        date: ev.date,
        period: bucket.period,
        label: ev.label,
        amounts: {
          sales: s,
          cashReceived: c,
          bankDeposit: bd,
          transferFee: tf,
          bankReturn: br,
        },
      })

      if (Number(ev.date.slice(0, 4)) === year) {
        sales += s
        cash += c
        bankIn += bd
        transferFee += tf
        bankOut += br
      }
    }
  }

  const openRec = openingBalances.receivable ?? 0n
  const openAdv = openingBalances.advance ?? 0n
  const openDep = openingBalances.depositsHeld ?? 0n
  const expectedNetBalance = openRec + openAdv - openDep + sales - cash - bankIn - transferFee + bankOut

  return {
    activities,
    oracle: {
      openingBalances,
      sales,
      cash,
      bankIn,
      transferFee,
      bankOut,
      expectedNetBalance,
    },
  }
}

export function computeMultiYearLedgerOracle(
  periods: readonly LedgerSyntheticPeriodBucket[],
  years: readonly number[],
  initialOpeningInput: Partial<Record<keyof BalanceMap, number>>,
): { sales: bigint; cash: bigint; bankIn: bigint; transferFee: bigint; bankOut: bigint; expectedNetBalance: bigint } {
  const yearSet = new Set(years)
  const opening = toOpeningBalanceMap(initialOpeningInput)
  let sales = 0n
  let cash = 0n
  let bankIn = 0n
  let transferFee = 0n
  let bankOut = 0n

  for (const bucket of periods) {
    for (const ev of bucket.events) {
      if (!yearSet.has(Number(ev.date.slice(0, 4)))) continue
      sales += BigInt(ev.sales ?? 0)
      cash += BigInt(ev.cashReceived ?? 0)
      bankIn += BigInt(ev.bankDeposit ?? 0)
      transferFee += BigInt(ev.transferFee ?? 0)
      bankOut += BigInt(ev.bankReturn ?? 0)
    }
  }

  const openRec = opening.receivable ?? 0n
  const openAdv = opening.advance ?? 0n
  const openDep = opening.depositsHeld ?? 0n
  return {
    sales,
    cash,
    bankIn,
    transferFee,
    bankOut,
    expectedNetBalance: openRec + openAdv - openDep + sales - cash - bankIn - transferFee + bankOut,
  }
}
