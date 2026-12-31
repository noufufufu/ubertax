import { expect } from 'vitest'
import { parseDmcPeriod } from '../../../src/domain/dmc/index.ts'
import type { DmcPaymentStatement } from '../../../src/domain/dmc/types.ts'
import type { RocketNowStatement } from '../../../src/domain/rocketnow/types.ts'
import { validateUberWeeklySummary } from '../../../src/domain/uberPdf/index.ts'
import type { UberWeeklyItem, UberWeeklyStatement } from '../../../src/domain/uberPdf/types.ts'

export type UberSyntheticEvent =
  | { kind: 'delivery'; date: string; sales: number; cash?: number }
  | { kind: 'refund'; date: string; amount: number; memo?: string }
  | { kind: 'arrears'; date: string; amount: number }
  | { kind: 'bankTransfer'; date: string; amount: number }

export interface UberSyntheticWeekSpec {
  startDate: string
  endDate: string
  crossesYearBoundary?: boolean
  rawPeriod?: string
  pastWeekEvents?: number
  openingBalanceOverride?: number
  omitItems?: boolean
  omitPeriod?: boolean
  forceValidationFail?: boolean
  events: UberSyntheticEvent[]
}

export interface UberDatasetSpec {
  id: string
  initialOpeningBalance: number
  weeks: UberSyntheticWeekSpec[]
}

export interface DmcSyntheticStatementSpec {
  periodKey: string
  statementDate?: string
  omitPeriod?: boolean
  regularReward: number
  itemCompensation?: number
  campaignReward?: number
  cashOffset?: number
  transferFee?: number
  rewardOffsetAdjustment?: number
  seizureAdjustment?: number
  otherAdjustment?: number
  totalPayoutOverride?: number
}

export interface DmcDatasetSpec {
  id: string
  statements: DmcSyntheticStatementSpec[]
}

export interface RocketNowSyntheticStatementSpec {
  id: string
  startDate: string
  endDate: string
  detail?: string
  payoutDate: string
  amount: number
  deliveryCount?: number | null
}

export interface RocketNowDatasetSpec {
  id: string
  statements: RocketNowSyntheticStatementSpec[]
}

export interface ServiceDatasetsFile {
  uber: UberDatasetSpec[]
  dmc: DmcDatasetSpec[]
  rocketnow: RocketNowDatasetSpec[]
}

function rawMonthDay(isoDate: string): string {
  const [, m, d] = isoDate.split('-').map(Number)
  return `${m}月${d}日`
}

export function buildUberStatements(
  weeks: readonly UberSyntheticWeekSpec[],
  initialOpeningBalance: number,
): UberWeeklyStatement[] {
  let prevClosing = initialOpeningBalance
  const statements: UberWeeklyStatement[] = []

  for (let i = 0; i < weeks.length; i++) {
    const spec = weeks[i]
    const openingBalance = spec.openingBalanceOverride ?? prevClosing
    const startYear = Number(spec.startDate.slice(0, 4))
    const endYear = Number(spec.endDate.slice(0, 4))
    const crossesYearBoundary = spec.crossesYearBoundary ?? (startYear !== endYear)

    let sales = 0
    let cashReceived = 0
    let bankTransfer = 0
    let refundNonArrears = 0
    let arrearsCollection = 0
    let runningTotal = openingBalance
    let bankTransferDate: string | null = null
    let arrearsCollectionDate: string | null = null
    const items: UberWeeklyItem[] = []

    for (const ev of spec.events) {
      if (ev.kind === 'delivery') {
        const cash = ev.cash ?? 0
        sales += ev.sales
        cashReceived += cash
        runningTotal += ev.sales - cash
        items.push({
          date: ev.date,
          rawDate: rawMonthDay(ev.date),
          event: 'Delivery',
          payout: ev.sales,
          refund: 0,
          payin: -cash,
          total: runningTotal,
          isBankTransfer: false,
          isCash: cash > 0,
          isArrearsCollection: false,
        })
      } else if (ev.kind === 'refund') {
        refundNonArrears += ev.amount
        runningTotal += ev.amount
        items.push({
          date: ev.date,
          rawDate: rawMonthDay(ev.date),
          event: ev.memo ?? '調整',
          payout: 0,
          refund: ev.amount,
          payin: 0,
          total: runningTotal,
          isBankTransfer: false,
          isCash: false,
          isArrearsCollection: false,
        })
      } else if (ev.kind === 'arrears') {
        arrearsCollection += ev.amount
        arrearsCollectionDate ??= ev.date
        runningTotal += ev.amount
        items.push({
          date: ev.date,
          rawDate: rawMonthDay(ev.date),
          event: `未払金の回収 ${rawMonthDay(ev.date)}`,
          payout: 0,
          refund: ev.amount,
          payin: 0,
          total: runningTotal,
          isBankTransfer: false,
          isCash: false,
          isArrearsCollection: true,
        })
      } else if (ev.kind === 'bankTransfer') {
        bankTransfer += ev.amount
        bankTransferDate ??= ev.date
        runningTotal -= ev.amount
        items.push({
          date: ev.date,
          rawDate: rawMonthDay(ev.date),
          event: '銀行口座に振込済み',
          payout: 0,
          refund: 0,
          payin: -ev.amount,
          total: runningTotal,
          isBankTransfer: true,
          isCash: false,
          isArrearsCollection: false,
        })
      }
    }

    const pastWeekEvents = spec.pastWeekEvents ?? 0
    const refundsAndExpenses = refundNonArrears + arrearsCollection
    const payoutTotal = cashReceived + bankTransfer
    const closingBalance =
      openingBalance - payoutTotal + sales + pastWeekEvents + refundsAndExpenses

    const validations = spec.forceValidationFail
      ? [{ expr: 'forced-fail', label: '検算エラー', ok: false, value: false, error: 'forced mismatch' }]
      : validateUberWeeklySummary({
          openingBalance,
          sales,
          pastWeekEvents,
          refundsAndExpenses,
          payoutTotal,
          cashReceived,
          bankTransfer,
          closingBalance,
        })

    if (!spec.forceValidationFail) {
      expect(validations.every(v => v.ok), `Synthetic week ${spec.startDate}..${spec.endDate} summary check`).toBe(true)
    }

    statements.push({
      sourceFileName: `synthetic_${spec.startDate}_${i}.pdf`,
      pageCount: 2,
      period: spec.omitPeriod
        ? null
        : {
            periodKey: `${spec.startDate}..${spec.endDate}`,
            startDate: spec.startDate,
            endDate: spec.endDate,
            startYear,
            endYear,
            crossesYearBoundary,
            rawPeriod: spec.rawPeriod ?? `${rawMonthDay(spec.startDate)}〜${rawMonthDay(spec.endDate)}`,
          },
      openingBalance,
      sales,
      pastWeekEvents,
      refundsAndExpenses,
      payoutTotal,
      cashReceived,
      bankTransfer,
      closingBalance,
      bankTransferDate,
      arrearsCollection,
      arrearsCollectionDate,
      items: spec.omitItems ? [] : items,
      validations,
      allValidationsPassed: validations.every(v => v.ok),
    })

    prevClosing = closingBalance
  }

  return statements
}

