import { describe, expect, it } from 'vitest'
import { buildUberPdfJournal, type UberWeeklyStatement } from '../src/domain/uberPdf/index.ts'
import { serviceBankKey } from '../src/app/services.ts'
import type { ServiceLedger } from '../src/app/services/types.ts'
import { initialServiceWorkflowState, initialYearWorkflowState } from '../src/app/storage/workflowStorage.ts'
import {
  buildServiceChecklist,
  buildYearSuiteChecklist,
} from '../src/app/workflow/summary.ts'

describe('workflow summary helpers', () => {
  it('builds per-service and suite checklists including bank reconciliation counts', () => {
    const stmt: UberWeeklyStatement = {
      sourceFileName: '2026-01-05.pdf',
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
      sales: 10000,
      pastWeekEvents: 0,
      refundsAndExpenses: 0,
      payoutTotal: 10000,
      cashReceived: 0,
      bankTransfer: 10000,
      closingBalance: 0,
      bankTransferDate: '2026-01-13',
      items: [],
      validations: [],
      allValidationsPassed: true,
    }
    const { journal } = buildUberPdfJournal([stmt], { year: 2026 })
    const ledger: ServiceLedger = {
      year: 2026,
      settings: journal.settings,
      chart: journal.chart,
      accounts: journal.accounts,
      bankIn: journal.bankIn,
      bankOut: journal.bankOut,
      openingBalances: journal.openingBalances,
      journal,
    }

    const uberWf = initialServiceWorkflowState({
      recordsUpdatedAt: { 1: 100 },
      inactivePeriods: {
        'week:2025-12-29': true,
        'week:2026-01-12': true,
        'week:2026-01-19': true,
        'week:2026-01-26': true,
      },
    })
    const wf = initialYearWorkflowState({
      services: { uber: uberWf },
    })

    const serviceChecklist = buildServiceChecklist(2026, 'uber', ledger, uberWf, undefined, [stmt])
    expect(serviceChecklist.importedMonthsCount).toBe(1)
    expect(serviceChecklist.uncheckedActiveMonthsCount).toBe(1)
    expect(serviceChecklist.tasks.some(t => t.id === 'uber:ledger-check')).toBe(true)

    const bankEvents = [
      {
        key: serviceBankKey('uber', 'b1'),
        serviceId: 'uber' as const,
        serviceLabel: 'Uber Eats',
        recordId: 'b1',
        settlementDate: '2026-01-12',
        kind: '入金' as const,
        amount: 10000,
        breakdown: [],
      },
      {
        key: serviceBankKey('uber', 'b2'),
        serviceId: 'uber' as const,
        serviceLabel: 'Uber Eats',
        recordId: 'b2',
        settlementDate: '2026-01-19',
        kind: '入金' as const,
        amount: 12000,
        breakdown: [],
      },
    ]

    const suiteChecklist = buildYearSuiteChecklist(2026, { uber: { uberStatements: [stmt], ledger } }, bankEvents, wf)
    expect(suiteChecklist.activeMonthsCount).toBe(1)
    expect(suiteChecklist.unexportedActiveMonthsCount).toBe(1)
    expect(suiteChecklist.bankEventsCount).toBe(2)
    expect(suiteChecklist.bankReconciliationRemaining).toBe(2)
  })
})
