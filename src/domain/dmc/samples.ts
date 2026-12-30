import type { DmcPaymentStatement } from './types.ts'

/**
 * 帳簿設定プレビュー・出力テスト用の網羅的 出前館サンプル支払通知書を生成する。
 * 通常報酬・現金代引相殺・振込手数料を含む。
 */
export function makeDmcPreviewStatements(year: number): DmcPaymentStatement[] {
  return [
    {
      sourceFileName: `sample_${year}04early.pdf`,
      pageCount: 1,
      statementDate: `${year}/04/22`,
      period: {
        periodKey: `${year}04early`,
        year,
        month: 4,
        half: 'early',
        startDate: `${year}-04-01`,
        endDate: `${year}-04-15`,
        rawPeriod: `${year}/04/01〜${year}/04/15`,
      },
      regularReward: 15000,
      baseReward: 13000,
      baseRewardCount: 20,
      boostReward: 2000,
      itemCompensation: 0,
      itemCompensationCount: 0,
      campaignReward: 1000,
      cashOffset: -3500,
      adjustmentTotal: 0,
      rewardOffsetAdjustment: 0,
      seizureAdjustment: 0,
      otherAdjustment: 0,
      transferFee: -220,
      transferFeeCount: 1,
      subtotal: 15780,
      consumptionTax: 1434,
      nonTaxableSubtotal: -3500,
      totalPayout: 12280,
      cashCollectedTotal: 3500,
      cashDepositBalance: 0,
      deliveries: [],
      transformed: null,
      validations: [],
      allValidationsPassed: true,
      score: 1,
    },
  ]
}
