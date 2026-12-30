import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import type { UberWeeklyStatement } from '../src/domain/uberPdf/index.ts'
import { validateNewYear } from '../src/app/stores/yearLifecycle.ts'
import {
  getYearLedgerIssues,
  getYearLedgerSettingsSnapshot,
  getYearServiceStats,
  searchYearJournalEntries,
} from '../src/app/stores/yearLedgerQueries.ts'
import { useYearsStore } from '../src/app/stores/years.ts'

function createMemoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear() {
      map.clear()
    },
    getItem(key: string) {
      return map.get(key) ?? null
    },
    key(index: number) {
      return [...map.keys()][index] ?? null
    },
    removeItem(key: string) {
      map.delete(key)
    },
    setItem(key: string, value: string) {
      map.set(key, value)
    },
  }
}

describe('yearLifecycle & yearLedgerQueries', () => {
  beforeEach(() => {
    globalThis.localStorage = createMemoryStorage()
    setActivePinia(createPinia())
  })

  it('validates new year range (2000-2099) and duplicate years consistently', () => {
    expect(validateNewYear(1999, [])).toBe('2000〜2099 の西暦を入力してください。')
    expect(validateNewYear(2100, [])).toBe('2000〜2099 の西暦を入力してください。')
    expect(validateNewYear(2025.5, [])).toBe('2000〜2099 の西暦を入力してください。')
    expect(validateNewYear(Number.NaN, [])).toBe('2000〜2099 の西暦を入力してください。')
    expect(validateNewYear(2000, [])).toBeNull()
    expect(validateNewYear(2099, [])).toBeNull()
    expect(validateNewYear(2026, [2026])).toBe('2026年度は作成済みです。')
  })

  it('updates opening balances non-destructively and exposes read queries', async () => {
    const store = useYearsStore()
    await store.createYear(2026, null, ['uber'])
    store.updateServiceLedgerSettings(2026, 'uber', { omitCashOffsetAsCashSale: true })

    store.updateOpeningBalances(2026, 'uber', { mode: 'manual', receivable: 12000 })
    expect(store.years.serviceSettings[2026]?.uber?.omitCashOffsetAsCashSale).toBe(true)
    expect(store.yearData.services.uber?.ledger.openingBalances.receivable).toBe(12000n)

    const sampleUber: UberWeeklyStatement = {
      sourceFileName: 'statement_2026_01_05.pdf',
      pageCount: 1,
      period: {
        periodKey: '2026-01-05..2026-01-11',
        startDate: '2026-01-05',
        endDate: '2026-01-11',
        startYear: 2026,
        endYear: 2026,
        crossesYearBoundary: false,
        rawPeriod: '1月5日(月)〜1月11日(日)',
      },
      openingBalance: 0,
      sales: 15000,
      pastWeekEvents: 0,
      refundsAndExpenses: 0,
      payoutTotal: 15000,
      cashReceived: 2000,
      bankTransfer: 13000,
      closingBalance: 0,
      bankTransferDate: '2026-01-13',
      items: [],
      validations: [],
      allValidationsPassed: true,
    }
    store.importUberPdfStatements(2026, [sampleUber])

    const snapshot = getYearLedgerSettingsSnapshot(store.years, 2026)
    expect(snapshot.enabledServices).toEqual(['uber'])
    expect(snapshot.serviceSettings.uber?.openingSettings.receivable).toBe(12000)

    const stats = getYearServiceStats(store.years, store.yearData, 2026)
    expect(stats).toHaveLength(1)
    expect(stats[0]).toMatchObject({
      serviceId: 'uber',
      label: '取込週数',
    })
    expect(stats[0].sales).toBe(15000n)

    const issues = getYearLedgerIssues(store.years, store.yearData, 2026)
    expect(Array.isArray(issues)).toBe(true)

    const allHits = searchYearJournalEntries(store.years, store.yearData, 2026)
    expect(allHits.length).toBeGreaterThan(0)

    const limitedHits = searchYearJournalEntries(store.years, store.yearData, 2026, { limit: 1 })
    expect(limitedHits).toHaveLength(1)

    const emptyMonthHits = searchYearJournalEntries(store.years, store.yearData, 2026, { month: 6 })
    expect(emptyMonthHits).toEqual([])
  })
})
