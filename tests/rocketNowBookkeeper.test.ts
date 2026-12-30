import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  buildRocketNowJournal,
  estimateRocketNowPayoutDate,
  parseRocketNowText,
  type RocketNowStatement,
} from '../src/domain/rocketnow/index.ts'
import { useYearsStore } from '../src/app/stores/years.ts'

const DUMMY_2025_ROCKETNOW: RocketNowStatement[] = [
  { id: '2025-11-12..2025-11-18', startDate: '2025-11-12', endDate: '2025-11-18', detail: '配達', payoutDate: '2025-11-21', deliveryCount: 8, amount: 12000 },
  { id: '2025-11-19..2025-11-25', startDate: '2025-11-19', endDate: '2025-11-25', detail: '配達', payoutDate: '2025-11-28', deliveryCount: 2, amount: 3000 },
  { id: '2025-11-26..2025-12-02', startDate: '2025-11-26', endDate: '2025-12-02', detail: '配達', payoutDate: '2025-12-05', deliveryCount: 4, amount: 5000 },
  { id: '2025-12-03..2025-12-09', startDate: '2025-12-03', endDate: '2025-12-09', detail: '配達', payoutDate: '2025-12-12', deliveryCount: 10, amount: 10000 },
  { id: '2025-12-10..2025-12-16', startDate: '2025-12-10', endDate: '2025-12-16', detail: '配達', payoutDate: '2025-12-19', deliveryCount: 7, amount: 8000 },
  { id: '2025-12-17..2025-12-23', startDate: '2025-12-17', endDate: '2025-12-23', detail: '配達', payoutDate: '2025-12-26', deliveryCount: 5, amount: 6000 },
]

function createMemoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() { return map.size },
    clear() { map.clear() },
    getItem(key: string) { return map.get(key) ?? null },
    key(index: number) { return [...map.keys()][index] ?? null },
    removeItem(key: string) { map.delete(key) },
    setItem(key: string, value: string) { map.set(key, value) },
  }
}

describe('RocketNow bookkeeper & store integration', () => {
  beforeEach(() => {
    globalThis.localStorage = createMemoryStorage()
    setActivePinia(createPinia())
  })

  it('builds RocketNow journal for 6 weekly dummy statements (total 44,000 yen)', () => {
    const { journal, bankEvents } = buildRocketNowJournal(DUMMY_2025_ROCKETNOW, {
      year: 2025,
      useIntermediateAccount: false,
    })

    expect(journal.issues).toEqual([])
    expect(journal.closingBalances.sales).toBe(44000n)
    expect(journal.closingBalances.receivable).toBe(0n)
    expect(bankEvents.map(e => [e.settlementDate, e.amount])).toEqual([
      ['2025-11-21', 12000],
      ['2025-11-28', 3000],
      ['2025-12-05', 5000],
      ['2025-12-12', 10000],
      ['2025-12-19', 8000],
      ['2025-12-26', 6000],
    ])
    expect(estimateRocketNowPayoutDate('2025-11-18')).toBe('2025-11-21')

    // 中間仕訳ありモードでは 未収入金 / 売掛金 が計上される
    const withTransit = buildRocketNowJournal(DUMMY_2025_ROCKETNOW, {
      year: 2025,
      useIntermediateAccount: true,
    })
    expect(withTransit.journal.closingBalances.sales).toBe(44000n)
    expect(withTransit.journal.closingBalances.receivable).toBe(0n)
    expect(withTransit.journal.closingBalances.bankTransit).toBe(44000n)
  })

  it('carries over year-end receivable when payoutDate falls in the next year', () => {
    const { journal, bankEvents } = buildRocketNowJournal(
      [
        {
          id: '2025-12-24..2025-12-30',
          startDate: '2025-12-24',
          endDate: '2025-12-30',
          detail: '配達',
          payoutDate: '2026-01-02',
          deliveryCount: 4,
          amount: 5000,
        },
      ],
      { year: 2025, useIntermediateAccount: true },
    )

    expect(journal.closingBalances.sales).toBe(5000n)
    expect(journal.closingBalances.receivable).toBe(5000n)
    expect(journal.closingBalances.bankTransit).toBe(0n)
    expect(bankEvents).toEqual([])
  })

  it('persists RocketNow statements via useYearsStore and merges into combined export & bank events', async () => {
    const store = useYearsStore()
    await store.createYear(2025, null, ['rocketnow'])

    store.saveRocketNowStatements(2025, DUMMY_2025_ROCKETNOW)
    expect(store.yearData.services.rocketnow?.rocketNowStatements).toHaveLength(6)
    expect(store.yearData.bankEvents).toHaveLength(6)
    expect(store.yearData.bankEvents[0]?.serviceId).toBe('rocketnow')

    const decEntries = store.getCombinedExportEntries(2025, [12])
    expect(decEntries.some(e => e.serviceId === 'rocketnow')).toBe(true)

    const deletedNov = await store.resetMonth(2025, 11, 'rocketnow')
    expect(deletedNov).toBe(2)
    expect(store.yearData.services.rocketnow?.rocketNowStatements).toHaveLength(4)
  })

  it('parses fenced CSV, form headers, date ranges, and TSV for RocketNow bulk import', () => {
    const fenced = [
      '```csv',
      '開始日（週の始まり）,売上（円・税込）',
      '2025-11-12,12000',
      '2025/11/19〜2025/11/25,¥3000',
      '```',
    ].join('\n')
    const res1 = parseRocketNowText(fenced)
    expect(res1.errors).toEqual([])
    expect(res1.rows).toHaveLength(2)
    expect(res1.rows[0]).toMatchObject({
      startDate: '2025-11-12',
      endDate: '2025-11-18',
      payoutDate: '2025-11-21',
      amount: 12000,
    })
    expect(res1.rows[1]).toMatchObject({
      startDate: '2025-11-19',
      endDate: '2025-11-25',
      payoutDate: '2025-11-28',
      amount: 3000,
    })

    const tsv = '20251203\t10000'
    const res2 = parseRocketNowText(tsv)
    expect(res2.errors).toEqual([])
    expect(res2.rows[0]).toMatchObject({
      startDate: '2025-12-03',
      amount: 10000,
    })

    const geminiOutput = [
      '開始日（週の始まり）,売上（総支払額・10%税込）',
      '2025-11-12,12000',
      '2025-11-19,3000',
      '```[cite: 1]',
      '',
      '※ 別の画像から抽出したい場合は、画像を添付のうえ再度送信してください。',
    ].join('\n')
    const res3 = parseRocketNowText(geminiOutput)
    expect(res3.errors).toEqual([])
    expect(res3.rows).toHaveLength(2)
    expect(res3.rows[0].amount).toBe(12000)
    expect(res3.rows[1].amount).toBe(3000)
  })
})
