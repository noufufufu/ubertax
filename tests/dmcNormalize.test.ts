import { describe, expect, it } from 'vitest'
import {
  applyManualDmcStatementEdit,
  normalizeDmcStencilResult,
  parseDmcNumber,
  parseDmcPeriod,
} from '../src/domain/dmc/normalize.ts'

describe('dmc normalize', () => {
  it('金額・数量文字列を数値に変換できる', () => {
    expect(parseDmcNumber('￥11,583')).toBe(11583)
    expect(parseDmcNumber('￥-800')).toBe(-800)
    expect(parseDmcNumber('ー')).toBe(0)
    expect(parseDmcNumber('1,222')).toBe(1222)
    expect(parseDmcNumber('1.6')).toBe(1.6)
    expect(parseDmcNumber(null)).toBe(0)
    expect(parseDmcNumber(-220)).toBe(-220)
  })

  it('対象期間文字列とファイル名から半月期間情報を解析できる', () => {
    expect(parseDmcPeriod('2025年04月01日～2025年04月15日')).toEqual({
      periodKey: '202504early',
      year: 2025,
      month: 4,
      half: 'early',
      startDate: '2025-04-01',
      endDate: '2025-04-15',
      rawPeriod: '2025年04月01日～2025年04月15日',
    })

    expect(parseDmcPeriod('2025/05/16〜2025/05/31')).toEqual({
      periodKey: '202505late',
      year: 2025,
      month: 5,
      half: 'late',
      startDate: '2025-05-16',
      endDate: '2025-05-31',
      rawPeriod: '2025/05/16〜2025/05/31',
    })

    expect(parseDmcPeriod('', 'payment_notification_kojin0000000_202504late.pdf')).toEqual({
      periodKey: '202504late',
      year: 2025,
      month: 4,
      half: 'late',
      startDate: '2025-04-16',
      endDate: '2025-04-30',
      rawPeriod: '',
    })
  })

  it('runStencil の結果を DmcPaymentStatement に正規化できる', () => {
    const statement = normalizeDmcStencilResult(
      {
        pageCount: 2,
        extracted: {
          支払額: {
            date: '2025/04/21',
            period: '2025年04月01日～2025年04月15日',
            通常報酬額: '￥11,583',
            基本報酬: '￥8,000',
            基本報酬_数量: '20',
            ブースト報酬: '￥3,583',
            商品代金補填料: '￥-800',
            商品代金補填料_数量: '2',
            キャンペーン報酬: '￥0',
            報酬のうち現金代引で相殺した金額: '￥0',
            修正調整分: '￥0',
            報酬相殺: '￥0',
            差押分: '￥0',
            その他修正調整分: '￥0',
            振込手数料: '￥-220',
            '振込手数料-数量': '1',
            小計: '￥10,563',
            消費税: '￥960',
            対象外: '￥0',
            合計: '￥10,563',
          },
          items: [
            {
              no: '1',
              id: 'ORD-00000001',
              date: '04/11 19:13',
              area: '東京都渋谷区',
              基本報酬: '400',
              '距離 (km)': '1.6',
              ブースト報酬: '108',
              通常報酬額: '508',
              商品代金補填料: '0',
              CP1: '0',
              CP2: '0',
              CP3: '0',
              CP4: '0',
              CP5: '0',
              小計: '508',
              代引配達預り金: '0',
            },
          ],
          代引配達預り金: 0,
          預り金: 0,
        },
        transformed: {
          summary: [],
          items: [],
        },
        validations: [
          { expr: 'a = b', label: 'a = b', ok: true, value: true },
        ],
        score: 140,
      },
      'payment_notification_kojin0000000_202504early.pdf',
    )

    expect(statement.period?.periodKey).toBe('202504early')
    expect(statement.regularReward).toBe(11583)
    expect(statement.baseRewardCount).toBe(20)
    expect(statement.itemCompensation).toBe(-800)
    expect(statement.transferFee).toBe(-220)
    expect(statement.totalPayout).toBe(10563)
    expect(statement.deliveries).toHaveLength(1)
    expect(statement.deliveries[0].distanceKm).toBe(1.6)
    expect(statement.allValidationsPassed).toBe(true)
  })

  it('手動訂正で振込額の検算を再計算できる', () => {
    const broken = normalizeDmcStencilResult(
      {
        pageCount: 1,
        extracted: {
          支払額: {
            date: '2025/04/21',
            period: '2025年04月01日～2025年04月15日',
            通常報酬額: '12000',
            報酬のうち現金代引で相殺した金額: '-2000',
            振込手数料: '-220',
            合計: '9000', // 読み取りミス（正しくは 9780）
          },
          items: [],
        },
        transformed: { summary: [], items: [] },
        validations: [{ expr: 'payout', label: 'payout', ok: false, value: false, error: 'mismatch' }],
        score: 80,
      },
      '202504early.pdf',
    )
    expect(broken.allValidationsPassed).toBe(false)

    const fixed = applyManualDmcStatementEdit(broken, { totalPayout: 9780 })
    expect(fixed.manualEdited).toBe(true)
    expect(fixed.allValidationsPassed).toBe(true)
  })
})
