import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseDmcPeriod, type DmcPaymentStatement } from '../src/domain/dmc/index.ts'
import type { UberWeeklyStatement } from '../src/domain/uberPdf/index.ts'
import { APP_VERSION, STORAGE_NAMESPACE } from '../src/app/storage/appStorage.ts'
import {
  getServiceSettings,
  initialBankSettings,
  initialOpeningSettings,
  initialServiceYearSettings,
} from '../src/app/storage/yearsStorage.ts'
import { isMonthExportValid, isMonthLedgerCheckValid } from '../src/app/storage/workflowStorage.ts'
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

function makeSampleUberPdf(year: number): UberWeeklyStatement {
  return {
    sourceFileName: `statement_${year}_01_05.pdf`,
    pageCount: 1,
    period: {
      periodKey: `${year}-01-05..${year}-01-11`,
      startDate: `${year}-01-05`,
      endDate: `${year}-01-11`,
      startYear: year,
      endYear: year,
      crossesYearBoundary: false,
      rawPeriod: '1月5日(月)〜1月11日(日)',
    },
    openingBalance: 0,
    sales: 10000,
    pastWeekEvents: 0,
    refundsAndExpenses: 0,
    payoutTotal: 10000,
    cashReceived: 2000,
    bankTransfer: 8000,
    bankTransferDate: `${year}-01-13`,
    closingBalance: 0,
    items: [],
    validations: [{ expr: 'ok', label: 'ok', ok: true, value: true }],
    allValidationsPassed: true,
  }
}