export function buildDmcStatements(
  specs: readonly DmcSyntheticStatementSpec[],
): DmcPaymentStatement[] {
  return specs.map((spec) => {
    const period = spec.omitPeriod ? null : parseDmcPeriod('', `${spec.periodKey}.pdf`)
    const itemCompensation = spec.itemCompensation ?? 0
    const campaignReward = spec.campaignReward ?? 0
    const cashOffset = spec.cashOffset ?? 0
    const transferFee = spec.transferFee ?? 0
    const rewardOffsetAdjustment = spec.rewardOffsetAdjustment ?? 0
    const seizureAdjustment = spec.seizureAdjustment ?? 0
    const otherAdjustment = spec.otherAdjustment ?? 0
    const grossSales = spec.regularReward + itemCompensation + campaignReward + otherAdjustment
    const totalPayout = spec.totalPayoutOverride ?? (
      grossSales + cashOffset + transferFee + rewardOffsetAdjustment + seizureAdjustment
    )

    return {
      sourceFileName: `${spec.periodKey}.pdf`,
      pageCount: 2,
      statementDate: spec.statementDate ?? '',
      period,
      regularReward: spec.regularReward,
      baseReward: spec.regularReward,
      baseRewardCount: 1,
      boostReward: 0,
      itemCompensation,
      itemCompensationCount: itemCompensation > 0 ? 1 : 0,
      campaignReward,
      cashOffset,
      adjustmentTotal: rewardOffsetAdjustment + seizureAdjustment + otherAdjustment,
      rewardOffsetAdjustment,
      seizureAdjustment,
      otherAdjustment,
      transferFee,
      transferFeeCount: transferFee !== 0 ? 1 : 0,
      subtotal: grossSales,
      consumptionTax: Math.round(grossSales / 11),
      nonTaxableSubtotal: cashOffset,
      totalPayout,
      cashCollectedTotal: Math.abs(cashOffset),
      cashDepositBalance: 0,
      deliveries: [],
      transformed: null,
      validations: [],
      allValidationsPassed: true,
      score: 100,
    }
  })
}

export function buildRocketNowStatements(
  specs: readonly RocketNowSyntheticStatementSpec[],
): RocketNowStatement[] {
  return specs.map(spec => ({
    id: spec.id,
    startDate: spec.startDate,
    endDate: spec.endDate,
    detail: spec.detail ?? '配達',
    payoutDate: spec.payoutDate,
    deliveryCount: spec.deliveryCount ?? null,
    amount: spec.amount,
  }))
}
