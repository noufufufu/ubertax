import { describe, expect, it } from 'vitest'
import { buildDmcJournal, initialDmcLedgerSettings, makeDmcPreviewStatements } from '../src/domain/dmc/index.ts'
import {
  analyzeJournalPatterns,
  ChartOfAccounts,
  initialCommonLedgerSettings,
} from '../src/domain/ledger/index.ts'
import {
  buildDmcPreviewScenarios,
  buildUberPreviewScenarios,
} from '../src/domain/scenarios.ts'
import { buildUberPdfJournal, type UberWeeklyStatement } from '../src/domain/uberPdf/index.ts'
import { createExportContext, exportFormats, runExport } from '../src/export/index.ts'

function makeSampleUberPdfStatements(year: number): UberWeeklyStatement[] {
  return [
    {
      sourceFileName: `${year}-01-06.pdf`,
      pageCount: 1,
      period: {
        periodKey: `${year}-01-06..${year}-01-12`,
        startDate: `${year}-01-06`,
        endDate: `${year}-01-12`,
        startYear: year,
        endYear: year,
        crossesYearBoundary: false,
        rawPeriod: '1月6日(月)〜1月12日(日)',
      },
      openingBalance: 0,
      sales: 18000,
      pastWeekEvents: 0,
      refundsAndExpenses: 0,
      payoutTotal: 18000,
      cashReceived: 4000,
      bankTransfer: 14000,
      closingBalance: 0,
      bankTransferDate: `${year}-01-14`,
      items: [],
      validations: [],
      allValidationsPassed: true,
    },
    {
      sourceFileName: `${year}-01-13.pdf`,
      pageCount: 1,
      period: {
        periodKey: `${year}-01-13..${year}-01-19`,
        startDate: `${year}-01-13`,
        endDate: `${year}-01-19`,
        startYear: year,
        endYear: year,
        crossesYearBoundary: false,
        rawPeriod: '1月13日(月)〜1月19日(日)',
      },
      openingBalance: 0,
      sales: 5000,
      pastWeekEvents: 0,
      refundsAndExpenses: 0,
      payoutTotal: 5000,
      cashReceived: 8000,
      bankTransfer: -3000,
      closingBalance: 0,
      bankTransferDate: `${year}-01-20`,
      items: [],
      validations: [],
      allValidationsPassed: true,
    },
    {
      sourceFileName: `${year}-01-20.pdf`,
      pageCount: 1,
      period: {
        periodKey: `${year}-01-20..${year}-01-26`,
        startDate: `${year}-01-20`,
        endDate: `${year}-01-26`,
        startYear: year,
        endYear: year,
        crossesYearBoundary: false,
        rawPeriod: '1月20日(月)〜1月26日(日)',
      },
      openingBalance: 0,
      sales: 0,
      pastWeekEvents: 0,
      refundsAndExpenses: 0,
      payoutTotal: 0,
      cashReceived: 0,
      bankTransfer: 2000, // 過入金（仮受金）を発生させる
      closingBalance: 0,
      bankTransferDate: `${year}-01-22`,
      items: [],
      validations: [],
      allValidationsPassed: true,
    },
  ]
}