describe('useYearsStore', () => {
  beforeEach(() => {
    globalThis.localStorage = createMemoryStorage()
    setActivePinia(createPinia())
  })

  it('creates a year, imports Uber PDF statements, rebuilds service ledger on settings update, and resets year', async () => {
    const store = useYearsStore()
    await store.createYear(2026, null)

    expect(store.years.list).toEqual([2026])
    expect(store.years.selected).toBe(2026)
    expect(store.years.enabledServices[2026]).toEqual([])
    expect(store.yearData.year).toBe(2026)
    expect(store.yearData.loading).toBe(false)

    store.updateEnabledServices(2026, ['uber'])
    store.importUberPdfStatements(2026, [makeSampleUberPdf(2026)])
    expect(store.yearData.services.uber?.uberStatements).toHaveLength(1)
    expect(store.yearData.services.uber?.ledger.settings.descriptionTag).toBe('')
    expect(store.years.serviceSettings[2026]?.uber?.descriptionTag).toBe('Uber')
    expect(store.yearData.bankEvents).toHaveLength(1)

    store.updateCommonLedgerSettings(2026, {
      accountNames: { bankIn: '事業主貸', bankOut: '事業主借' },
    })
    expect(store.yearData.services.uber?.ledger.accounts.bankIn?.name).toBe('事業主貸')

    await store.resetYear(2026)
    expect(store.years.list).toEqual([])
    expect(store.years.selected).toBeNull()
    expect(store.yearData.year).toBeNull()
  })

  it('migrates legacy serviceSettings (uberInputMode, ledgerSettings.descriptionTag, dmcSettings) safely', () => {
    const legacyUber = initialServiceYearSettings(
      {
        uberInputMode: 'csv',
        ledgerSettings: { descriptionTag: 'UberEats' },
      } as never,
      { serviceId: 'uber' },
    )
    expect(legacyUber.descriptionTag).toBe('UberEats')
    expect(legacyUber.openingSettings.mode).toBe('auto')

    const legacyDmc = initialServiceYearSettings(
      {
        dmcSettings: { omitCashOffsetAsCashSale: true },
      },
      { serviceId: 'demaekan' },
    )
    expect(legacyDmc.omitCashOffsetAsCashSale).toBe(true)
    expect(legacyDmc.openingSettings.mode).toBe('manual')
  })

  it('syncs list, selected year, and settings from cross-tab storage events', async () => {
    const store = useYearsStore()
    await store.createYear(2026, null)

    const externalPayload = {
      version: APP_VERSION,
      years: {
        list: [2027, 2026],
        selected: 2027,
        enabledServices: { 2026: ['uber'], 2027: ['uber'] },
        bankSettings: { 2026: { useIntermediateAccount: true }, 2027: { useIntermediateAccount: false } },
        serviceSettings: {
          2026: {
            uber: initialServiceYearSettings({ omitCashOffsetAsCashSale: true }, { serviceId: 'uber' }),
          },
          2027: {
            uber: initialServiceYearSettings(undefined, { serviceId: 'uber' }),
          },
        },
      },
    }
    localStorage.setItem(STORAGE_NAMESPACE, JSON.stringify(externalPayload))
    store.syncFromStorage({ key: STORAGE_NAMESPACE } as StorageEvent)

    expect(store.years.list).toEqual([2027, 2026])
    expect(store.years.selected).toBe(2027)
    expect(store.years.bankSettings[2026].useIntermediateAccount).toBe(true)
    expect(store.years.serviceSettings[2026]?.uber?.omitCashOffsetAsCashSale).toBe(true)

    localStorage.setItem(
      STORAGE_NAMESPACE,
      JSON.stringify({
        version: APP_VERSION,
        years: { list: [2027], selected: 2027, enabledServices: {}, bankSettings: {}, serviceSettings: {} },
      }),
    )
    store.syncFromStorage({ key: STORAGE_NAMESPACE } as StorageEvent)
    expect(store.yearData.stale).toBe(true)
  })

  it('supports manual opening balances, month reset, and workflow state cleanup on year reset', async () => {
    const store = useYearsStore()
    await store.createYear(2026, null, ['uber'])
    expect(store.years.bankSettings[2026].useIntermediateAccount).toBe(true)
    expect(getServiceSettings(store.years, 2026, 'uber').openingSettings.mode).toBe('auto')

    store.importUberPdfStatements(2026, [makeSampleUberPdf(2026)])
    expect(store.workflowStates[2026].services.uber?.recordsUpdatedAt[1]).toBeGreaterThan(0)

    store.markMonthLedgerChecked(2026, 1, true, 'uber')
    expect(isMonthLedgerCheckValid(store.workflowStates[2026], 1, 'uber')).toBe(true)

    store.updateServiceLedgerSettings(2026, 'uber', {
      openingSettings: initialOpeningSettings({ mode: 'manual', receivable: 5000, advance: 0, depositsHeld: 0 }),
    })
    expect(store.yearData.services.uber?.ledger.openingBalances.receivable).toBe(5000n)
    expect(isMonthLedgerCheckValid(store.workflowStates[2026], 1, 'uber')).toBe(false)

    const deleted = await store.resetMonth(2026, 1, 'uber')
    expect(deleted).toBe(1)
    expect(store.yearData.services.uber?.uberStatements).toEqual([])

    await store.resetYear(2026)
    expect(store.workflowStates[2026]).toBeUndefined()
    expect(store.exportSettings[2026]).toBeUndefined()
  })

  it('persists per-year export settings, carries them over, and combines export entries', async () => {
    const store = useYearsStore()
    await store.createYear(2025, null, ['uber'])
    const exp = store.ensureExportSettings(2025)
    expect(exp.selectedFormat).toBe('yayoi')
    expect(exp.perFormat.yayoi.subAccountMode).toBe('service')
    expect(exp.perFormat.yayoi.accountAliases.sales).toBe('売上')
    expect(exp.perFormat.yayoi.yayoiServiceTags).toEqual({ uber: '2', demaekan: '1', rocketnow: '3' })
    expect(exp.perFormat.freee.subAccountMode).toBe('service')
    expect(exp.perFormat.freee.includeServiceTagInDescription).toBe(true)
    exp.selectedFormat = 'freee'
    exp.enabledFormats = ['freee']
    exp.perFormat.freee.useTaxCategory = false
    exp.perFormat.freee.subAccountMode = 'custom'
    exp.perFormat.freee.useSubAccounts = true
    exp.perFormat.freee.subAccounts.receivable = 'Uber'
    store.updateExportSettings(2025, exp, initialBankSettings({ useIntermediateAccount: false }))

    await store.createYear(2026, 2025)
    expect(store.exportSettings[2026].selectedFormat).toBe('freee')
    expect(store.exportSettings[2026].enabledFormats).toEqual(['freee'])
    expect(store.exportSettings[2026].perFormat.freee.useTaxCategory).toBe(false)
    expect(store.exportSettings[2026].perFormat.freee.subAccountMode).toBe('custom')
    expect(store.exportSettings[2026].perFormat.freee.useSubAccounts).toBe(true)
    expect(store.exportSettings[2026].perFormat.freee.subAccounts.receivable).toBe('Uber')
    expect(store.years.bankSettings[2026].useIntermediateAccount).toBe(false)

    store.importUberPdfStatements(2026, [makeSampleUberPdf(2026)])
    expect(store.getCombinedExportEntries(2026, [1]).length).toBeGreaterThan(0)

    store.markMonthLedgerChecked(2026, 1, true, 'uber')
    store.markMonthsExported(2026, [1])
    expect(isMonthLedgerCheckValid(store.workflowStates[2026], 1, 'uber')).toBe(true)
    expect(isMonthExportValid(store.workflowStates[2026], 1)).toBe(true)

    store.updateExportSettings(2026, store.ensureExportSettings(2026))
    expect(isMonthLedgerCheckValid(store.workflowStates[2026], 1, 'uber')).toBe(true)
    expect(isMonthExportValid(store.workflowStates[2026], 1)).toBe(false)
  })

  it('imports DMC statements, merges bank events & combined export entries with Uber, and supports deletion', async () => {
    const store = useYearsStore()
    await store.createYear(2025, null, ['uber', 'demaekan'])

    const sampleDmc: DmcPaymentStatement = {
      sourceFileName: 'payment_notification_202504early.pdf',
      pageCount: 2,
      statementDate: '2025/04/22',
      period: parseDmcPeriod('2025年04月01日～2025年04月15日'),
      regularReward: 11583,
      baseReward: 8000,
      baseRewardCount: 20,
      boostReward: 3583,
      itemCompensation: -800,
      itemCompensationCount: 2,
      campaignReward: 0,
      cashOffset: 0,
      adjustmentTotal: 0,
      rewardOffsetAdjustment: 0,
      seizureAdjustment: 0,
      otherAdjustment: 0,
      transferFee: -220,
      transferFeeCount: 1,
      subtotal: 10563,
      consumptionTax: 960,
      nonTaxableSubtotal: 0,
      totalPayout: 10563,
      cashCollectedTotal: 0,
      cashDepositBalance: 0,
      deliveries: [],
      transformed: null,
      validations: [{ expr: 'ok', label: 'ok', ok: true, value: true }],
      allValidationsPassed: true,
      score: 100,
    }

    const res = store.importDmcStatements(2025, [sampleDmc])
    expect(res.added).toHaveLength(1)
    expect(store.yearData.services.demaekan?.dmcStatements).toHaveLength(1)
    expect(store.yearData.services.demaekan?.ledger.journal.closingBalances.sales).toBe(10783n)
    expect(store.yearData.services.demaekan?.ledger.journal.closingBalances.transferFee).toBe(220n)
    expect(store.yearData.bankEvents.some(e => e.serviceId === 'demaekan' && e.amount === 10563)).toBe(true)

    const combinedApril = store.getCombinedExportEntries(2025, [4])
    expect(combinedApril.some(e => e.serviceId === 'demaekan')).toBe(true)

    expect(store.removeDmcStatement(2025, '202504early')).toBe(true)
    expect(store.yearData.services.demaekan?.dmcStatements).toHaveLength(0)
    expect(store.yearData.bankEvents.some(e => e.serviceId === 'demaekan')).toBe(false)
  })

  it('persists enabledServices per year and filters combined export & bank events accordingly', async () => {
    const store = useYearsStore()
    await store.createYear(2025, null, ['uber'])
    expect(store.years.enabledServices[2025]).toEqual(['uber'])

    await store.createYear(2026, 2025)
    expect(store.years.enabledServices[2026]).toEqual(['uber'])

    store.updateEnabledServices(2026, ['uber', 'demaekan'])
    expect(store.years.enabledServices[2026]).toEqual(['uber', 'demaekan'])

    store.updateCommonLedgerSettings(
      2026,
      { taxMode: 'taxable', accountNames: { bankIn: '事業主貸', bankOut: '事業主借' } },
      { useIntermediateAccount: true },
    )
    expect(store.yearData.services.uber?.ledger.settings.taxMode).toBe('taxable')
    expect(store.yearData.services.demaekan?.ledger.settings.taxMode).toBe('taxable')
    expect(store.yearData.services.uber?.ledger.accounts.bankIn?.name).toBe('事業主貸')
    expect(store.yearData.services.demaekan?.ledger.accounts.bankIn?.name).toBe('事業主貸')
    expect(store.years.bankSettings[2026].useIntermediateAccount).toBe(true)
  })

  it('reflects useIntermediateAccount and custom transit account names in bank event breakdown', async () => {
    const store = useYearsStore()
    await store.createYear(2025, null, ['uber', 'demaekan'])

    const sampleUberPdf: UberWeeklyStatement = {
      sourceFileName: 'statement_2025_04_07.pdf',
      pageCount: 1,
      period: {
        periodKey: '2025-04-07..2025-04-14',
        startDate: '2025-04-07',
        endDate: '2025-04-14',
        startYear: 2025,
        endYear: 2025,
        crossesYearBoundary: false,
        rawPeriod: '2025年04月07日 - 2025年04月14日',
      },
      openingBalance: 0,
      sales: 10000,
      pastWeekEvents: 0,
      refundsAndExpenses: 0,
      payoutTotal: 10000,
      cashReceived: 0,
      bankTransfer: 10000,
      bankTransferDate: '2025-04-16',
      closingBalance: 0,
      items: [],
      validations: [{ expr: 'ok', label: 'ok', ok: true, value: true }],
      allValidationsPassed: true,
    }

    const sampleDmc: DmcPaymentStatement = {
      sourceFileName: 'payment_notification_202504early.pdf',
      pageCount: 2,
      statementDate: '2025/04/22',
      period: parseDmcPeriod('2025年04月01日～2025年04月15日'),
      regularReward: 11583,
      baseReward: 8000,
      baseRewardCount: 20,
      boostReward: 3583,
      itemCompensation: 0,
      itemCompensationCount: 0,
      campaignReward: 0,
      cashOffset: 0,
      adjustmentTotal: 0,
      rewardOffsetAdjustment: 0,
      seizureAdjustment: 0,
      otherAdjustment: 0,
      transferFee: -220,
      transferFeeCount: 1,
      subtotal: 11363,
      consumptionTax: 1033,
      nonTaxableSubtotal: 0,
      totalPayout: 11363,
      cashCollectedTotal: 0,
      cashDepositBalance: 0,
      deliveries: [],
      transformed: null,
      validations: [{ expr: 'ok', label: 'ok', ok: true, value: true }],
      allValidationsPassed: true,
      score: 100,
    }

    store.importUberPdfStatements(2025, [sampleUberPdf])
    store.importDmcStatements(2025, [sampleDmc])

    const uberEventDefault = store.yearData.bankEvents.find(e => e.serviceId === 'uber')
    const dmcEventDefault = store.yearData.bankEvents.find(e => e.serviceId === 'demaekan')
    expect(uberEventDefault?.breakdown).toEqual([{ accountName: '未収入金', amount: 10000n }])
    expect(dmcEventDefault?.breakdown).toEqual([{ accountName: '未収入金', amount: 11363n }])

    store.updateCommonLedgerSettings(2025, { accountNames: { bankTransit: '未達入金' } })
    expect(store.yearData.bankEvents.find(e => e.serviceId === 'uber')?.breakdown).toEqual([
      { accountName: '未達入金', amount: 10000n },
    ])
    expect(store.yearData.bankEvents.find(e => e.serviceId === 'demaekan')?.breakdown).toEqual([
      { accountName: '未達入金', amount: 11363n },
    ])

    store.updateCommonLedgerSettings(2025, {}, { useIntermediateAccount: false })
    expect(store.yearData.bankEvents.find(e => e.serviceId === 'uber')?.breakdown).toEqual([
      { accountName: '売掛金', amount: 10000n },
    ])
    expect(store.yearData.bankEvents.find(e => e.serviceId === 'demaekan')?.breakdown).toEqual([
      { accountName: '売掛金', amount: 11363n },
    ])
  })
})
