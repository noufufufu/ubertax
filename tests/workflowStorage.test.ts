import { describe, expect, it } from 'vitest'
import {
  getBankReconciliationFreshness,
  getEdgeCaseCheckFreshness,
  getMonthExportFreshness,
  initialServiceWorkflowState,
  initialYearWorkflowState,
  isMonthExportValid,
  isMonthLedgerCheckValid,
} from '../src/app/storage/workflowStorage.ts'
import {
  buildBankEventSnapshot,
  buildEdgeCasePatternSnapshot,
  summarizeBankReconciliationHistory,
  summarizeEdgeCaseChecks,
  summarizeExportHistory,
} from '../src/app/workflow/summary.ts'

describe('workflowStorage freshness checks', () => {
  it('invalidates current and later months when recordsUpdatedAt changes, keeping earlier months valid', () => {
    const state = initialYearWorkflowState({
      services: {
        uber: initialServiceWorkflowState({
          settingsUpdatedAt: 100,
          recordsUpdatedAt: { 1: 110, 2: 120, 3: 130 },
          ledgerCheckedAt: { 1: 200, 2: 200, 3: 200, 4: 200 },
        }),
      },
      exportedAt: { 1: 210, 2: 210, 3: 210, 4: 210 },
    })

    expect(isMonthLedgerCheckValid(state, 1, 'uber')).toBe(true)
    expect(isMonthLedgerCheckValid(state, 2, 'uber')).toBe(true)
    expect(isMonthLedgerCheckValid(state, 3, 'uber')).toBe(true)
    expect(isMonthLedgerCheckValid(state, 4, 'uber')).toBe(true)

    // 3月の取引データを再取り込み（300）
    state.services.uber!.recordsUpdatedAt[3] = 300

    // 1月・2月は維持、3月以降は要再確認・要再書き出しになる
    expect(isMonthLedgerCheckValid(state, 1, 'uber')).toBe(true)
    expect(isMonthLedgerCheckValid(state, 2, 'uber')).toBe(true)
    expect(isMonthLedgerCheckValid(state, 3, 'uber')).toBe(false)
    expect(isMonthLedgerCheckValid(state, 4, 'uber')).toBe(false)

    expect(isMonthExportValid(state, 1)).toBe(true)
    expect(isMonthExportValid(state, 2)).toBe(true)
    expect(isMonthExportValid(state, 3)).toBe(false)
    expect(isMonthExportValid(state, 4)).toBe(false)
  })

  it('invalidates all months when service settingsUpdatedAt is newer', () => {
    const state = initialYearWorkflowState({
      services: {
        uber: initialServiceWorkflowState({
          settingsUpdatedAt: 100,
          recordsUpdatedAt: { 1: 110 },
          ledgerCheckedAt: { 1: 200, 2: 200 },
        }),
      },
    })

    expect(isMonthLedgerCheckValid(state, 1, 'uber')).toBe(true)
    expect(isMonthLedgerCheckValid(state, 2, 'uber')).toBe(true)

    state.services.uber!.settingsUpdatedAt = 250

    expect(isMonthLedgerCheckValid(state, 1, 'uber')).toBe(false)
    expect(isMonthLedgerCheckValid(state, 2, 'uber')).toBe(false)
  })

  it('invalidates only export status when exportSettingsUpdatedAt is newer, keeping ledger check valid', () => {
    const state = initialYearWorkflowState({
      services: {
        uber: initialServiceWorkflowState({
          settingsUpdatedAt: 100,
          recordsUpdatedAt: { 1: 110 },
          ledgerCheckedAt: { 1: 200 },
        }),
      },
      exportSettingsUpdatedAt: 100,
      exportedAt: { 1: 210 },
    })

    expect(isMonthLedgerCheckValid(state, 1, 'uber')).toBe(true)
    expect(isMonthExportValid(state, 1)).toBe(true)

    state.exportSettingsUpdatedAt = 250

    expect(isMonthLedgerCheckValid(state, 1, 'uber')).toBe(true)
    expect(isMonthExportValid(state, 1)).toBe(false)
  })

  it('tracks export freshness and groups export history by date', () => {
    const apr5 = Date.UTC(2025, 3, 5, 3, 0, 0) // 2025-04-05 12:00 JST
    const apr10 = Date.UTC(2025, 3, 10, 3, 0, 0) // 2025-04-10 12:00 JST
    const apr12 = Date.UTC(2025, 3, 12, 3, 0, 0) // 2025-04-12 12:00 JST

    const state = initialYearWorkflowState({
      services: {
        uber: initialServiceWorkflowState({
          recordsUpdatedAt: { 2: apr12 },
        }),
      },
      exportedAt: { 1: apr5, 2: apr5, 3: apr10 },
    })

    expect(getMonthExportFreshness(state, 1).status).toBe('valid')
    expect(getMonthExportFreshness(state, 2).status).toBe('stale')
    expect(getMonthExportFreshness(state, 3).status).toBe('stale') // 2月更新は3月以降にも波及
    expect(getMonthExportFreshness(state, 4).status).toBe('none')

    const summary = summarizeExportHistory(state)
    expect(summary).toHaveLength(2)
    expect(summary[0].dateLabel).toBe('4/10')
    expect(summary[0].months).toEqual([3])
    expect(summary[0].staleMonths).toEqual([3])
    expect(summary[1].dateLabel).toBe('4/5')
    expect(summary[1].months).toEqual([1, 2])
    expect(summary[1].staleMonths).toEqual([2])
  })

  it('detects bank reconciliation content changes via snapshot and groups history by date', () => {
    const apr5 = Date.UTC(2025, 3, 5, 3, 0, 0)
    const eventA = {
      key: 'uber:r1',
      serviceId: 'uber' as const,
      serviceLabel: 'Uber Eats',
      recordId: 'r1',
      settlementDate: '2025-04-01',
      kind: '入金' as const,
      amount: 10000,
      breakdown: [{ accountName: '売掛金', amount: 10000n }],
    }
    const eventB = {
      ...eventA,
      key: 'uber:r2',
      recordId: 'r2',
      amount: 20000,
      breakdown: [{ accountName: '売掛金', amount: 20000n }],
    }

    const state = initialYearWorkflowState({
      bankReconciliations: { 'uber:r1': true, 'uber:r2': true },
      bankReconciliationMeta: {
        'uber:r1': { reconciledAt: apr5, snapshot: buildBankEventSnapshot(eventA) },
        'uber:r2': { reconciledAt: apr5, snapshot: 'old-snapshot' },
      },
    })

    expect(getBankReconciliationFreshness(state, 'uber:r1', buildBankEventSnapshot(eventA)).status).toBe('valid')
    expect(getBankReconciliationFreshness(state, 'uber:r2', buildBankEventSnapshot(eventB)).status).toBe('changed')

    const summary = summarizeBankReconciliationHistory(state, [eventA, eventB])
    expect(summary).toHaveLength(1)
    expect(summary[0]).toEqual({
      dateKey: '2025-04-05',
      dateLabel: '4/5',
      count: 2,
      changedCount: 1,
    })
  })

  it('tracks edge case pattern checks and detects snapshot changes', () => {
    const patternA = {
      key: 'edge:deposit-increase:cash->depositsHeld',
      debitAccounts: ['cash' as const],
      creditAccounts: ['depositsHeld' as const],
      title: '現金 ／ 預り金',
      count: 3,
      category: 'edge' as const,
      isEdgeCase: true,
      explanation: 'test',
      sample: {} as never,
      examples: [],
    }
    const patternB = {
      ...patternA,
      key: 'edge:advance-increase:advance->bank',
      debitAccounts: ['advance' as const],
      creditAccounts: ['bank' as const],
      title: '仮払金 ／ 普通預金',
      count: 2,
    }
    const state = initialYearWorkflowState({
      edgeCaseChecks: {
        [patternA.key]: { checkedAt: 500, snapshot: buildEdgeCasePatternSnapshot(patternA) },
        [patternB.key]: { checkedAt: 500, snapshot: 'old-snapshot' },
      },
    })

    expect(getEdgeCaseCheckFreshness(state, patternA.key, buildEdgeCasePatternSnapshot(patternA)).status).toBe('valid')
    expect(getEdgeCaseCheckFreshness(state, patternB.key, buildEdgeCasePatternSnapshot(patternB)).status).toBe('changed')

    const summary = summarizeEdgeCaseChecks(state, [patternA, patternB])
    expect(summary).toEqual({
      total: 2,
      checkedCount: 1,
      changedCount: 1,
      remainingCount: 1,
    })
  })
})