describe('analyzeJournalPatterns and representative export test data', () => {
  it('groups normal patterns and detects edge cases (bank-return, overpayment)', () => {
    const uberResult = buildUberPdfJournal(makeSampleUberPdfStatements(2025), {
      year: 2025,
      useIntermediateAccount: true,
    })
    const summary = analyzeJournalPatterns(
      uberResult.journal.entries,
      uberResult.journal.accounts,
      uberResult.journal.issues,
    )

    expect(summary.totalEntries).toBe(uberResult.journal.entries.length)
    expect(summary.normalPatterns.length).toBeGreaterThan(0)
    expect(summary.edgePatterns.length).toBeGreaterThan(0)

    for (const pattern of summary.allPatterns) {
      expect(pattern.explanation.length).toBeGreaterThan(0)
    }

    const errorKinds = summary.errorPatterns.map(p => p.edgeKind)
    const edgeKinds = summary.edgePatterns.map(p => p.edgeKind)
    expect(errorKinds).toContain('needs-review')
    expect(edgeKinds).toContain('deposit-increase')
    expect(edgeKinds).toContain('deposit-decrease')
    expect(summary.representativeEntries).toHaveLength(summary.allPatterns.length)
  })

  it('extracts Uber + Demaekan representative entries that export cleanly across all 4 accounting formats', () => {
    const chart = new ChartOfAccounts({})

    const uberResult = buildUberPdfJournal(makeSampleUberPdfStatements(2025).slice(0, 2), {
      year: 2025,
      settings: { taxMode: 'taxable', descriptionTag: '[Uber]' },
      useIntermediateAccount: true,
    })

    const dmcResult = buildDmcJournal(makeDmcPreviewStatements(2025), {
      year: 2025,
      settings: { taxMode: 'taxable', descriptionTag: '[DMC]' },
      useIntermediateAccount: true,
    })

    const combinedEntries = [...uberResult.journal.entries, ...dmcResult.journal.entries]
      .sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq)

    const summary = analyzeJournalPatterns(combinedEntries, chart.accounts)
    expect(summary.representativeEntries.length).toBeGreaterThanOrEqual(4)

    for (const taxMode of ['exempt', 'taxable', 'simplified'] as const) {
      const ctx = createExportContext({
        year: 2025,
        accounts: chart.accounts,
        excludeBank: true,
        taxMode,
        simplifiedClass: '5',
      })
      for (const format of exportFormats) {
        const result = runExport(format, summary.representativeEntries, ctx)
        expect(result.issues, `${format.id} (${taxMode})`).toEqual([])
        expect(result.rows.length, `${format.id} (${taxMode})`).toBeGreaterThan(0)
        expect(result.parts[0].bytes.byteLength).toBeGreaterThan(0)
      }
    }
  })

  it('reflects omission setting changes in extracted patterns (Demaekan & Uber cash offset omission)', () => {
    const stmts = makeDmcPreviewStatements(2025)
    const chart = new ChartOfAccounts({})

    const standard = buildDmcJournal(stmts, {
      year: 2025,
      dmcSettings: { omitCashOffsetAsCashSale: false },
    })
    const omitted = buildDmcJournal(stmts, {
      year: 2025,
      dmcSettings: { omitCashOffsetAsCashSale: true },
    })

    const standardSummary = analyzeJournalPatterns(standard.journal.entries, chart.accounts)
    const omittedSummary = analyzeJournalPatterns(omitted.journal.entries, chart.accounts)

    const standardTitles = standardSummary.allPatterns.map(p => p.title)
    const omittedTitles = omittedSummary.allPatterns.map(p => p.title)

    expect(standardTitles).toContain('現金 ／ 預り金')
    expect(standardTitles).toContain('預り金 ／ 売掛金')

    expect(omittedTitles).toContain('現金 ／ 売上')
    expect(omittedTitles).not.toContain('現金 ／ 預り金')
    expect(omittedTitles).not.toContain('預り金 ／ 売掛金')
  })

  it('builds self-contained Activity/Premise/Boundary preview scenarios for Uber and Demaekan', () => {
    const uberCases = buildUberPreviewScenarios(
      2025,
      initialCommonLedgerSettings(),
      { omitCashOffsetAsCashSale: true, useIntermediateAccount: false },
    )
    expect(uberCases).toHaveLength(4)
    for (const c of uberCases) {
      expect(c.rows.length).toBeGreaterThan(0)
    }

    const dmcCases = buildDmcPreviewScenarios(
      2025,
      initialCommonLedgerSettings(),
      initialDmcLedgerSettings({ omitCashOffsetAsCashSale: false }),
      false,
    )
    expect(dmcCases).toHaveLength(2)
    expect(dmcCases[0].rows).toHaveLength(3)
    expect(dmcCases[1].rows).toHaveLength(2)
  })
})
